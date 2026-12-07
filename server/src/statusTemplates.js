// The emails candidates get when their application moves (Viewed, Interview, Selected…).
// Built-in defaults below; an admin can replace them for everyone, and a talent partner
// with the "talent.templates" permission can keep their own for their jobs.
// They always go from the no-reply sender (MAIL_FROM) with no reply-to address.
//
//   GET    /api/admin/status-templates            → { templates, tags }            [super admin]
//   PUT    /api/admin/status-templates/:status    { enabled, subject, body, button }
//   DELETE /api/admin/status-templates/:status    back to the built-in default
//   GET    /api/recruiter/status-templates        same, for the partner's own     [talent.templates]
//   PUT    /api/recruiter/status-templates/:status
//   DELETE /api/recruiter/status-templates/:status back to the admin / built-in one
//   POST   /api/(admin|recruiter)/status-templates/test   { status, subject, body, button } → to yourself
//
// Settings keys: mail.status.default.<status> (admin), mail.status.<userId>.<status> (partner).
import { HttpError, readJson, sendJson } from './http.js';
import { hasPermission, isSuperAdmin, isStaff } from './auth/roles.js';
import { recordAudit, actorOf } from './audit.js';
import { APPLICATION_STATUSES } from './jobsValidate.js';
import { escapeHtml, layout } from './mailer.js';

export const STATUS_TAGS = ['{{name}}', '{{first_name}}', '{{job_title}}', '{{company}}', '{{status}}', '{{partner_name}}', '{{note}}'];
export const STATUS_NAMES = {
  applied: 'Applied', viewed: 'Application viewed', shortlisted: 'Shortlisted', interview: 'Interview',
  on_hold: 'On hold', offer: 'Offer', hired: 'Selected', rejected: 'Not selected',
};

/** Built-in templates. {{note}} is the optional message typed when changing the status. */
export const DEFAULT_TEMPLATES = {
  applied: {
    enabled: true, button: 'See my applications',
    subject: 'We received your application for {{job_title}}',
    body: 'Hi {{first_name}},\n\nThank you for applying to {{job_title}} at {{company}}. Your application is in, and you will get an email at every step.\n\n{{note}}',
  },
  viewed: {
    enabled: true, button: 'See my applications',
    subject: 'Your application for {{job_title}} was viewed',
    body: 'Hi {{first_name}},\n\nGood news: the hiring team for {{job_title}} at {{company}} has opened your application and is reviewing it now.\n\n{{note}}',
  },
  shortlisted: {
    enabled: true, button: 'See my applications',
    subject: 'You are shortlisted for {{job_title}}',
    body: 'Hi {{first_name}},\n\nYou have been shortlisted for {{job_title}} at {{company}}. We will be in touch with the next step soon.\n\n{{note}}',
  },
  interview: {
    enabled: true, button: 'See my applications',
    subject: 'Interview for {{job_title}} at {{company}}',
    body: 'Hi {{first_name}},\n\nYou are invited to an interview for {{job_title}} at {{company}}.\n\n{{note}}\n\nGood luck!',
  },
  on_hold: {
    enabled: true, button: 'See my applications',
    subject: 'Update on your application for {{job_title}}',
    body: 'Hi {{first_name}},\n\nYour application for {{job_title}} at {{company}} is on hold for now. We will update you as soon as anything changes.\n\n{{note}}',
  },
  offer: {
    enabled: true, button: 'See my applications',
    subject: 'An offer for {{job_title}} at {{company}}',
    body: 'Hi {{first_name}},\n\nCongratulations! {{company}} would like to make you an offer for {{job_title}}.\n\n{{note}}',
  },
  hired: {
    enabled: true, button: 'See my applications',
    subject: 'You are selected for {{job_title}}',
    body: 'Hi {{first_name}},\n\nCongratulations! You have been selected for {{job_title}} at {{company}}.\n\n{{note}}',
  },
  rejected: {
    enabled: true, button: 'Find more jobs',
    subject: 'Update on your application for {{job_title}}',
    body: 'Hi {{first_name}},\n\nThank you for your interest in {{job_title}} at {{company}}. After careful review, the team has decided not to move forward with your application this time.\n\nWe wish you the best and hope you apply to other roles on huddlex.\n\n{{note}}',
  },
};

