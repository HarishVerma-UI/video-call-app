// Site-wide switches an admin controls, read by the app at start-up.
//   GET /api/site-settings              { resume, directApply, callTranscripts, sessionReports }   public
//   GET /api/admin/site-settings        { resume, directApply }     super admin
//   PUT /api/admin/site-settings        { resume?, directApply? }   super admin, audit-logged
//
// resume: show the Resume section (My CVs, the CV builder, AI CV, Tailor my CV). When it
// is off, those screens are hidden, but nothing else changes: members still apply to jobs
// with their profile CV (an uploaded CV or one made from their profile), and every CV
// API keeps working, so turning it back on loses nothing.
//
// callTranscripts: members may turn on live captions + a transcript in video calls
// (mentor session calls start with it on). Off: no captions, nothing is transcribed.
// sessionReports: after a 1:1 mentor session, AI writes a report from the transcript and
// emails it to both as a PDF. Off: no reports (existing ones stay until deleted).
//
// directApply: job categories (e.g. 'telecalling', 'non-tech') where members apply in one
// click with their profile CV: no apply popup, no other CV, no tailoring. The server holds
// to it too (POST /api/jobs/:id/apply refuses any other CV for those jobs).
import { HttpError, readJson, sendJson } from './http.js';
import { JOB_CATS } from './jobsValidate.js';
import { isSuperAdmin } from './auth/roles.js';
import { actorOf, recordAudit } from './audit.js';

const KEY = 'site.features';
export const SITE_DEFAULTS = Object.freeze({ resume: true, directApply: [], callTranscripts: true, sessionReports: true });
const cleanCats = (xs) => [...new Set((Array.isArray(xs) ? xs : []).filter((c) => JOB_CATS.includes(c)))];

/** The site switches, with defaults for anything never set. */
export async function readSiteFeatures(settings) {
  const v = (await settings?.get(KEY).catch(() => null))?.value ?? {};
  return { resume: v.resume !== false, directApply: cleanCats(v.directApply), callTranscripts: v.callTranscripts !== false, sessionReports: v.sessionReports !== false };
}

export function createSiteSettings({ settings, requireUser }) {
  const read = () => readSiteFeatures(settings);
  async function requireAdmin(req) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    return user;
  }

  async function handle(req, res, path) {
    if (path === '/api/site-settings' && req.method === 'GET') {
      sendJson(res, 200, await read(), { 'Cache-Control': 'no-store' });
      return true;
    }
    if (path !== '/api/admin/site-settings') return false;
    const admin = await requireAdmin(req);
    if (req.method === 'GET') { sendJson(res, 200, await read()); return true; }
    if (req.method !== 'PUT') return false;
    if (!settings) throw new HttpError(503, 'Settings aren’t available on this server.');
    const body = await readJson(req);
    const cur = await read();
    const next = { ...cur };
    if (body.resume !== undefined) {
      if (typeof body.resume !== 'boolean') throw new HttpError(400, 'Say whether the Resume section is shown (true or false).');
      next.resume = body.resume;
    }
    for (const k of ['callTranscripts', 'sessionReports']) {
      if (body[k] === undefined) continue;
      if (typeof body[k] !== 'boolean') throw new HttpError(400, 'Say whether it is on (true or false).');
      next[k] = body[k];
    }
    if (body.directApply !== undefined) {
      if (!Array.isArray(body.directApply) || body.directApply.some((c) => !JOB_CATS.includes(c))) {
        throw new HttpError(400, 'Choose job categories from the list.');
      }
      next.directApply = cleanCats(body.directApply);
    }
    await settings.set(KEY, next, admin.id);
    if (next.resume !== cur.resume) {
      recordAudit({ ...actorOf(admin), action: next.resume ? 'showed the Resume section' : 'hid the Resume section', category: 'settings', target: 'Site settings' });
    }
    if (next.callTranscripts !== cur.callTranscripts) {
      recordAudit({ ...actorOf(admin), action: next.callTranscripts ? 'turned on call transcripts' : 'turned off call transcripts', category: 'settings', target: 'Site settings' });
    }
    if (next.sessionReports !== cur.sessionReports) {
      recordAudit({ ...actorOf(admin), action: next.sessionReports ? 'turned on AI session reports' : 'turned off AI session reports', category: 'settings', target: 'Site settings' });
    }
    if (JSON.stringify(next.directApply) !== JSON.stringify(cur.directApply)) {
      recordAudit({ ...actorOf(admin), action: 'changed direct-apply job categories', category: 'settings', target: next.directApply.join(', ') || 'none' });
    }
    sendJson(res, 200, next);
    return true;
  }

  return { handle, read };
}
