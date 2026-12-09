// AI job post assistant for talent partners and admins. A short chat: the assistant asks
// the few things a good job post needs (role, level, location / remote, must-have skills,
// what the person will do, salary range, company), then writes the post: description,
// requirements and keywords. Each turn returns the whole draft so the form fills as you
// chat; the recruiter reviews and posts it themselves.
//
//   POST /api/recruiter/job-ai  { messages: [{ role: 'user'|'assistant', text }], draft? }
//        → { reply, suggestions, draft, missing, ready }                       [talent partner / admin]
//
// The same assistant writes candidate emails (the status email templates):
//   POST /api/recruiter/mail-ai { messages, draft?: { subject, body, button }, status?, tags? }
//        → { reply, suggestions, draft: { subject, body, button }, ready }    [talent partner / admin]
import { HttpError, readJson, sendJson } from './http.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { isStaff } from './auth/roles.js';
import { JOB_CATS } from './jobsValidate.js';

const TYPES = ['full-time', 'part-time', 'contract', 'internship'];
const LEVELS = ['entry', 'mid', 'senior', 'lead'];

export const JOB_AI_SYSTEM = `You help a recruiter write a job post on huddlex, a hiring platform, by chatting.
Ask ONE short question at a time (or two closely related ones), only about what is still missing, in this order of importance:
1. the role title and level, 2. company name and one line about it, 3. location and whether remote is possible,
4. 3-8 must-have skills, 5. the main things the person will do, 6. years of experience, 7. employment type, 8. salary range and currency (optional; accept "skip").
Never invent facts the recruiter did not give: no made-up company details, benefits, salaries or numbers. If something is unknown, leave that field empty.
Once title, company and skills are known, write a clear draft right away and keep improving it as you learn more.
Description: 120-220 words, plain text paragraphs, second person ("you will"), no emojis, no long dashes, no buzzwords.
Requirements: 4-8 short bullet lines without bullet characters. Skills: the 4-10 most searched keywords for this role, in their usual spelling (e.g. "TypeScript", "Node.js").
"ready" is true when title, company, skills and description are filled. "missing" lists what would still improve the post.
Offer 2-4 short reply suggestions the recruiter can tap (answers to your question, or "Make it shorter", "Looks good").`;

export const JOB_AI_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Your chat message: the next question, or what you changed.' },
    suggestions: { type: 'array', items: { type: 'string' } },
    missing: { type: 'array', items: { type: 'string' } },
    ready: { type: 'boolean' },
    draft: {
      type: 'object',
      properties: {
        title: { type: 'string' }, company: { type: 'string' },
        category: { type: 'string', enum: JOB_CATS }, type: { type: 'string', enum: TYPES }, experience: { type: 'string', enum: LEVELS },
        country: { type: 'string' }, remote: { type: 'boolean' },
        salaryMin: { type: 'integer' }, salaryMax: { type: 'integer' }, salaryCurrency: { type: 'string' },
        description: { type: 'string' },
        requirements: { type: 'array', items: { type: 'string' } },
        skills: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  required: ['reply', 'draft'],
};

const str = (v, n) => (typeof v === 'string' ? v.replace(/—/g, ', ').trim().slice(0, n) : '');
const list = (v, n, each) => (Array.isArray(v) ? v.map((x) => str(x, each)).filter(Boolean) : []).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).slice(0, n);
const int = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

/** Keep only fields a job can have, in range. */
export function cleanDraft(d = {}) {
  const out = {
    title: str(d.title, 160), company: str(d.company, 160),
    category: JOB_CATS.includes(d.category) ? d.category : 'tech',
    type: TYPES.includes(d.type) ? d.type : 'full-time',
    experience: LEVELS.includes(d.experience) ? d.experience : 'mid',
    country: str(d.country, 80), remote: d.remote === true,
    salaryMin: int(d.salaryMin), salaryMax: int(d.salaryMax), salaryCurrency: str(d.salaryCurrency, 8),
    description: str(d.description, 8000),
    requirements: list(d.requirements, 12, 200),
    skills: list(d.skills, 15, 60),
  };
  if (out.salaryMin && out.salaryMax && out.salaryMin > out.salaryMax) [out.salaryMin, out.salaryMax] = [out.salaryMax, out.salaryMin];
  return out;
}

export const MAIL_AI_SYSTEM = `You help a recruiter on huddlex, a hiring platform, write an email that candidates receive automatically, by chatting.
The email goes out when an application moves to a status (given below). It is sent from a no-reply address: never ask the candidate to reply to the email.
Write in detail but clearly: a friendly greeting, what happened, what it means for them, what happens next and what they can do now, and a warm sign-off from the recruiter.
Use these tags where they fit, exactly as written, and never invent the values they stand for: {{first_name}} (greeting), {{job_title}}, {{company}}, {{status}}, {{partner_name}} (sign-off), {{note}} (the recruiter's note for this one candidate, e.g. an interview time; put it on its own line where specifics belong).
Never invent facts: no dates, times, salaries, people, links, phone numbers or promises the recruiter did not give. If the recruiter wants something specific (like an interview slot), use {{note}} for it.
Body: plain text, short paragraphs separated by blank lines, 90-220 words unless the recruiter asks otherwise. No emojis unless asked, no long dashes, no buzzwords.
Subject: under 80 characters, specific, may use {{job_title}} and {{company}}.
Button: 2-4 words that open the candidate's applications page (e.g. "View my application"), or empty for no button.
Ask at most ONE short question when you need the tone or a detail; otherwise write the email right away and then offer improvements.
"ready" is true once subject and body are written. Offer 2-4 short reply suggestions the recruiter can tap (e.g. "More formal", "Shorter", "Add next steps", "Looks good").`;