const str = (v, max) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');
const key = (owner, status) => `mail.status.${owner}.${status}`;

/** Fill the tags; an empty {{note}} line disappears with its blank line. */
export function fillStatusTags(text, v) {
  const first = String(v.name || '').trim().split(/\s+/)[0] || 'there';
  return String(text)
    .replace(/\{\{\s*name\s*\}\}/gi, v.name || 'there')
    .replace(/\{\{\s*first_name\s*\}\}/gi, first)
    .replace(/\{\{\s*job_title\s*\}\}/gi, v.jobTitle || 'the role')
    .replace(/\{\{\s*company\s*\}\}/gi, v.company || 'the company')
    .replace(/\{\{\s*status\s*\}\}/gi, STATUS_NAMES[v.status] ?? v.status ?? '')
    .replace(/\{\{\s*partner_name\s*\}\}/gi, v.partnerName || 'The hiring team')
    .replace(/\{\{\s*note\s*\}\}/gi, v.note || '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderStatusEmail(tpl, v, jobsUrl) {
  const subject = fillStatusTags(tpl.subject, v).replace(/\n/g, ' ');
  const body = fillStatusTags(tpl.body, v);
  const noReply = 'This is an automated message from a no-reply address. Please don’t reply to it; open huddlex to see your applications.';
  const paras = escapeHtml(body).split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  const button = tpl.button ? `<p style="margin:18px 0 6px"><a href="${escapeHtml(jobsUrl)}" style="display:inline-block;padding:11px 20px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">${escapeHtml(tpl.button)}</a></p>` : '';
  return {
    subject,
    text: `${body}${tpl.button ? `\n\n${tpl.button}: ${jobsUrl}` : ''}\n\n${noReply}\n\nhuddlex.io`,
    html: layout(`${paras}${button}<p style="margin:16px 0 0;font-size:12px;color:#7d89a6">${escapeHtml(noReply)}</p>`),
  };
}

export function createStatusTemplates({ settings, users, requireUser, mailer, appUrl = '', log = () => {} }) {
  const read = async (k) => (settings ? (await settings.get(k))?.value ?? null : null);

  /** The template used for a job owned by `ownerId`: theirs → admin default → built-in. */
  async function resolve(ownerId, status) {
    const base = DEFAULT_TEMPLATES[status];
    if (!base) return null;
    const own = ownerId ? await read(key(ownerId, status)) : null;
    if (own) {
      const owner = await users?.findById?.(ownerId);
      // Only while the partner still has the permission (an admin can switch it off).
      if (owner && hasPermission(owner, 'talent.templates')) return { ...base, ...own, source: 'partner' };
    }
    const def = await read(key('default', status));
    return def ? { ...base, ...def, source: 'admin' } : { ...base, source: 'default' };
  }

  /** Subject/body/html for one application, plus whether it's switched on. */
  async function compose({ app, job, status, note = '', actor }) {
    const tpl = await resolve(job?.postedBy, status);
    if (!tpl) return null;
    let name = app.userName;
    let to = app.guest?.email ?? '';
    if (!app.guest) {
      const u = await users?.findById?.(app.userId);
      name = u?.name || name;
      to = u?.email ?? '';
    }
    const owner = job?.postedBy ? await users?.findById?.(job.postedBy) : null;
    const v = { name, jobTitle: job?.title, company: job?.company, status, note: str(note, 2000), partnerName: owner?.name || actor?.name };
    return { to, enabled: tpl.enabled !== false, source: tpl.source, ...renderStatusEmail(tpl, v, `${appUrl || ''}/jobs`) };
  }

  /** Send it (no-reply sender, no reply-to). Returns true when an email went out. */
  async function send(args) {
    const m = await compose(args);
    if (!m || !m.enabled || !m.to || !mailer?.configured) return false;
    const r = await mailer.send({ to: m.to, subject: m.subject, text: m.text, html: m.html });
    if (!r?.delivered) log(`status email to applicant not delivered (${args.status})`);
    return Boolean(r?.delivered);
  }

  // ── template editing ───────────────────────────────────────────────────────
  async function listFor(owner, user) {
    const out = {};
    for (const s of APPLICATION_STATUSES) {
      const t = owner === 'default'
        ? { ...DEFAULT_TEMPLATES[s], ...((await read(key('default', s))) ?? {}), custom: Boolean(await read(key('default', s))) }
        : { ...(await resolve(user.id, s)), custom: Boolean(await read(key(user.id, s))) };
      delete t.source;
      out[s] = { ...t, label: STATUS_NAMES[s] };
    }
    return out;
  }
  function cleanTpl(b) {
    const t = { enabled: b.enabled !== false, subject: str(b.subject, 200), body: str(b.body, 5000), button: str(b.button, 60) };
    const fields = {};
    if (t.subject.length < 3) fields.subject = 'Add a subject.';
    if (t.body.length < 10) fields.body = 'Write the message (10+ characters).';
    if (Object.keys(fields).length) throw new HttpError(400, Object.values(fields)[0], { fields });
    return t;
  }
  async function gate(req, scope) {
    const user = await requireUser(req);
    if (scope === 'admin' && !isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    if (scope === 'recruiter' && !(isStaff(user.role) && hasPermission(user, 'talent.templates'))) {
      throw new HttpError(403, 'Ask an admin to turn on custom email templates for you.', { code: 'permission' });
    }
    return user;
  }

  async function handle(req, res, pathname) {
    const m = /^\/api\/(admin|recruiter)\/status-templates(?:\/([a-z_]+))?$/.exec(pathname);
    if (!m) return false;
    if (!settings) throw new HttpError(503, 'Templates aren’t available right now.');
    const scope = m[1];
    const user = await gate(req, scope);
    const owner = scope === 'admin' ? 'default' : user.id;
    const status = m[2];
    if (!status && req.method === 'GET') {
      sendJson(res, 200, { templates: await listFor(owner, user), tags: STATUS_TAGS, mailConfigured: Boolean(mailer?.configured) });
      return true;
    }
    if (status === 'test' && req.method === 'POST') {
      const b = await readJson(req, 32 * 1024);
      if (!APPLICATION_STATUSES.includes(b.status)) throw new HttpError(400, 'Unknown status.');
      const t = cleanTpl(b);
      if (!mailer?.configured) throw new HttpError(503, 'Email isn’t set up on this server.');
      const mail = renderStatusEmail(t, { name: user.name, jobTitle: 'Senior React Developer', company: 'Acme', status: b.status, note: 'Example note: Tuesday 10:30 IST on Google Meet.', partnerName: user.name }, `${appUrl || ''}/jobs`);
      const r = await mailer.send({ to: user.email, subject: `[Test] ${mail.subject}`, text: mail.text, html: mail.html });
      if (!r?.delivered) throw new HttpError(502, 'The test email wasn’t delivered.');
      sendJson(res, 200, { ok: true, to: user.email });
      return true;
    }
    if (!APPLICATION_STATUSES.includes(status)) throw new HttpError(404, 'Unknown status.');
    if (req.method === 'PUT') {
      const t = cleanTpl(await readJson(req, 32 * 1024));
      await settings.set(key(owner, status), t, user.id);
      recordAudit({ ...actorOf(user), action: 'edited a status email', category: 'mail', target: `${STATUS_NAMES[status]}${owner === 'default' ? ' (everyone)' : ''}` });
      sendJson(res, 200, { templates: await listFor(owner, user) });
      return true;
    }
    if (req.method === 'DELETE') {
      await settings.remove(key(owner, status));
      sendJson(res, 200, { templates: await listFor(owner, user) });
      return true;
    }
    return false;
  }

  return { handle, resolve, compose, send };
}
