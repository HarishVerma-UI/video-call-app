// Session reports: after a 1:1 mentor session, the call transcript becomes a 2–3 page
// report (what was discussed, the mentor's guidance, action items, issues raised), written
// by AI from the transcript only. It is a record for both people: what the mentor advised,
// and proof of what was said if there is a dispute later. The PDF is emailed to both.
//
// Transcript lines come from each person's own browser (speech-to-text of their own mic),
// so every line already says who spoke.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Most lines kept per session (about 3 hours of talk). */
export const MAX_TRANSCRIPT_LINES = 3000;
/** Fewer final lines than this and there is nothing worth a report. */
export const MIN_REPORT_LINES = 4;

const str = (v, max = 2000) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (v, max = 12) => (Array.isArray(v) ? v.slice(0, max) : []);

export const REPORT_SYSTEM = `You write the official record of a 1:1 mentoring session on huddlex, a careers platform, from the call transcript.
Readers: the mentee (to act on the advice), the mentor (a record of the guidance they gave) and, if there is ever a dispute, the huddlex team (proof of what was said).
Rules:
- Use ONLY what is in the transcript. Never invent advice, numbers, names, links, promises or outcomes. If something is unclear, say it was unclear.
- Attribute statements to the right person: lines start with the speaker's name and role.
- Write in clear, plain English (even if parts of the call were in another language), second person is not needed, no emojis, no long dashes, no buzzwords.
- Depth: this is a 2-3 page report. The overview is 120-200 words. Each discussion topic gets 60-140 words with the concrete specifics said in the call (tools, examples, numbers, companies). Guidance items explain what was advised, why, and how to do it.
- Action items are concrete next steps that were agreed or clearly suggested, each with an owner (mentee, mentor or both) and a timeframe only if one was said.
- "issues" records any complaint, disagreement, problem, technical trouble, no-show, payment or conduct concern raised in the call, by whom, and how it was left. Empty if none.
- "quotes" are up to 5 short, exact quotes that capture key advice or commitments.
- If the transcript is short or mostly small talk, keep every section short and say so in the overview.`;

export const REPORT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    overview: { type: 'string' },
    menteeGoal: { type: 'string' },
    topics: { type: 'array', items: { type: 'object', properties: { topic: { type: 'string' }, summary: { type: 'string' } }, required: ['topic', 'summary'] } },
    guidance: { type: 'array', items: { type: 'object', properties: { advice: { type: 'string' }, why: { type: 'string' }, how: { type: 'string' } }, required: ['advice'] } },
    actionItems: { type: 'array', items: { type: 'object', properties: { owner: { type: 'string', enum: ['mentee', 'mentor', 'both'] }, task: { type: 'string' }, when: { type: 'string' } }, required: ['owner', 'task'] } },
    strengths: { type: 'array', items: { type: 'string' } },
    improve: { type: 'array', items: { type: 'string' } },
    resources: { type: 'array', items: { type: 'string' } },
    issues: { type: 'array', items: { type: 'object', properties: { raisedBy: { type: 'string' }, issue: { type: 'string' }, outcome: { type: 'string' } }, required: ['issue'] } },
    quotes: { type: 'array', items: { type: 'object', properties: { speaker: { type: 'string' }, quote: { type: 'string' } }, required: ['quote'] } },
    nextSteps: { type: 'string' },
  },
  required: ['title', 'overview', 'topics', 'guidance', 'actionItems', 'issues'],
};

/** A report as stored and sent: every field present and trimmed, whatever the model returned. */
export function cleanReport(d = {}) {
  return {
    title: str(d.title, 160) || 'Mentor session report',
    overview: str(d.overview, 2500),
    menteeGoal: str(d.menteeGoal, 600),
    topics: list(d.topics, 8).map((t) => ({ topic: str(t?.topic, 120), summary: str(t?.summary, 1500) })).filter((t) => t.topic || t.summary),
    guidance: list(d.guidance, 10).map((g) => ({ advice: str(g?.advice, 400), why: str(g?.why, 800), how: str(g?.how, 800) })).filter((g) => g.advice),
    actionItems: list(d.actionItems, 12).map((a) => ({ owner: ['mentee', 'mentor', 'both'].includes(a?.owner) ? a.owner : 'mentee', task: str(a?.task, 300), when: str(a?.when, 80) })).filter((a) => a.task),
    strengths: list(d.strengths, 8).map((x) => str(x, 300)).filter(Boolean),
    improve: list(d.improve, 8).map((x) => str(x, 300)).filter(Boolean),
    resources: list(d.resources, 10).map((x) => str(x, 300)).filter(Boolean),
    issues: list(d.issues, 8).map((i) => ({ raisedBy: str(i?.raisedBy, 80), issue: str(i?.issue, 600), outcome: str(i?.outcome, 600) })).filter((i) => i.issue),
    quotes: list(d.quotes, 5).map((q) => ({ speaker: str(q?.speaker, 80), quote: str(q?.quote, 400) })).filter((q) => q.quote),
    nextSteps: str(d.nextSteps, 1000),
  };
}

