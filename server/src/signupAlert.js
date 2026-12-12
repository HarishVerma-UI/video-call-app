// An email to the site owner each time someone creates an account (SIGNUP_ALERT_EMAILS).
// Accounts an admin or talent partner creates are not reported (they know already).
import { escapeHtml as esc, layout } from './mailer.js';

export function createSignupAlert({ mailer, to = [], appUrl = '', log = () => {} }) {
  const base = (appUrl || 'https://huddlex.io').replace(/\/+$/, '');
  return async function signupAlert(user, meta = {}) {
    if (!to.length || !mailer?.configured || !user) return false;
    const when = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
    const rows = [
      ['Name', user.name || '—'],
      ['Email', user.email || '—'],
      ['Signed up with', meta.method || 'sign-up form'],
      ['Account type', user.role === 'recruiter' ? 'Talent partner' : user.role === 'super_admin' ? 'Admin' : 'Member'],
      ['When', `${when} IST`],
    ];
    const usersUrl = `${base}/admin/users`;
    try {
      const r = await mailer.send({
        to,
        subject: `New huddlex signup: ${user.name || user.email}`,
        text: `Someone just created a huddlex account.\n\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nSee all users: ${usersUrl}\n`,
        html: layout(`<p style="margin:0 0 14px">Someone just created a huddlex account.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px;font-size:14px">${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#7d89a6">${esc(k)}</td><td style="padding:4px 0;font-weight:600">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:0"><a href="${esc(usersUrl)}" style="display:inline-block;padding:10px 18px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">See all users</a></p>`),
      });
      return r.delivered;
    } catch (e) {
      log(`signup alert failed: ${e?.message || e}`);
      return false;
    }
  };
}
