// Admin: create a member's account and profile from their CV.
//
//   POST /api/admin/users/from-cv   { name, email, role?, mentor?, headline?, bio?, location?, mobile?,
//                                     skills?, experience?, education?, sendWelcome? }
//                                   → 201 { user, profile, emailed }                         [super admin]
//   POST /api/admin/users/:id/cv    raw CV file (Content-Type: pdf/doc/docx/txt, X-File-Name)
//                                   → 200 { profile }  stores it as that member's CV           [super admin]
//
// The CV is read in the browser first with the normal parser (POST /api/profile/cv/parse),
// the admin checks the fields, then these two calls create the account and attach the file.
// Accounts are passwordless: the member signs in with a one-time email code, like everyone.
import { HttpError, readJson, readRaw, sendJson } from './http.js';
import { isSuperAdmin } from './auth/roles.js';
import { DuplicateEmailError, publicUser } from './db/userStore.js';
import { publicProfile } from './db/socialStore.js';
import { MediaError } from './media.js';
import { recordAudit, actorOf } from './audit.js';
import { escapeHtml as esc, layout } from './mailer.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v, n, max) => (Array.isArray(v) ? [...new Set(v.map((x) => str(x, max)).filter(Boolean))].slice(0, n) : []);
function entries(v, shape, n = 20) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, n).map((e) => Object.fromEntries(Object.entries(shape).map(([k, max]) => [k, str(e?.[k], max)])))
    .filter((e) => Object.values(e).some(Boolean));
}
const safeFilename = (v) => (str(v, 120).replace(/[^\w.\- ()]/g, '_') || 'cv');

export function welcomeEmail({ name, email, loginUrl }) {
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = `${hi}\n\nThe huddlex team created your profile from your CV. You can sign in any time with your email (${email}); we'll send you a one-time code, no password needed:\n\n${loginUrl}\n\nCheck your profile, add anything we missed, and start applying, connecting and booking mentors.\n\nhuddlex.io`;
  const html = layout(`<p style="margin:0 0 12px">${esc(hi)}</p><p style="margin:0 0 16px">The huddlex team created your profile from your CV. Sign in with your email <strong>${esc(email)}</strong>; we'll send you a one-time code, no password needed.</p><p style="margin:0 0 16px"><a href="${esc(loginUrl)}" style="display:inline-block;padding:11px 20px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">Sign in to huddlex</a></p><p style="margin:0;color:#475273">Check your profile, add anything we missed, and start applying, connecting and booking mentors.</p>`);
  return { subject: 'Your huddlex profile is ready', text, html };
}

export function createAdminCvProfiles({ store, social = {}, media, requireUser, mailer, appUrl = '', onRegister, log = () => {} }) {
  const { profiles } = social;

  async function requireAdmin(req) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admins only.', { code: 'forbidden' });
    return user;
  }
  const base = (req) => appUrl || (req.headers.host ? `http://${req.headers.host}` : '');

  async function create(req, res) {
    const admin = await requireAdmin(req);
    const b = await readJson(req, 128 * 1024);
    const name = str(b.name, 40).replace(/\s+/g, ' ');
    const email = str(b.email, 254).toLowerCase();
    const role = b.role === 'recruiter' ? 'recruiter' : 'member';
    const fields = {};
    if (name.length < 2) fields.name = 'Name must be 2–40 characters.';
    if (!EMAIL.test(email)) fields.email = 'Enter a valid email address. The member signs in with it.';
    if (Object.keys(fields).length) throw new HttpError(400, 'Please fix the highlighted fields.', { fields });

    let user;
    try {
      user = await store.create({ name, email, passwordHash: null, role });
    } catch (err) {
      if (err instanceof DuplicateEmailError) throw new HttpError(409, 'An account with this email already exists.', { fields: { email: 'Already registered.' } });
      throw err;
    }
    await onRegister?.(user);
    const profile = await profiles.upsert(user.id, {
      name,
      headline: str(b.headline, 200),
      bio: str(b.bio, 2000),
      location: str(b.location, 120),
      mobile: str(b.mobile, 40),
      skills: list(b.skills, 40, 40),
      experience: entries(b.experience, { title: 120, company: 120, start: 20, end: 20, description: 1000 }),
      education: entries(b.education, { school: 120, degree: 120, year: 20 }),
      mentor: !!b.mentor,
    });
    let emailed = false;
    if (b.sendWelcome && mailer?.configured) {
      const r = await mailer.send({ to: email, ...welcomeEmail({ name, email, loginUrl: `${base(req)}/login` }) }).catch(() => ({ delivered: false }));
      emailed = !!r.delivered;
    }
    recordAudit({ ...actorOf(admin), action: 'created a profile from a CV', category: 'admin', target: `${name} · ${email}` });
    log(`admin  created ${email} from a CV (${role}${b.mentor ? ', mentor' : ''}); welcome email: ${emailed}`);
    sendJson(res, 201, { user: publicUser(user), profile: publicProfile(profile, { full: true }), emailed });
  }

  async function attachCv(req, res, id) {
    const admin = await requireAdmin(req);
    const user = await store.findById(id);
    if (!user) throw new HttpError(404, 'User not found.');
    const contentType = String(req.headers['content-type'] ?? '').split(';')[0].trim();
    const data = await readRaw(req);
    let key;
    try {
      key = await media.putFile({ userId: user.id, kind: 'cv', contentType, data });
    } catch (err) {
      if (err instanceof MediaError) throw new HttpError(err.status ?? 400, err.message);
      throw err;
    }
    const before = await profiles.get(user.id);
    const cvName = safeFilename(decodeURIComponent(String(req.headers['x-file-name'] ?? 'cv')));
    const profile = await profiles.upsert(user.id, { cvKey: key, cvName });
    if (before?.cvKey && before.cvKey !== key) await media.deleteFile?.(before.cvKey).catch(() => {});
    recordAudit({ ...actorOf(admin), action: 'attached a CV', category: 'admin', target: `${user.name} · ${cvName}` });
    sendJson(res, 200, { profile: publicProfile(profile, { full: true }) });
  }

  async function handle(req, res, path) {
    if (path === '/api/admin/users/from-cv' && req.method === 'POST') return (await create(req, res), true);
    const m = path.match(/^\/api\/admin\/users\/([a-f0-9]{24})\/cv$/);
    if (m && req.method === 'POST') return (await attachCv(req, res, m[1]), true);
    return false;
  }
  return { handle };
}
