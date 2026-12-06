// Admin bulk email: pick platform users or upload a list, write one message with
// {{name}} tags, send it throttled through the configured mailer (AWS SES SMTP in
// production), and track opens, clicks and unsubscribes per recipient.
//
//   GET  /api/admin/bulk-mail/audience            → { users, senders, mailConfigured, perSec, maxRecipients }  [super admin]
//   POST /api/admin/bulk-mail/test                { subject, body, ctaLabel?, ctaUrl? } → sent to the admin  [super admin]
//   POST /api/admin/bulk-mail/campaigns           { name?, template?, from?, subject, body, ctaLabel?, ctaUrl?, recipients:[{email,name?,userId?}] }
//   GET  /api/admin/bulk-mail/campaigns           ?page= → { campaigns, total }
//   GET  /api/admin/bulk-mail/campaigns/:id       → { campaign } (with recipients)
//   POST /api/admin/bulk-mail/campaigns/:id/stop
//
//   Public (links inside the email, signed with the JWT secret):
//   GET  /api/mail/o/:token   1×1 GIF, records an open
//   GET  /api/mail/c/:token   records a click, redirects to the campaign's button URL (never anywhere else)
//   GET  /api/mail/u/:token   unsubscribe page;  POST same URL: one-click unsubscribe (RFC 8058)
//
// Unsubscribed addresses live in the settings store ("mail.unsub.<sha256(email)>")
// and are skipped by every later campaign.
//
// "From" is picked from an allow-list (BULK_MAIL_SENDERS, else MAIL_FROM plus the
// sales / HR desks on huddlex.io), never free text, and replies go to that address.
// With AWS SES every sender must be a verified identity (verify the whole domain).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError, readJson, sendJson } from './http.js';
import { isSuperAdmin, normalizeRole } from './auth/roles.js';
import { recordAudit, actorOf } from './audit.js';
import { escapeHtml } from './mailer.js';

export const BULK_MAX_RECIPIENTS = 2000;
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const unsubKey = (email) => `mail.unsub.${createHash('sha256').update(email.toLowerCase()).digest('hex')}`;

/** "asha.verma_22@x.com" → "Asha Verma" (what the reference tool calls name auto-extraction). */
export function nameFromEmail(email) {
  const local = String(email).split('@')[0].replace(/\+.*$/, '');
  const words = local.split(/[._\-]+/).map((w) => w.replace(/\d+/g, '')).filter((w) => w.length > 1);
  if (!words.length) return '';
  return words.slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

export function fillTags(text, r) {
  const name = r.name || nameFromEmail(r.email) || 'there';
  return String(text)
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*first_name\s*\}\}/gi, name.split(' ')[0])
    .replace(/\{\{\s*email\s*\}\}/gi, r.email);
}

