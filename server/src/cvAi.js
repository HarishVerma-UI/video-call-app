// AI fallback for CVs the deterministic/library extractor can't read (scanned
// image PDFs, exotic font encodings). Uses Gemini — already a dependency — to read
// the raw file and return its plain text, which then goes through the normal
// parseResume path. It is a FALLBACK only: parseCv calls it just when library
// extraction comes back empty or garbled, so a working extraction never pays the
// cost of a model call.

const MODEL_TIMEOUT_MS = 20_000;

const PROMPT =
  'You are given a resume/CV file. Transcribe ALL of its readable text exactly as ' +
  'written — every name, contact detail, section heading, skill, job title, company, ' +
  'date and bullet point — preserving line breaks and reading order. Do not summarise, ' +
  'reorder, translate or add commentary. Output the plain text only.';

/**
 * The default model call — Gemini multimodal (generateContent with inline file
 * data). Injectable so tests can pass a fake. Returns plain text ('' on failure).
 */
async function geminiExtract({ apiKey, model, buf, mime }) {
  const { GoogleGenAI } = await import('@google/genai');
  const client = new GoogleGenAI({ apiKey });
  const call = client.models.generateContent({
    model,
    contents: [{
      role: 'user',
      parts: [
        { inlineData: { mimeType: mime || 'application/pdf', data: Buffer.from(buf).toString('base64') } },
        { text: PROMPT },
      ],
    }],
  });
  const timeout = new Promise((_, reject) => setTimeout(() => reject(Object.assign(new Error('model timeout'), { status: 504 })), MODEL_TIMEOUT_MS));
  const res = await Promise.race([call, timeout]);
  // @google/genai exposes the text as res.text (string) across recent versions.
  return (typeof res?.text === 'string' ? res.text : res?.response?.text?.() ?? '') || '';
}

const retryable = (err) => [429, 500, 503, 504].includes(Number(err?.status ?? err?.code)) || /overload|high demand|timeout|unavailable/i.test(String(err?.message));

/**
 * Build the `aiExtract(buf, mime)` hook for parseCv, or null when no API key is
 * configured (so the app simply has no AI fallback and relies on the library).
 *
 * @param {{ apiKey?: string, model?: string, fallbackModel?: string, log?: Function, generate?: Function }} deps
 */
export function createCvAiExtract({ apiKey = '', model = 'gemini-3.5-flash-lite', fallbackModel = '', log = () => {}, generate = geminiExtract } = {}) {
  if (!apiKey) return null;
  // Only images and PDFs are worth sending; a DOCX the library failed on won't
  // read any better as opaque bytes.
  const supported = (mime) => /pdf|image\//i.test(String(mime || '')) || mime === '';
  return async function aiExtract(buf, mime) {
    if (!buf || !buf.length || !supported(mime)) return '';
    try {
      const text = await generate({ apiKey, model, buf, mime });
      if (text && text.trim().length > 40) return text;
      return '';
    } catch (err) {
      if (fallbackModel && retryable(err)) {
        try {
          const text = await generate({ apiKey, model: fallbackModel, buf, mime });
          return text && text.trim().length > 40 ? text : '';
        } catch (err2) { log('cv ai extract fallback failed', err2); return ''; }
      }
      log('cv ai extract failed', err);
      return '';
    }
  };
}
