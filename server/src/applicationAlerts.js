// Tell an applicant when a recruiter (or admin) moves their application:
// an in-app notification (live over the WebSocket) and, when mail is configured,
// an email. Best-effort: a failed alert never fails the status change.
import { publicNotification } from './db/socialStore.js';
import { layout } from './mailer.js';

/** What the applicant reads, per status ("" = no alert). */
export function statusMessage(status, job) {
  const role = `${job?.title || 'the role'}${job?.company ? ` at ${job.company}` : ''}`;
  switch (status) {
    case 'shortlisted': return `shortlisted you for ${role}`;
    case 'interview': return `invited you to an interview for ${role}`;
    case 'offer': return `made you an offer for ${role}`;
    case 'hired': return `marked you as hired for ${role}`;
    case 'rejected': return `decided not to move forward with your application for ${role}`;
    default: return '';
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function applicationStatusEmail({ name, company, message, jobsUrl }) {
  const hi = name ? `Hi ${name},` : 'Hi,';
  const who = company || 'The talent partner';
  const text = `${hi}\n\n${who} ${message}.\n\nSee your applications: ${jobsUrl}\n\nhuddlex.io`;
  const html = layout(`<p style="margin:0 0 12px">${esc(hi)}</p><p style="margin:0 0 16px"><strong>${esc(who)}</strong> ${esc(message)}.</p><p style="margin:0"><a href="${esc(jobsUrl)}" style="display:inline-block;padding:11px 20px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">See my applications</a></p>`);
  return { subject: `Update on your application: ${message.replace(/^\w/, (c) => c.toUpperCase())}`, text, html };
}

export function createApplicationAlerts({ social, users, notify = () => 0, mailer, appUrl = '', log = () => {} }) {
  return async function alertApplicant(app, job, status, actor) {
    const message = statusMessage(status, job);
    if (!message || !app?.userId) return;
    // Applied from the public site without an account: email only, to the address they gave.
    if (app.guest) {
      try {
        if (app.guest.email && mailer?.configured) {
          await mailer.send({ to: app.guest.email, ...applicationStatusEmail({ name: app.userName, company: job?.company, message, jobsUrl: `${appUrl || ''}/jobs` }) });
        }
      } catch (e) { log(`alert  email failed for guest applicant: ${e?.message || e}`); }
      return;
    }
    try {
      const n = await social?.notifications?.add({
        userId: app.userId, kind: 'application', actorId: actor?.id ?? null,
        actorName: job?.company || actor?.name || 'Talent partner', jobId: job?.id ?? null, text: message,
      });
      if (n) notify(app.userId, { type: 'notification', notification: publicNotification(n), unread: await social.notifications.unreadCount(app.userId) });
    } catch (e) { log(`alert  in-app failed for ${app.userId}: ${e?.message || e}`); }
    try {
      const user = await users?.findById?.(app.userId);
      if (user?.email && mailer?.configured) {
        await mailer.send({ to: user.email, ...applicationStatusEmail({ name: user.name, company: job?.company, message, jobsUrl: `${appUrl || ''}/jobs` }) });
      }
    } catch (e) { log(`alert  email failed for ${app.userId}: ${e?.message || e}`); }
  };
}
