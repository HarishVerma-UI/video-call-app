// Request Talent enquiries from the public site, and the admin lead list.
//
//   POST   /api/public/enquiries        { name, email, company, phone?, service, roles?, message, consent }
//                                       → 201 { ok, id }                                     [anyone, rate-limited]
//   GET    /api/admin/enquiries         ?status=&search=&page=&limit= → { leads, total, counts }   [super admin]
//   PATCH  /api/admin/enquiries/:id     { status?, note? }                                    [super admin]
//
// Leads live in the settings store ("lead.<id>"), so they work with MongoDB and the
// in-memory store alike. A new lead is emailed to LEADS_EMAIL (or ADMIN_EMAIL) when mail is set up.
import { randomBytes } from 'node:crypto';
import { HttpError, clientIp, readJson, sendJson } from './http.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { recordAudit, actorOf } from './audit.js';
import { isSuperAdmin } from './auth/roles.js';
import { escapeHtml, layout } from './mailer.js';

export const LEAD_SERVICES = {
  'it-recruitment': 'IT & Technology Recruitment',
  permanent: 'Permanent Recruitment',
  contract: 'Contract & Project Hiring',
  sourcing: 'Talent Sourcing & Screening',
  partnership: 'Recruitment Partnerships',
  other: 'Something else',
};
export const LEAD_STATUSES = ['new', 'contacted', 'qualified', 'won', 'lost'];
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const leadKey = (id) => `lead.${id}`;

export function createLeads({ settings, requireUser, mailer, notifyTo = [], trustProxy = false, log = () => {} }) {
  const recipients = notifyTo.filter((e) => EMAIL_RX.test(e));
  const byIp = createRateLimiter({ limit: 5, windowMs: 15 * 60_000 });

  async function submit(req, res) {
    if (!settings) throw new HttpError(503, 'Enquiries aren’t available right now.');
    const limited = byIp.hit(clientIp(req, trustProxy));
    if (!limited.ok) throw new HttpError(429, 'Too many enquiries in a row. Try again in a few minutes.', { retryAfterSec: limited.retryAfterSec });
    const b = await readJson(req, 16 * 1024);
    // A field real people never see: bots fill it in.
    if (str(b.website, 200)) return sendJson(res, 201, { ok: true });
    const lead = {
      name: str(b.name, 120),
      email: str(b.email, 200).toLowerCase(),
      company: str(b.company, 160),
      phone: str(b.phone, 40),
      service: Object.hasOwn(LEAD_SERVICES, b.service) ? b.service : 'other',
      roles: str(b.roles, 300),
      message: str(b.message, 3000),
    };
    const errs = {};
    if (lead.name.length < 2) errs.name = 'Enter your name.';
    if (!EMAIL_RX.test(lead.email)) errs.email = 'Enter a valid work email.';
    if (lead.company.length < 2) errs.company = 'Enter your company name.';
    if (lead.phone && !/^[+()\d\s.-]{6,40}$/.test(lead.phone)) errs.phone = 'Enter a valid phone number.';
    if (lead.message.length < 10) errs.message = 'Tell us a little about the roles you need (10+ characters).';
    if (b.consent !== true) errs.consent = 'Agree to be contacted about this enquiry.';
    if (Object.keys(errs).length) throw new HttpError(400, Object.values(errs)[0], { fields: errs });

    const at = new Date().toISOString();
    const id = `${at.replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomBytes(4).toString('hex')}`;
    await settings.set(leadKey(id), { id, ...lead, status: 'new', note: '', at, updatedAt: at });
    log(`lead ${id} from ${lead.company}`);
    recordAudit({ actorId: null, actorName: `${lead.name} (website)`, action: 'sent a talent request', category: 'leads', target: `${lead.company} · ${LEAD_SERVICES[lead.service]}` });

    if (mailer?.configured && recipients.length) {
      const rows = [['Name', lead.name], ['Company', lead.company], ['Email', lead.email], ['Phone', lead.phone || '—'], ['Service', LEAD_SERVICES[lead.service]], ['Roles', lead.roles || '—'], ['Message', lead.message]];
      mailer.send({
        to: recipients,
        replyTo: lead.email,
        subject: `New talent request: ${lead.company}`,
        text: rows.map(([k, v]) => `${k}: ${v}`).join('\n'),
        html: layout(`<h2 style="margin:0 0 12px">New talent request</h2><table cellpadding="6">${rows.map(([k, v]) => `<tr><td><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>`),
      }).then((r) => { if (!r?.delivered) log(`lead ${id} email not delivered`); }).catch((e) => log(`lead email failed: ${e?.message || e}`));
    }
    sendJson(res, 201, { ok: true, id });
  }

  async function requireAdmin(req) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    return user;
  }

  async function list(req, res, url) {
    await requireAdmin(req);
    const sp = url.searchParams;
    const page = Math.max(1, parseInt(sp.get('page'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit'), 10) || 25));
    const status = sp.get('status') || '';
    const q = (sp.get('search') || '').trim().toLowerCase();
    const all = settings ? (await settings.list('lead.')).map((d) => d.value).filter(Boolean) : [];
    const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
    for (const l of all) counts[l.status] = (counts[l.status] ?? 0) + 1;
    let rows = all;
    if (status) rows = rows.filter((l) => l.status === status);
    if (q) rows = rows.filter((l) => [l.name, l.email, l.company, l.roles, l.message].some((v) => String(v || '').toLowerCase().includes(q)));
    rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    sendJson(res, 200, { leads: rows.slice((page - 1) * limit, page * limit), total: rows.length, page, limit, counts, services: LEAD_SERVICES });
  }

  async function update(req, res, id) {
    const user = await requireAdmin(req);
    const cur = settings ? await settings.get(leadKey(id)) : null;
    if (!cur?.value) throw new HttpError(404, 'Enquiry not found.');
    const b = await readJson(req, 8 * 1024);
    const next = { ...cur.value };
    if (b.status !== undefined) {
      if (!LEAD_STATUSES.includes(b.status)) throw new HttpError(400, 'Unknown status.');
      next.status = b.status;
    }
    if (b.note !== undefined) next.note = str(b.note, 2000);
    next.updatedAt = new Date().toISOString();
    await settings.set(leadKey(id), next, user.id);
    recordAudit({ ...actorOf(user), action: 'updated a talent request', category: 'leads', target: `${next.company} → ${next.status}` });
    sendJson(res, 200, { lead: next });
  }

  return {
    async handle(req, res, pathname, url) {
      if (pathname === '/api/public/enquiries' && req.method === 'POST') return (await submit(req, res), true);
      if (pathname === '/api/admin/enquiries' && req.method === 'GET') return (await list(req, res, url), true);
      const m = pathname.match(/^\/api\/admin\/enquiries\/([\w-]{1,40})$/);
      if (m && req.method === 'PATCH') return (await update(req, res, m[1]), true);
      return false;
    },
  };
}
