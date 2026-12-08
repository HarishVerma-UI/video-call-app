// AI job post assistant for talent partners and admins. A short chat: the assistant asks
// the few things a good job post needs (role, level, location / remote, must-have skills,
// what the person will do, salary range, company), then writes the post: description,
// requirements and keywords. Each turn returns the whole draft so the form fills as you
// chat; the recruiter reviews and posts it themselves.
//
//   POST /api/recruiter/job-ai  { messages: [{ role: 'user'|'assistant', text }], draft? }
//        → { reply, suggestions, draft, missing, ready }                       [talent partner / admin]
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

export function createJobAi({ apiKey = '', model = 'gemini-3.5-flash-lite', fallbackModel = '', requireUser, log = () => {}, generate, retryable = () => false }) {
  const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
  const configured = !!(apiKey && generate);

  async function chat(req, res) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.', { code: 'forbidden' });
    if (!configured) throw new HttpError(503, 'The AI job assistant isn’t set up on this server yet.', { code: 'ai-off' });
    const lim = limiter.hit(user.id);
    if (!lim.ok) throw new HttpError(429, 'You’re sending messages quickly, wait a moment and try again.', { retryAfterSec: lim.retryAfterSec });
    const b = await readJson(req, 64 * 1024);
    const history = (Array.isArray(b.messages) ? b.messages : []).slice(-30)
      .map((m) => ({ role: m?.role === 'assistant' ? 'Assistant' : 'Recruiter', text: str(m?.text, 2000) }))
      .filter((m) => m.text);
    if (!history.length || history.at(-1).role !== 'Recruiter') throw new HttpError(400, 'Write a message first.');
    const draft = cleanDraft(b.draft);
    const input = [
      history.length > 1 && `Conversation so far:\n${history.slice(0, -1).map((m) => `${m.role}: ${m.text}`).join('\n')}`,
      `Current job draft (JSON):\n${JSON.stringify(draft)}`,
      `Recruiter: ${history.at(-1).text}`,
    ].filter(Boolean).join('\n\n');
    let raw;
    try {
      try { raw = await generate({ apiKey, model, system: JOB_AI_SYSTEM, input, schema: JOB_AI_SCHEMA }); } catch (err) {
        if (!fallbackModel || fallbackModel === model || !retryable(err)) throw err;
        raw = await generate({ apiKey, model: fallbackModel, system: JOB_AI_SYSTEM, input, schema: JOB_AI_SCHEMA });
      }
    } catch (err) {
      log('job ai: model call failed', String(err?.message ?? err).slice(0, 200));
      throw new HttpError(502, 'The AI assistant is unavailable right now. Please try again in a moment.');
    }
    let out;
    try { out = JSON.parse(raw); } catch { throw new HttpError(502, 'The AI assistant sent an unreadable answer. Please try again.'); }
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

  async function status(req, res) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.');
    sendJson(res, 200, { configured });
  }

  async function handle(req, res, path) {
    if (path === '/api/recruiter/job-ai' && req.method === 'POST') return (await chat(req, res), true);
    if (path === '/api/recruiter/job-ai' && req.method === 'GET') return (await status(req, res), true);
    return false;
  }
  return { handle, configured };
}