function bodyHtml(text) {
  return escapeHtml(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** The finished email for one recipient. `links` are absent for a test send. */
export function renderEmail({ subject, body, ctaLabel, ctaUrl, baseUrl }, r, links = null) {
  const sub = fillTags(subject, r);
  const text = fillTags(body, r);
  const btnHref = links ? links.click : ctaUrl;
  const button = ctaLabel && ctaUrl
    ? `<p style="margin:22px 0 6px"><a href="${escapeHtml(btnHref)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${escapeHtml(fillTags(ctaLabel, r))}</a></p>`
    : '';
  const unsub = links ? `<a href="${escapeHtml(links.unsubscribe)}" style="color:#7d89a6">Unsubscribe</a>` : 'Unsubscribe link appears here';
  const pixel = links ? `<img src="${escapeHtml(links.open)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">` : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#0f1b3d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e2e8f0"><a href="https://huddlex.io" style="text-decoration:none"><img src="${escapeHtml(baseUrl)}/email-logo.png" width="120" height="29" alt="huddlex" style="display:block;border:0;outline:none;height:29px;width:120px"></a></td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.6">${bodyHtml(text)}${button}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e2e8f0;font-size:12px;color:#7d89a6">huddlex.io · You're receiving this because you're on a huddlex list. ${unsub}</td></tr>
</table></td></tr></table>${pixel}</body></html>`;
  const plain = `${text}${ctaLabel && ctaUrl ? `\n\n${fillTags(ctaLabel, r)}: ${btnHref}` : ''}\n\n—\nhuddlex.io${links ? `\nUnsubscribe: ${links.unsubscribe}` : ''}`;
  return { subject: sub, html, text: plain };
}

function cleanUrl(v) {
  const s = str(v, 1000);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null;
  } catch { return null; }
}

/** "Huddlex HR <hr@huddlex.io>, sales@huddlex.io" → [{ name, email, label }] */
export function parseSenders(list) {
  return String(list ?? '').split(/[;,\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = /^(.*?)\s*<([^>]+)>$/.exec(x);
    const email = (m ? m[2] : x).trim().toLowerCase();
    const name = (m ? m[1] : '').replace(/^"|"$/g, '').trim();
    return EMAIL_RX.test(email) ? { name, email, label: name ? `${name} <${email}>` : email } : null;
  }).filter(Boolean);
}

export function defaultSenders(mailFrom) {
  const base = parseSenders(mailFrom || 'huddlex <no-reply@huddlex.io>');
  if (base[0]?.email.endsWith('@huddlex.io')) base.push(...parseSenders('Huddlex Sales Desk <sales@huddlex.io>, Huddlex HR Team <hr@huddlex.io>'));
  return base.filter((s, i, a) => a.findIndex((x) => x.email === s.email) === i);
}

export function createBulkMail({ users, profiles, settings, campaigns, requireUser, mailer, secret, appUrl = '', perSec = 5, senders: sendersIn = null, log = () => {} }) {
  const senders = sendersIn?.length ? sendersIn : defaultSenders(mailer?.from);
  const running = new Map(); // campaignId → { stop: boolean, wake?: () => void }
  let closed = false;
  const gap = Math.max(1, Math.round(1000 / Math.max(0.1, perSec)));

  const sign = (s) => createHmac('sha256', `bulk-mail:${secret}`).update(s).digest('base64url').slice(0, 22);
  const tokenFor = (cid, i) => `${cid}.${i}.${sign(`${cid}.${i}`)}`;
  function readToken(token) {
    const m = /^([a-f0-9]{24})\.(\d{1,5})\.([\w-]{22})$/.exec(token);
    if (!m) return null;
    const want = Buffer.from(sign(`${m[1]}.${m[2]}`));
    const got = Buffer.from(m[3]);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    return { cid: m[1], i: Number(m[2]) };
  }
  const linksFor = (c, i) => {
    const t = tokenFor(c.id, i);
    return { open: `${c.baseUrl}/api/mail/o/${t}.gif`, click: `${c.baseUrl}/api/mail/c/${t}`, unsubscribe: `${c.baseUrl}/api/mail/u/${t}` };
  };

  function baseUrlOf(req) {
    if (appUrl) return appUrl;
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0] || 'http';
    return `${proto}://${req.headers.host}`;
  }

  async function requireAdmin(req) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    return user;
  }
  const isUnsubscribed = async (email) => Boolean(settings && (await settings.get(unsubKey(email)))?.value);

  // ── sending ────────────────────────────────────────────────────────────────
  const pause = (state) => new Promise((resolve) => {
    const t = setTimeout(resolve, gap);
    state.wake = () => { clearTimeout(t); resolve(); };
  });

  async function run(id) {
    if (running.has(id) || closed) return;
    const state = { stop: false };
    running.set(id, state);
    try {
      const c = await campaigns.get(id);
      if (!c || c.status !== 'sending') return;
      for (let i = 0; i < c.recipients.length; i++) {
        if (state.stop || closed) break;
        const r = c.recipients[i];
        if (r.status !== 'queued') continue;
        const mail = renderEmail(c, r, linksFor(c, i));
        let ok = false;
        let error = '';
        try {
          const res = await mailer.send({
            to: r.email,
            ...mail,
            ...(c.from ? { from: c.from, replyTo: c.replyTo } : {}),
            headers: { 'List-Unsubscribe': `<${linksFor(c, i).unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
          });
          ok = Boolean(res?.delivered);
          if (!ok) error = res?.error || 'Not delivered';
        } catch (e) { error = e?.message || String(e); }
        await campaigns.markSent(id, i, ok, error);
        if (i < c.recipients.length - 1) await pause(state);
      }
      if (!closed) {
        const done = await campaigns.get(id);
        if (done?.status === 'sending') await campaigns.setStatus(id, state.stop ? 'stopped' : 'done', { finishedAt: new Date().toISOString() });
        log(`bulk mail ${id}: ${done?.sent ?? 0} sent, ${done?.failed ?? 0} failed`);
      }
    } catch (e) {
      log(`bulk mail ${id} stopped by an error: ${e?.message || e}`);
    } finally {
      running.delete(id);
    }
  }

  // Pick up campaigns that were mid-send when the server restarted.
  if (campaigns && mailer?.configured) {
    setTimeout(() => {
      if (closed) return;
      campaigns.activeIds().then((ids) => ids.forEach((id) => run(id))).catch(() => {});
    }, 2000).unref?.();
  }

  // ── admin routes ───────────────────────────────────────────────────────────
  async function audience(req, res) {
    await requireAdmin(req);
    const all = (await users.list({ limit: 10_000 })).filter((u) => EMAIL_RX.test(u.email ?? ''));
    const profs = new Map((await profiles.getMany(all.map((u) => u.id))).map((p) => [p.userId, p]));
    const unsub = new Set(settings ? (await settings.list('mail.unsub.')).map((d) => d.key) : []);
    sendJson(res, 200, {
      senders: senders.map((x) => x.label),
      users: all.map((u) => {
        const p = profs.get(u.id) ?? {};
        return {
          id: u.id,
          email: u.email,
          name: p.name || u.name || '',
          role: normalizeRole(u.role),
          headline: p.headline ?? '',
          skills: (p.skills ?? []).slice(0, 30),
          mentor: Boolean(p.mentor),
          unsubscribed: unsub.has(unsubKey(u.email)),
          createdAt: u.createdAt,
        };
      }),
      mailConfigured: Boolean(mailer?.configured),
      perSec,
      maxRecipients: BULK_MAX_RECIPIENTS,
    });
  }

  function readMessage(b) {
    const msg = {
      name: str(b.name, 120),
      template: str(b.template, 40),
      subject: str(b.subject, 200),
      body: typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').trim().slice(0, 20_000) : '',
      ctaLabel: str(b.ctaLabel, 60),
      ctaUrl: cleanUrl(b.ctaUrl),
    };
    const errs = {};
    const sender = b.from ? senders.find((x) => x.label === b.from || x.email === String(b.from).toLowerCase()) : senders[0];
    if (!sender) errs.from = 'Pick a sender from the list.';
    else if (sender !== senders[0] || b.from) { msg.from = sender.label; msg.replyTo = sender.email; }
    if (msg.subject.length < 2) errs.subject = 'Add a subject line.';
    if (msg.body.length < 5) errs.body = 'Write the message.';
    if (msg.ctaUrl === null) errs.ctaUrl = 'The button link must start with https://';
    if (msg.ctaUrl && !msg.ctaLabel) errs.ctaLabel = 'Give the button a label.';
    if (Object.keys(errs).length) throw new HttpError(400, Object.values(errs)[0], { fields: errs });
    if (!msg.ctaLabel) msg.ctaUrl = '';
    return msg;
  }

  async function testSend(req, res) {
    const user = await requireAdmin(req);
    if (!mailer?.configured) throw new HttpError(503, 'Email isn’t set up on this server (SMTP / SES).');
    if (!EMAIL_RX.test(user.email ?? '')) throw new HttpError(400, 'Your admin account has no real email address to send a test to.');
    const msg = readMessage(await readJson(req, 64 * 1024));
    const mail = renderEmail({ ...msg, baseUrl: baseUrlOf(req) }, { email: user.email, name: user.name });
    const r = await mailer.send({ to: user.email, ...mail, subject: `[Test] ${mail.subject}`, ...(msg.from ? { from: msg.from, replyTo: msg.replyTo } : {}) });
    if (!r?.delivered) throw new HttpError(502, `The test email wasn’t delivered${r?.error ? `: ${r.error}` : '.'}`);
    sendJson(res, 200, { ok: true, to: user.email });
  }

  async function create(req, res) {
    const user = await requireAdmin(req);
    if (!mailer?.configured) throw new HttpError(503, 'Email isn’t set up on this server (SMTP / SES).');
    const b = await readJson(req, 1024 * 1024);
    const msg = readMessage(b);
    const list = Array.isArray(b.recipients) ? b.recipients : [];
    const seen = new Set();
    const recipients = [];
    let invalid = 0;
    for (const x of list) {
      const email = str(x?.email, 200).toLowerCase();
      if (!EMAIL_RX.test(email)) { invalid++; continue; }
      if (seen.has(email)) continue;
      seen.add(email);
      recipients.push({ email, name: str(x?.name, 120) || nameFromEmail(email), ...(x?.userId ? { userId: str(x.userId, 64) } : {}), status: 'queued' });
    }
    if (!recipients.length) throw new HttpError(400, 'Add at least one valid email address.', { fields: { recipients: 'No valid recipients.' } });
    if (recipients.length > BULK_MAX_RECIPIENTS) throw new HttpError(400, `One campaign can go to at most ${BULK_MAX_RECIPIENTS} people. Split the list.`, { fields: { recipients: 'Too many recipients.' } });
    for (const r of recipients) if (await isUnsubscribed(r.email)) { r.status = 'skipped'; r.error = 'Unsubscribed'; }

    const c = await campaigns.create({
      ...msg,
      name: msg.name || msg.subject,
      baseUrl: baseUrlOf(req),
      createdBy: user.id,
      createdByName: user.name ?? '',
      total: recipients.length,
      recipients,
    });
    recordAudit({ ...actorOf(user), action: 'sent a bulk email', category: 'mail', target: `${c.name} · ${recipients.length} recipients` });
    run(c.id);
    const { recipients: _r, ...summary } = c;
    sendJson(res, 201, { campaign: summary, invalid, duplicates: list.length - invalid - recipients.length });
  }

  async function list(req, res, url) {
    await requireAdmin(req);
    const page = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
    const { items, total } = await campaigns.list({ page, limit: 20 });
    sendJson(res, 200, { campaigns: items, total, page, limit: 20, mailConfigured: Boolean(mailer?.configured) });
  }

  async function detail(req, res, id) {
    await requireAdmin(req);
    const c = await campaigns.get(id);
    if (!c) throw new HttpError(404, 'Campaign not found.');
    sendJson(res, 200, { campaign: c });
  }

  async function stop(req, res, id) {
    const user = await requireAdmin(req);
    const c = await campaigns.get(id);
    if (!c) throw new HttpError(404, 'Campaign not found.');
    const state = running.get(id);
    if (state) { state.stop = true; state.wake?.(); }
    const next = c.status === 'sending' ? await campaigns.setStatus(id, 'stopped', { finishedAt: new Date().toISOString() }) : c;
    recordAudit({ ...actorOf(user), action: 'stopped a bulk email', category: 'mail', target: c.name });
    const { recipients: _r, ...summary } = next;
    sendJson(res, 200, { campaign: summary });
  }

  // ── public tracking routes ─────────────────────────────────────────────────
  function gif(res) {
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': GIF.length, 'Cache-Control': 'no-store, max-age=0' });
    res.end(GIF);
  }

  async function open(res, token) {
    const t = readToken(token);
    if (t) await campaigns.recordOpen(t.cid, t.i).catch(() => {});
    gif(res);
  }

  async function click(res, token) {
    const t = readToken(token);
    const c = t ? await campaigns.get(t.cid) : null;
    const to = c?.ctaUrl || 'https://huddlex.io';
    if (c) await campaigns.recordClick(t.cid, t.i).catch(() => {});
    res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
    res.end();
  }

  function page(res, status, title, text, form = '') {
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)} · huddlex</title></head>
<body style="margin:0;background:#f8fafc;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#0f1b3d;display:grid;place-items:center;min-height:100vh">
<main style="max-width:440px;margin:24px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px"><h1 style="font-size:20px;margin:0 0 10px">${escapeHtml(title)}</h1><p style="margin:0 0 16px;line-height:1.55;color:#475569">${text}</p>${form}<p style="margin:16px 0 0;font-size:13px"><a href="https://huddlex.io" style="color:#4f46e5">huddlex.io</a></p></main></body></html>`;
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    res.end(html);
  }

  async function unsubscribe(req, res, token) {
    const t = readToken(token);
    const c = t ? await campaigns.get(t.cid) : null;
    const r = c?.recipients?.[t.i];
    if (!r) return page(res, 404, 'Link not recognised', 'This unsubscribe link is broken or expired. Reply to the email and we’ll remove you by hand.');
    if (req.method === 'GET') {
      if (await isUnsubscribed(r.email)) return page(res, 200, 'You’re unsubscribed', `${escapeHtml(r.email)} won’t get huddlex campaign emails any more.`);
      return page(res, 200, 'Unsubscribe?', `Stop huddlex campaign emails to <b>${escapeHtml(r.email)}</b>? Sign-in codes and replies about your own applications still arrive.`,
        `<form method="post"><button type="submit" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:11px 20px;font-weight:600;cursor:pointer">Unsubscribe</button></form>`);
    }
    req.resume(); // one-click POST bodies are "List-Unsubscribe=One-Click"; nothing to read
    if (settings) await settings.set(unsubKey(r.email), { at: new Date().toISOString(), campaignId: c.id });
    await campaigns.recordUnsubscribe(c.id, t.i).catch(() => {});
    page(res, 200, 'You’re unsubscribed', `${escapeHtml(r.email)} won’t get huddlex campaign emails any more.`);
  }

  return {
    async handle(req, res, pathname, url) {
      if (!pathname.startsWith('/api/admin/bulk-mail') && !pathname.startsWith('/api/mail/')) return false;
      if (!campaigns) throw new HttpError(503, 'Bulk email isn’t available right now.');
      const m = req.method;
      if (pathname === '/api/admin/bulk-mail/audience' && m === 'GET') return (await audience(req, res), true);
      if (pathname === '/api/admin/bulk-mail/test' && m === 'POST') return (await testSend(req, res), true);
      if (pathname === '/api/admin/bulk-mail/campaigns' && m === 'POST') return (await create(req, res), true);
      if (pathname === '/api/admin/bulk-mail/campaigns' && m === 'GET') return (await list(req, res, url), true);
      let x = pathname.match(/^\/api\/admin\/bulk-mail\/campaigns\/([a-f0-9]{24})(\/stop)?$/);
      if (x && !x[2] && m === 'GET') return (await detail(req, res, x[1]), true);
      if (x && x[2] && m === 'POST') return (await stop(req, res, x[1]), true);
      x = pathname.match(/^\/api\/mail\/o\/([\w.-]{1,80}?)(?:\.gif)?$/);
      if (x && m === 'GET') return (await open(res, x[1]), true);
      x = pathname.match(/^\/api\/mail\/c\/([\w.-]{1,80})$/);
      if (x && m === 'GET') return (await click(res, x[1]), true);
      x = pathname.match(/^\/api\/mail\/u\/([\w.-]{1,80})$/);
      if (x && (m === 'GET' || m === 'POST')) return (await unsubscribe(req, res, x[1]), true);
      return false;
    },
    close() {
      closed = true;
      for (const s of running.values()) { s.stop = true; s.wake?.(); }
    },
  };
}
