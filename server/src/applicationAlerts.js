// Tell an applicant when a talent partner (or admin) moves their application:
// an in-app notification (live over the WebSocket) and, when mail is configured and
// the status's template is switched on, an email from the no-reply sender built from
// the status templates (statusTemplates.js). Best-effort: a failed alert never fails
// the status change.
import { publicNotification } from './db/socialStore.js';

/** What the applicant reads in the app, per status ("" = no alert). */
export function statusMessage(status, job) {
  const role = `${job?.title || 'the role'}${job?.company ? ` at ${job.company}` : ''}`;
  switch (status) {
    case 'applied': return `received your application for ${role}`;
    case 'viewed': return `viewed your application for ${role}`;
    case 'shortlisted': return `shortlisted you for ${role}`;
    case 'interview': return `invited you to an interview for ${role}`;
    case 'on_hold': return `put your application for ${role} on hold`;
    case 'offer': return `made you an offer for ${role}`;
    case 'hired': return `selected you for ${role}`;
    case 'rejected': return `decided not to move forward with your application for ${role}`;
    default: return '';
  }
}

/**
 * alertApplicant(app, job, status, actor, { note, notify }):
 * `note` fills {{note}} in the email; `notify: false` skips the email (in-app still shows).
 */
export function createApplicationAlerts({ social, notify = () => 0, statusMail, log = () => {} }) {
  return async function alertApplicant(app, job, status, actor, { note = '', notify: sendEmail = true } = {}) {
    const message = statusMessage(status, job);
    if (!message || !app?.userId) return;
    if (!app.guest) {
      try {
        const n = await social?.notifications?.add({
          userId: app.userId, kind: 'application', actorId: actor?.id ?? null,
          actorName: job?.company || actor?.name || 'Talent partner', jobId: job?.id ?? null, text: message,
        });
        if (n) notify(app.userId, { type: 'notification', notification: publicNotification(n), unread: await social.notifications.unreadCount(app.userId) });
      } catch (e) { log(`alert  in-app failed for ${app.userId}: ${e?.message || e}`); }
    }
    if (sendEmail === false || !statusMail) return;
    try { await statusMail.send({ app, job, status, note, actor }); }
    catch (e) { log(`alert  email failed for ${app.userId}: ${e?.message || e}`); }
  };
}