const clock = (ms, startMs) => {
  const s = Math.max(0, Math.round((ms - startMs) / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const roleOf = (s, userId) => (userId === s.mentorId ? 'mentor' : userId === s.menteeId ? 'mentee' : 'guest');

/** Transcript as plain text: "[mm:ss] Name (mentor): words". */
export function transcriptText(s, lines) {
  const start = lines[0]?.ts ?? 0;
  return lines.map((l) => `[${clock(l.ts, start)}] ${l.name} (${roleOf(s, l.userId)}): ${l.text}`).join('\n');
}

/** The model input: who met, what for, and the transcript (trimmed to fit). */
export function reportInput(s, lines, { categoryLabel = s.category } = {}) {
  const text = transcriptText(s, lines);
  const max = 120_000;
  return [
    `Session: ${categoryLabel}, ${s.durationMin ?? 30} minutes, on ${new Date(s.startAt).toUTCString()}.`,
    `Mentor: ${s.mentorName}${s.mentorHeadline ? `, ${s.mentorHeadline}` : ''}.`,
    `Mentee: ${s.menteeName}${s.menteeHeadline ? `, ${s.menteeHeadline}` : ''}.`,
    s.goal ? `What the mentee asked for when booking: ${s.goal}` : '',
    '',
    `Transcript (${lines.length} lines${text.length > max ? ', the middle was cut to fit' : ''}):`,
    text.length > max ? `${text.slice(0, max / 2)}\n[…]\n${text.slice(-max / 2)}` : text,
  ].filter((x) => x !== '').join('\n');
}

/** Ask the model for the report (fallback model on a busy error). Throws if both fail. */
export async function writeReport({ generate, apiKey, model, fallbackModel, retryable = () => false, session, lines, categoryLabel }) {
  const args = { apiKey, system: REPORT_SYSTEM, input: reportInput(session, lines, { categoryLabel }), schema: REPORT_SCHEMA, timeoutMs: 90_000 };
  let raw;
  try { raw = await generate({ ...args, model }); } catch (err) {
    if (!fallbackModel || fallbackModel === model || !retryable(err)) throw err;
    raw = await generate({ ...args, model: fallbackModel });
  }
  return cleanReport(JSON.parse(raw));
}

/** Without AI (no key on this server): a plain record with the facts and the transcript. */
export function basicReport(s, lines, { categoryLabel = s.category } = {}) {
  const by = (role) => lines.filter((l) => roleOf(s, l.userId) === role).length;
  return cleanReport({
    title: `${categoryLabel} session record`,
    overview: `A ${s.durationMin ?? 30}-minute ${categoryLabel} session between ${s.mentorName} (mentor) and ${s.menteeName} (mentee). The transcript has ${lines.length} lines: ${by('mentor')} from the mentor and ${by('mentee')} from the mentee. An AI summary isn't available on this server, so the full transcript below is the record of the session.`,
    menteeGoal: s.goal ?? '',
  });
}

/* ---------------- PDF ---------------- */

let fonts = null;
function loadFonts() {
  if (fonts) return fonts;
  try {
    const dir = join(dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')), 'standard_fonts');
    fonts = {
      regular: readFileSync(join(dir, 'LiberationSans-Regular.ttf')).toString('base64'),
      bold: readFileSync(join(dir, 'LiberationSans-Bold.ttf')).toString('base64'),
    };
  } catch { fonts = {}; }
  return fonts;
}
/** Liberation Sans covers Latin, Greek and Cyrillic; other scripts (e.g. Hindi) are left to the in-app view. */
const printable = (t) => String(t ?? '').replace(/[—–]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/₹/g, 'Rs ').replace(/[^\u0009\u000A -ɏͰ-ϿЀ-ӿ€£•·…]/g, '');
const hasOtherScript = (t) => /[^\u0000-ɏͰ-ϿЀ-ӿ -⃏]/.test(t);

/**
 * The report as a PDF (A4): title block, overview, topics, guidance, action items, issues,
 * quotes, then the transcript as an appendix. Returns a Buffer.
 */
export async function reportPdf(s, report, lines, { categoryLabel = s.category, appUrl = 'https://huddlex.io' } = {}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const f = loadFonts();
  let font = 'helvetica';
  if (f.regular) {
    doc.addFileToVFS('LiberationSans-Regular.ttf', f.regular);
    doc.addFont('LiberationSans-Regular.ttf', 'Liberation', 'normal');
    doc.addFileToVFS('LiberationSans-Bold.ttf', f.bold);
    doc.addFont('LiberationSans-Bold.ttf', 'Liberation', 'bold');
    font = 'Liberation';
  }
  doc.setProperties({ title: report.title, subject: `${s.mentorName} & ${s.menteeName}`, creator: 'huddlex' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 50;
  const width = W - M * 2;
  let y = M;
  const NAVY = [10, 25, 78];
  const MUTED = [100, 112, 140];
  const ensure = (h) => { if (y + h > H - M) { doc.addPage(); y = M; } };
  const text = (t, { size = 10.5, bold = false, color = [30, 41, 59], gap = 4, indent = 0 } = {}) => {
    doc.setFont(font, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const rows = doc.splitTextToSize(printable(t), width - indent);
    for (const row of rows) { ensure(size * 1.35); doc.text(row, M + indent, y + size); y += size * 1.35; }
    y += gap;
  };
  const heading = (t) => { ensure(40); y += 10; text(t, { size: 13, bold: true, color: NAVY, gap: 6 }); };
  const bullet = (t, indent = 12) => {
    doc.setFont(font, 'normal'); doc.setFontSize(10.5);
    ensure(14);
    doc.setTextColor(30, 107, 255); doc.text('•', M + 2, y + 10.5);
    text(t, { indent, gap: 3 });
  };

  // Title block
  doc.setFillColor(...NAVY); doc.rect(0, 0, W, 6, 'F');
  text('huddlex · Mentor session report', { size: 9, bold: true, color: [30, 107, 255], gap: 6 });
  text(report.title, { size: 20, bold: true, color: NAVY, gap: 8 });
  const when = new Date(s.startAt);
  const facts = [
    ['Mentor', `${s.mentorName}${s.mentorHeadline ? `, ${s.mentorHeadline}` : ''}`],
    ['Mentee', `${s.menteeName}${s.menteeHeadline ? `, ${s.menteeHeadline}` : ''}`],
    ['Session', `${categoryLabel}, ${s.durationMin ?? 30} min, ${when.toUTCString().replace(':00 GMT', ' UTC')}`],
    ['Reference', s.id],
  ];
  for (const [k, v] of facts) {
    doc.setFont(font, 'bold'); doc.setFontSize(9.5); doc.setTextColor(...MUTED); ensure(14); doc.text(k, M, y + 9.5);
    text(v, { size: 9.5, indent: 70, gap: 1 });
  }
  y += 6; doc.setDrawColor(226, 232, 240); doc.line(M, y, W - M, y); y += 8;

  heading('Overview');
  text(report.overview || 'No overview.');
  if (report.menteeGoal) { text(`Goal: ${report.menteeGoal}`, { bold: true, size: 10 }); }
  if (report.topics.length) { heading('What was discussed'); for (const t of report.topics) { text(t.topic, { bold: true, gap: 2 }); text(t.summary); } }
  if (report.guidance.length) {
    heading('Guidance from the mentor');
    report.guidance.forEach((g, i) => {
      text(`${i + 1}. ${g.advice}`, { bold: true, gap: 2 });
      if (g.why) text(`Why: ${g.why}`, { indent: 14, gap: 2 });
      if (g.how) text(`How: ${g.how}`, { indent: 14 });
    });
  }
  if (report.actionItems.length) {
    heading('Action items');
    const who = { mentee: s.menteeName, mentor: s.mentorName, both: 'Both' };
    for (const a of report.actionItems) bullet(`${a.task} (${who[a.owner] ?? a.owner}${a.when ? `, ${a.when}` : ''})`);
  }
  if (report.strengths.length) { heading('Strengths noted'); report.strengths.forEach((x) => bullet(x)); }
  if (report.improve.length) { heading('Areas to work on'); report.improve.forEach((x) => bullet(x)); }
  if (report.resources.length) { heading('Resources mentioned'); report.resources.forEach((x) => bullet(x)); }
  heading('Issues raised');
  if (report.issues.length) for (const i of report.issues) bullet(`${i.raisedBy ? `${i.raisedBy}: ` : ''}${i.issue}${i.outcome ? ` Outcome: ${i.outcome}` : ''}`);
  else text('No issues were raised in the call.');
  if (report.quotes.length) { heading('Key quotes'); for (const q of report.quotes) text(`"${q.quote}"${q.speaker ? `  - ${q.speaker}` : ''}`, { indent: 10 }); }
  if (report.nextSteps) { heading('Next steps'); text(report.nextSteps); }

  // Appendix: the transcript
  doc.addPage(); y = M;
  text('Appendix: transcript', { size: 15, bold: true, color: NAVY, gap: 4 });
  text('Each person\'s own speech, turned into text in their browser during the call. Speech recognition can mishear words.', { size: 9, color: MUTED, gap: 10 });
  const all = transcriptText(s, lines);
  if (hasOtherScript(all)) text(`Parts of this transcript use a script this PDF can't show. The full transcript is in huddlex: ${appUrl.replace(/\/+$/, '')}/mentors/sessions`, { size: 9, color: MUTED, gap: 8 });
  for (const row of all.split('\n')) text(row, { size: 9, gap: 2 });

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont(font, 'normal'); doc.setFontSize(8); doc.setTextColor(...MUTED);
    doc.text(`huddlex session report · ${s.mentorName} & ${s.menteeName} · ${when.toISOString().slice(0, 10)}`, M, H - 24);
    doc.text(`Page ${p} of ${pages}`, W - M, H - 24, { align: 'right' });
  }
  return Buffer.from(doc.output('arraybuffer'));
}
