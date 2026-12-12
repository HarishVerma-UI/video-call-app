// Outbound email: sign-in codes, password resets and application alerts.
//
// Configure ONE of these with env vars (never commit the values):
//   SMTP (e.g. Amazon SES):  SMTP_HOST, SMTP_PORT (587 → STARTTLS, 465 → TLS), SMTP_USER, SMTP_PASS
//   HTTP mail API:           MAIL_API_URL + MAIL_API_KEY (Resend/Postmark style JSON POST)
// plus MAIL_FROM, e.g. "huddlex <no-reply@huddlex.io>" (must be a sender your provider
// has verified). With nothing configured, send() is a no-op that reports
// delivered:false and the caller falls back (in dev, the code/link shows on screen).
import fs from 'node:fs';
import nodemailer from 'nodemailer';

// The same logo as the site (X mark + "huddle"), embedded in each email (cid:) so it
// shows even when the mail app blocks remote images. 240×58 PNG shown at 120×29.
const LOGO_CID = 'huddle-logo';
const LOGO_PNG = fs.readFileSync(new URL('./email-logo.png', import.meta.url));

export function createMailer({ log, env = process.env } = {}) {
  const from = env.MAIL_FROM || 'huddlex <no-reply@huddlex.io>';
  const smtpHost = env.SMTP_HOST || '';
  const smtp = smtpHost && env.SMTP_USER && env.SMTP_PASS
    ? nodemailer.createTransport({
      host: smtpHost,
      port: Number(env.SMTP_PORT) || 587,
      secure: Number(env.SMTP_PORT) === 465, // 587 upgrades with STARTTLS
      requireTLS: Number(env.SMTP_PORT) !== 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    })
    : null;
  const apiUrl = env.MAIL_API_URL || '';
  const apiKey = env.MAIL_API_KEY || '';
  const api = !smtp && apiUrl && apiKey;
  const configured = !!(smtp || api);
  const kind = smtp ? 'smtp' : api ? 'api' : 'none';

  return {
    configured,
    kind,
    from,
    /**
     * Returns { delivered: boolean }. Never throws.
     * `attachments`: [{ filename, content (string), contentType }], e.g. a calendar invite (.ics).
     */
    async send({ to, subject, text, html, replyTo, headers, from: sender, attachments: files = [] }) {
      if (!configured) return { delivered: false };
      const fromAddr = sender || from;
      try {
        if (smtp) {
          const attachments = [
            ...(html?.includes(`cid:${LOGO_CID}`)
              ? [{ filename: 'huddle.png', content: LOGO_PNG, contentType: 'image/png', cid: LOGO_CID, contentDisposition: 'inline' }]
              : []),
            ...files.map((f) => ({ filename: f.filename, content: f.content, contentType: f.contentType })),
          ];
          await smtp.sendMail({ from: fromAddr, to, subject, text, html, ...(replyTo ? { replyTo } : {}), ...(headers ? { headers } : {}), attachments: attachments.length ? attachments : undefined });
          return { delivered: true };
        }
        // HTTP mail APIs get the logo from the site instead of an embedded image.
        const apiHtml = html?.replaceAll(`cid:${LOGO_CID}`, `${(env.APP_URL || 'https://huddlex.io').replace(/\/+$/, '')}/email-logo.png`);
        const res = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ from: fromAddr, to, subject, text, html: apiHtml, ...(replyTo ? { reply_to: replyTo } : {}), ...(headers ? { headers } : {}), ...(files.length ? { attachments: files.map((f) => ({ filename: f.filename, content: Buffer.from(f.content).toString('base64'), content_type: f.contentType })) } : {}) }),
        });
        if (!res.ok) { log?.(`mail   send failed (${res.status})`); return { delivered: false, error: `Mail API answered ${res.status}` }; }
        return { delivered: true };
      } catch (err) {
        // Log the reason, never the credentials (nodemailer errors don't include them).
        log?.('mail   send error', err?.code || '', err?.responseCode || '', err?.message || err);
        return { delivered: false, error: String(err?.response || err?.message || err?.code || 'Send failed').slice(0, 200) };
      }
    },
    /** Check the SMTP login without sending anything (for setup checks). */
    async verify() {
      if (!smtp) return { ok: api, kind };
      try { await smtp.verify(); return { ok: true, kind }; } catch (err) { return { ok: false, kind, error: `${err?.code || ''} ${err?.responseCode || ''} ${err?.message || ''}`.trim() }; }
    },
  };
}

/* ---------- templates (brand: navy #0A194E, blue #1E6BFF) ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export { esc as escapeHtml };
export function layout(inner) {
  return `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Inter,Segoe UI,Helvetica,Arial,sans-serif;color:#0f1b3d">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px">
<tr><td style="padding:20px 28px;border-bottom:1px solid #e2e8f0"><a href="https://huddlex.io" style="text-decoration:none"><img src="cid:${LOGO_CID}" width="150" height="34" alt="huddlex" style="display:block;border:0;outline:none;height:34px;width:150px"></a></td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.55">${inner}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e2e8f0;font-size:12px;color:#7d89a6">huddlex.io · You're getting this because of an action on your huddlex account.</td></tr>
</table></td></tr></table></body></html>`;
}

/** 6-digit sign-in code. */
export function signInCodeEmail({ code, minutes = 10 }) {
  const text = `Your huddlex sign-in code is ${code}

It expires in ${minutes} minutes and works once. If you didn't ask for it, you can ignore this email; nobody can sign in without the code.

huddlex.io`;
  const html = layout(`<p style="margin:0 0 12px">Your sign-in code:</p>
<p style="margin:0 0 16px;font-size:34px;font-weight:800;letter-spacing:8px;color:#0a194e">${esc(code)}</p>
<p style="margin:0 0 8px;color:#475273">It expires in ${minutes} minutes and works once.</p>
<p style="margin:0;color:#7d89a6;font-size:13px">If you didn't ask for it, you can ignore this email. Nobody can sign in without the code.</p>`);
  return { subject: `${code} is your huddlex sign-in code`, text, html };
}

export function passwordResetEmail({ name, resetUrl }) {
  const hi = name ? `Hi ${name},` : 'Hi,';
  const text = `${hi}

We received a request to reset your huddlex password. Open the link below to choose a new one. It expires in 1 hour and can be used once:

${resetUrl}

If you didn't ask for this, you can ignore this email; your password stays the same.

huddlex.io`;
  const html = layout(`<p style="margin:0 0 12px">${esc(hi)}</p><p style="margin:0 0 16px">We received a request to reset your huddlex password. Choose a new one with the button below. It expires in 1 hour and can be used once.</p><p style="margin:0 0 16px"><a href="${esc(resetUrl)}" style="display:inline-block;padding:11px 20px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">Reset password</a></p><p style="margin:0 0 8px;font-size:13px;color:#475273">Or paste this link:<br><a href="${esc(resetUrl)}" style="color:#1e6bff">${esc(resetUrl)}</a></p><p style="margin:0;color:#7d89a6;font-size:13px">If you didn't ask for this, you can ignore this email; your password stays the same.</p>`);
  return { subject: 'Reset your huddlex password', text, html };
}
