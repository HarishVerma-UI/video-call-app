// Public CV links: a member publishes their CV at <app>/cv/<handle>, readable by
// anyone with the link (no sign-in). Opt-in only; the member can unpublish.
//
//   GET    /api/career/public-cv                your published link (or null)            [signed in]
//   GET    /api/career/public-cv/check?handle=  is this handle free?                     [signed in]
//   PUT    /api/career/public-cv                publish { cv, template, handle,           [signed in]
//                                                showContact?, resume? }
//   DELETE /api/career/public-cv                unpublish                                [signed in]
//   GET    /api/public/cv/:slug                 the published CV                         [anyone]
//
// The member picks the handle (priya-sharma). Phone and email are hidden from the
// public copy unless they switch "show contact details" on. Links published
// before handles existed (<app>/<mobile number>) keep working until republished.
// Public reads are rate-limited per IP so nobody can cheaply walk through links.
import { HttpError, clientIp, readJson, sendJson } from './http.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { cleanCv } from './cvChat.js';

export const CV_TEMPLATES = ['modern-tech', 'executive-classic', 'minimalist-creative', 'startup-compact', 'ats-pro', 'split-banner', 'timeline-eng', 'nordic-right', 'bold-editorial', 'modern-geometric'];
const RESERVED = new Set(['admin', 'api', 'app', 'cv', 'cvs', 'login', 'logout', 'register', 'signup', 'huddle', 'support', 'privacy', 'terms', 'help', 'jobs', 'job', 'career', 'careers', 'about', 'settings', 'profile', 'null', 'undefined', 'www', 'mail', 'root', 'me']);
const MAX_RESUME_BYTES = 900 * 1024; // a New CV design with a small inline photo

/** "+91 98765-43210" → "919876543210"; null unless 7–15 digits (E.164 length). Legacy links only. */
export function phoneSlug(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 ? digits : null;
}

/** "Priya Sharma!" → "priya-sharma" (lower-case letters, digits and single hyphens). */
export function cleanHandle(h) {
  return String(h ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
}
/** Why a handle can't be used, or '' when it can. */
export function handleProblem(h) {
  if (h.length < 3) return 'Use at least 3 letters or numbers.';
  if (/^\d+$/.test(h)) return 'Add at least one letter.';
  if (RESERVED.has(h)) return 'That handle is reserved, try another.';
  return '';
}

/** Remove what must never run on someone else's screen: external loads and old IE tricks. */
function safeCss(css) {
  return String(css ?? '').slice(0, 8000).replace(/@import[^;]*;?/gi, '').replace(/url\s*\([^)]*\)/gi, 'none').replace(/expression\s*\(/gi, '(').replace(/<\/?style/gi, '');
}
function cleanResume(r) {
  if (!r || typeof r !== 'object' || !r.basics || !Array.isArray(r.sections) || !r.design) return null;
  const copy = JSON.parse(JSON.stringify(r));
  copy.design.customCss = safeCss(copy.design.customCss);
  const photo = String(copy.basics.photo ?? '');
  if (photo && !/^data:image\/(jpeg|png|webp);base64,/i.test(photo) && !/^https:\/\//i.test(photo)) copy.basics.photo = '';
  return copy;
}
/** The copy anyone can see: contact details only when the owner chose to show them. */
function publicView(doc) {
  const show = doc.showContact !== false; // legacy number links were published with contact visible
  const cv = cleanCv(doc.cv);
  const resume = doc.resume ? JSON.parse(JSON.stringify(doc.resume)) : null;
  if (!show) {
    cv.email = ''; cv.phone = '';
    if (resume) { resume.basics.email = ''; resume.basics.phone = ''; }
  }
  return { cv, template: doc.template, resume, showContact: show, updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : doc.updatedAt };
}

const shape = (d) => d && {
  slug: d.slug, handle: /^\d+$/.test(d.slug) ? null : d.slug, template: d.template,
  showContact: d.showContact !== false, hasDesign: !!d.resume,
  updatedAt: d.updatedAt instanceof Date ? d.updatedAt.toISOString() : d.updatedAt,
};

export function createPublicCv({ store, requireUser, trustProxy = false, log = () => {} }) {
  const readLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
  const writeLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

  return {
    async handle(req, res, pathname, url) {
      const pub = pathname.match(/^\/api\/public\/cv\/([a-z0-9-]{1,40})$/);
      if (pub && req.method === 'GET') {
        const lim = readLimiter.hit(clientIp(req, trustProxy));
        if (!lim.ok) throw new HttpError(429, 'Too many requests, try again in a minute.', { retryAfterSec: lim.retryAfterSec });
        const doc = await store.get(pub[1]);
        if (!doc) throw new HttpError(404, 'No CV is published at this link.');
        sendJson(res, 200, publicView(doc), { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
        return true;
      }

      if (pathname === '/api/career/public-cv/check' && req.method === 'GET') {
        const user = await requireUser(req);
        const handle = cleanHandle(url?.searchParams.get('handle'));
        const problem = handleProblem(handle);
        const owner = problem ? null : await store.get(handle);
        const taken = !!owner && owner.userId !== user.id;
        sendJson(res, 200, { handle, available: !problem && !taken, problem: problem || (taken ? 'That handle is taken, try another.' : '') });
        return true;
      }

      if (pathname !== '/api/career/public-cv') return false;
      const user = await requireUser(req);
      if (req.method === 'GET') {
        sendJson(res, 200, { published: shape(await store.getByUser(user.id)) });
        return true;
      }
      if (req.method === 'DELETE') {
        await store.removeByUser(user.id);
        log(`public cv unpublished by ${user.id}`);
        sendJson(res, 200, { published: null });
        return true;
      }
      if (req.method === 'PUT') {
        const lim = writeLimiter.hit(user.id);
        if (!lim.ok) throw new HttpError(429, 'Too many updates, wait a moment.', { retryAfterSec: lim.retryAfterSec });
        const b = await readJson(req, MAX_RESUME_BYTES + 128 * 1024);
        const cv = cleanCv(b.cv);
        if (!cv.name) throw new HttpError(400, 'Add your name to the CV first.');
        const handle = cleanHandle(b.handle || cv.name);
        const problem = handleProblem(handle);
        if (problem) throw new HttpError(400, problem, { fields: { handle: problem } });
        const owner = await store.get(handle);
        if (owner && owner.userId !== user.id) throw new HttpError(409, 'That handle is taken, try another.', { code: 'handle-taken', fields: { handle: 'That handle is taken, try another.' } });
        const resume = b.resume ? cleanResume(b.resume) : null;
        if (resume && JSON.stringify(resume).length > MAX_RESUME_BYTES) throw new HttpError(413, 'This CV is too large to publish. Use a smaller photo.');
        const template = CV_TEMPLATES.includes(b.template) ? b.template : CV_TEMPLATES[0];
        const doc = await store.put(user.id, handle, { cv, template, resume, showContact: b.showContact === true });
        log(`public cv published by ${user.id} at /cv/${handle}`);
        sendJson(res, 200, { published: shape(doc) });
        return true;
      }
      throw new HttpError(405, 'Method not allowed');
    },
    close() { readLimiter.close(); writeLimiter.close(); },
  };
}
