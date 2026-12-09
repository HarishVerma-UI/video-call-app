// Site-wide switches an admin controls, read by the app at start-up.
//   GET /api/site-settings              { resume }        public (signed in or not)
//   GET /api/admin/site-settings        { resume }        super admin
//   PUT /api/admin/site-settings        { resume? }       super admin, audit-logged
//
// resume: show the Resume section (My CVs, the CV builder, AI CV, Tailor my CV). When it
// is off, those screens are hidden, but nothing else changes: members still apply to jobs
// with their profile CV (an uploaded CV or one made from their profile), and every CV
// API keeps working, so turning it back on loses nothing.
import { HttpError, readJson, sendJson } from './http.js';
import { isSuperAdmin } from './auth/roles.js';
import { actorOf, recordAudit } from './audit.js';

const KEY = 'site.features';
export const SITE_DEFAULTS = Object.freeze({ resume: true });

export function createSiteSettings({ settings, requireUser }) {
  async function read() {
    const v = (await settings?.get(KEY).catch(() => null))?.value ?? {};
    return { resume: v.resume !== false };
  }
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
    await settings.set(KEY, next, admin.id);
    if (next.resume !== cur.resume) {
      recordAudit({ ...actorOf(admin), action: next.resume ? 'showed the Resume section' : 'hid the Resume section', category: 'settings', target: 'Site settings' });
    }
    sendJson(res, 200, next);
    return true;
  }

  return { handle, read };
}