export const MAIL_AI_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string', description: 'Your chat message: a question, or what you wrote or changed.' },
    suggestions: { type: 'array', items: { type: 'string' } },
    ready: { type: 'boolean' },
    draft: { type: 'object', properties: { subject: { type: 'string' }, body: { type: 'string' }, button: { type: 'string' } } },
  },
  required: ['reply', 'draft'],
};

/** Keep only what an email template can have. Long dashes become commas (house style). */
export function cleanMailDraft(d = {}) {
  return {
    subject: str(d.subject, 200).replace(/\s+/g, ' '),
    body: (typeof d.body === 'string' ? d.body.replace(/—/g, ', ').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 5000) : ''),
    button: str(d.button, 60),
  };
}

export function createJobAi({ apiKey = '', model = 'gemini-3.5-flash-lite', fallbackModel = '', requireUser, log = () => {}, generate, retryable = () => false }) {
  const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
  const configured = !!(apiKey && generate);

  /** Checks who may ask, reads the chat, and returns { body, history } (last message is the recruiter's). */
  async function start(req) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.', { code: 'forbidden' });
    if (!configured) throw new HttpError(503, 'The AI assistant isn’t set up on this server yet.', { code: 'ai-off' });
    const lim = limiter.hit(user.id);
    if (!lim.ok) throw new HttpError(429, 'You’re sending messages quickly, wait a moment and try again.', { retryAfterSec: lim.retryAfterSec });
    const b = await readJson(req, 64 * 1024);
    const history = (Array.isArray(b.messages) ? b.messages : []).slice(-30)
      .map((m) => ({ role: m?.role === 'assistant' ? 'Assistant' : 'Recruiter', text: str(m?.text, 2000) }))
      .filter((m) => m.text);
    if (!history.length || history.at(-1).role !== 'Recruiter') throw new HttpError(400, 'Write a message first.');
    return { b, history };
  }
  const transcript = (history) => (history.length > 1 ? `Conversation so far:\n${history.slice(0, -1).map((m) => `${m.role}: ${m.text}`).join('\n')}` : '');
  /** One model call (with the fallback model on a busy error); returns the parsed JSON. */
  async function ask(system, schema, input, what) {
    let raw;
    try {
      try { raw = await generate({ apiKey, model, system, input, schema }); } catch (err) {
        if (!fallbackModel || fallbackModel === model || !retryable(err)) throw err;
        raw = await generate({ apiKey, model: fallbackModel, system, input, schema });
      }
    } catch (err) {
      log(`${what}: model call failed`, String(err?.message ?? err).slice(0, 200));
      throw new HttpError(502, 'The AI assistant is unavailable right now. Please try again in a moment.');
    }
    try { return JSON.parse(raw); } catch { throw new HttpError(502, 'The AI assistant sent an unreadable answer. Please try again.'); }
  }

  async function chat(req, res) {
    const { b, history } = await start(req);
    const draft = cleanDraft(b.draft);
    const input = [
      transcript(history),
      `Current job draft (JSON):\n${JSON.stringify(draft)}`,
      `Recruiter: ${history.at(-1).text}`,
    ].filter(Boolean).join('\n\n');
    const out = await ask(JOB_AI_SYSTEM, JOB_AI_SCHEMA, input, 'job ai');
    // The model's draft wins field by field; anything it left empty keeps what the form had.
    const next = cleanDraft(out.draft ?? {});
    for (const k of Object.keys(next)) {
      const v = next[k];
      if (v === '' || v === null || (Array.isArray(v) && !v.length)) next[k] = draft[k];
    }
    const ready = !!(next.title && next.company && next.skills.length && next.description);
    sendJson(res, 200, {
      reply: str(out.reply, 1500) || (ready ? 'Here is your draft. Check it and post when it looks right.' : 'Tell me a bit more about the role.'),
      suggestions: list(out.suggestions, 4, 80),
      missing: list(out.missing, 8, 60),
      ready: ready && out.ready !== false,
      draft: next,
    });
  }

  async function mailChat(req, res) {
    const { b, history } = await start(req);
    const draft = cleanMailDraft(b.draft);
    const status = str(b.status, 40);
    const input = [
      status && `The email is sent when an application's status becomes: ${status}.`,
      transcript(history),
      `Current email (JSON):\n${JSON.stringify(draft)}`,
      `Recruiter: ${history.at(-1).text}`,
    ].filter(Boolean).join('\n\n');
    const out = await ask(MAIL_AI_SYSTEM, MAIL_AI_SCHEMA, input, 'mail ai');
    const next = cleanMailDraft(out.draft ?? {});
    // Anything the model left empty keeps what the editor had (the button may be emptied on purpose only if asked).
    if (!next.subject) next.subject = draft.subject;
    if (!next.body) next.body = draft.body;
    if (!next.button && out.draft?.button !== '') next.button = draft.button;
    const ready = !!(next.subject && next.body);
    sendJson(res, 200, {
      reply: str(out.reply, 1500) || (ready ? 'Here is the email. Check it and save when it looks right.' : 'Tell me what this email should say.'),
      suggestions: list(out.suggestions, 4, 80),
      missing: [],
      ready: ready && out.ready !== false,
      draft: next,
    });
  }

  async function status(req, res) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.');
    sendJson(res, 200, { configured });
  }

  async function handle(req, res, path) {
    if (path === '/api/recruiter/job-ai' && req.method === 'POST') return (await chat(req, res), true);
    if (path === '/api/recruiter/job-ai' && req.method === 'GET') return (await status(req, res), true);
    if (path === '/api/recruiter/mail-ai' && req.method === 'POST') return (await mailChat(req, res), true);
    return false;
  }
  return { handle, configured };
}
