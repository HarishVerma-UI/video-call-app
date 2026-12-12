// Mentors: a directory of mentors, 1:1 session booking, the Mentor Studio, emails,
// reminders, ratings and the admin view of every session.
//
//   GET    /api/mentors?category=&q=                 mentors taking bookings, with open slots   [signed in]
//   POST   /api/mentors/book-session                 { mentorId, category, startAt, goal, ats, tz }
//                                                   → pending session + unique meet link; emails both  [signed in]
//   GET    /api/mentors/sessions                     your sessions (as mentee and as mentor)    [signed in]
//   POST   /api/mentors/sessions/:id/accept|decline  mentor answers a request                   [the mentor]
//   POST   /api/mentors/sessions/:id/cancel          either side, before it starts              [participant]
//   POST   /api/mentors/sessions/:id/complete        either side, after it starts               [participant]
//   POST   /api/mentors/sessions/:id/rate            { stars 1-5, comment } once each side      [participant]
//   GET    /api/mentor/studio                        settings, sessions, stats                  [mentor]
//   PUT    /api/mentor/studio/settings               { tracks, accepting, slots, tz }           [mentor]
//   GET    /api/mentor/sessions/:id/mentee           the mentee's profile and CV link           [the mentor]
//   GET    /api/admin/mentor-sessions                every session, filters, summary            [super admin]
//   GET    /api/mentors/recommended?skills=&limit=2  CV prep mentors for a job application     [signed in]
//   GET|PUT /api/admin/mentors/cv-prep               { mode: 'rotate'|'pick', mentorId }         [super admin]
//
// A background tick (every minute) emails both sides a reminder before a confirmed
// session, closes sessions once they are over (and emails both a "rate your session"
// link), and expires requests the mentor never answered.
import { randomBytes } from 'node:crypto';
import { HttpError, readJson, sendJson } from './http.js';
import { isSuperAdmin } from './auth/roles.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { recordAudit, actorOf } from './audit.js';
import { publicNotification } from './db/socialStore.js';
import { escapeHtml as esc, layout } from './mailer.js';
import { createGoogleCalendar } from './googleCalendar.js';
import { readSiteFeatures } from './siteSettings.js';
import { MAX_TRANSCRIPT_LINES, MIN_REPORT_LINES, basicReport, reportPdf, transcriptText, writeReport } from './sessionReports.js';

export const MENTOR_CATEGORIES = { cv: 'CV Builder', ai: 'AI Coach', frontend: 'Frontend', backend: 'Backend' };
const CATEGORY_IDS = Object.keys(MENTOR_CATEGORIES);
export const SESSION_MINUTES = 30;
const MAX_SLOTS = 60;
const MAX_DAYS_AHEAD = 60;
const settingsKey = (userId) => `mentor.${userId}`;
/** The session price, set by an admin per mentor: { amount (0 = free), currency }. */
const priceKey = (userId) => `mentorprice.${userId}`;
const verifiedKey = (userId) => `mentorverified.${userId}`;
/** Who is suggested for CV prep when an applicant's ATS match is low. */
const CV_PREP_KEY = 'cvprep.config';
const CV_PREP_TURN_KEY = 'cvprep.turn';
const CV_PREP_MODES = ['rotate', 'pick'];
export const PRICE_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AUD'];
const CUR_SYMBOL = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$' };
export function priceLabel(p) {
  if (!p) return '';
  if (!p.amount) return 'Free';
  return `${CUR_SYMBOL[p.currency] ?? `${p.currency} `}${Number(p.amount).toLocaleString('en-IN')} / session`;
}

/* ---------------- time + calendar helpers ---------------- */
function validTz(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return 'UTC'; }
}
export function formatWhen(iso, tz = 'UTC') {
  const d = new Date(iso);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: validTz(tz), weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short',
  }).format(d);
}
const icsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ` ${rest.slice(74)}`; }
  out.push(rest);
  return out.join('\r\n');
}
/** A calendar invite (.ics) for one session, with a 15-minute alarm. */
export function sessionIcs(s, { cancelled = false } = {}) {
  const start = new Date(s.startAt);
  const end = new Date(start.getTime() + (s.durationMin ?? SESSION_MINUTES) * 60_000);
  const title = `huddlex 1:1 · ${MENTOR_CATEGORIES[s.category] ?? 'Mentoring'} · ${s.mentorName} & ${s.menteeName}`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//huddlex//Mentor sessions//EN', 'CALSCALE:GREGORIAN', `METHOD:${cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:${s.id}@huddlex.io`,
    `DTSTAMP:${icsDate(Date.now())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(`Join the video call: ${s.joinUrl}${s.goal ? `\nFocus: ${s.goal}` : ''}`)}`,
    `LOCATION:${icsText(s.joinUrl)}`,
    `URL:${s.joinUrl}`,
    `STATUS:${cancelled ? 'CANCELLED' : s.status === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`,
    'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:huddlex 1:1 starts in 15 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return { filename: 'huddlex-session.ics', content: `${lines.map(fold).join('\r\n')}\r\n`, contentType: `text/calendar; charset=utf-8; method=${cancelled ? 'CANCEL' : 'PUBLISH'}` };
}

/** One-click "add to calendar" links. They work in every mail app, unlike an attached
 *  .ics file, which Gmail often won't offer to add and phones often won't open. */
export function calendarLinks(s) {
  const start = new Date(s.startAt);
  const end = new Date(start.getTime() + (s.durationMin ?? SESSION_MINUTES) * 60_000);
  const title = `huddlex 1:1 · ${MENTOR_CATEGORIES[s.category] ?? 'Mentoring'} · ${s.mentorName} & ${s.menteeName}`;
  const details = `Join the video call: ${s.joinUrl}${s.goal ? `\nFocus: ${s.goal}` : ''}`;
  const g = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${icsDate(start)}/${icsDate(end)}`, details, location: s.joinUrl });
  const o = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: title, startdt: start.toISOString(), enddt: end.toISOString(), body: details, location: s.joinUrl });
  return {
    google: `https://calendar.google.com/calendar/render?${g}`,
    outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${o}`,
  };
}
const calendarBlock = (s) => {
  const c = calendarLinks(s);
  return `<p style="margin:0 0 16px">${ghost(c.google, '+ Google Calendar')} &nbsp; ${ghost(c.outlook, '+ Outlook')}</p>`;
};

/* ---------------- email templates ---------------- */
const button = (href, label) => `<a href="${esc(href)}" style="display:inline-block;padding:11px 20px;background:#1e6bff;color:#fff;border-radius:10px;text-decoration:none;font-weight:700">${esc(label)}</a>`;
const ghost = (href, label) => `<a href="${esc(href)}" style="display:inline-block;padding:10px 18px;border:1px solid #cbd5e1;color:#0a194e;border-radius:10px;text-decoration:none;font-weight:700">${esc(label)}</a>`;
function facts(rows) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 16px;border:1px solid #e2e8f0;border-radius:12px">${rows
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<tr><td style="padding:8px 12px;color:#7d89a6;font-size:13px;width:38%;vertical-align:top">${esc(k)}</td><td style="padding:8px 12px;font-size:14px;font-weight:600">${esc(v)}</td></tr>`)
    .join('')}</table>`;
}
const joinBlock = (url) => `<p style="margin:0 0 6px">${button(url, 'Join Meet →')}</p><p style="margin:0 0 16px;font-size:12px;color:#7d89a6">Or open: <a href="${esc(url)}" style="color:#1e6bff">${esc(url)}</a></p>`;
/** The join part of an email: the link, or (Google Meet, not yet accepted) when it will come. */
const pendingMeet = (s) => s.meetProvider === 'google' && !s.meetUrl;
const meetPart = (s) => (pendingMeet(s)
  ? `<p style="margin:0 0 16px;font-size:13px;color:#475273">This mentor uses <strong>Google Meet</strong>. The Meet link and the Google Calendar invite come as soon as the request is accepted.</p>`
  : joinBlock(s.joinUrl));
const meetText = (s) => (pendingMeet(s) ? 'Google Meet link: sent when the request is accepted.' : `Join link (works at the session time): ${s.joinUrl}`);
const inviteNote = (s) => (s.meetProvider === 'google'
  ? (s.meetUrl ? 'It is in your Google Calendar; Google sent the invite.' : '')
  : 'The calendar invite is attached.');
const plainFacts = (rows) => rows.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}: ${v}`).join('\n');
const atsText = (s) => (typeof s.ats === 'number' ? `${s.ats}/100` : 'not scored yet');

/** Each template returns { subject, text, html } (and the caller adds the .ics). */
export const mentorEmails = {
  requestToMentee(s, { sessionsUrl }) {
    const cat = MENTOR_CATEGORIES[s.category];
    const when = formatWhen(s.startAt, s.menteeTz);
    const rows = [['Mentor', s.mentorName], ['Track', cat], ['When', `${when} · ${s.durationMin} min`], ['Your focus', s.goal], ['Status', 'Waiting for the mentor to accept']];
    return {
      subject: `Request sent: ${cat} 1:1 with ${s.mentorName}, ${when}`,
      text: `Hi ${s.menteeName},\n\nYour 1:1 request is with ${s.mentorName}. We'll email you when they accept.\n\n${plainFacts(rows)}\n\n${meetText(s)}\nYour sessions: ${sessionsUrl}\n\n${inviteNote(s)}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(s.menteeName)},</p><p style="margin:0 0 16px">Your 1:1 request is with <strong>${esc(s.mentorName)}</strong>. We'll email you as soon as they accept.</p>${facts(rows)}${meetPart(s)}<p style="margin:0 0 8px">${ghost(sessionsUrl, 'My sessions')}</p>${inviteNote(s) ? `<p style="margin:0;font-size:13px;color:#7d89a6">${inviteNote(s)}</p>` : ''}`),
    };
  },
  requestToMentor(s, { acceptUrl, studioUrl }) {
    const cat = MENTOR_CATEGORIES[s.category];
    const when = formatWhen(s.startAt, s.mentorTz);
    const rows = [['Mentee', s.menteeName], ['Headline', s.menteeHeadline], ['Track', cat], ['When', `${when} · ${s.durationMin} min`], ['Focus', s.goal || 'Not given'], ['Smart CV ATS score', atsText(s)], ['Top skills', (s.menteeSkills ?? []).slice(0, 8).join(', ')]];
    return {
      subject: `New 1:1 request: ${s.menteeName} · ${cat} · ${when}`,
      text: `Hi ${s.mentorName},\n\n${s.menteeName} asked for a 1:1 session.\n\n${plainFacts(rows)}\n\nAccept: ${acceptUrl}\nMentor Studio: ${studioUrl}\n${pendingMeet(s) ? 'When you accept, the session goes into your Google Calendar with a Google Meet link, and Google invites the mentee.' : `Join link: ${s.joinUrl}`}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(s.mentorName)},</p><p style="margin:0 0 16px"><strong>${esc(s.menteeName)}</strong> asked for a 1:1 session. Their Smart CV summary is below.</p>${facts(rows)}<p style="margin:0 0 16px">${button(acceptUrl, 'Accept request')} &nbsp; ${ghost(studioUrl, 'View in Mentor Studio')}</p>${pendingMeet(s) ? '<p style="margin:0;font-size:13px;color:#475273">When you accept, the session goes into your Google Calendar with a Google Meet link, and Google invites the mentee.</p>' : `<p style="margin:0 0 6px;font-size:13px;color:#475273">Join link for the session:</p><p style="margin:0;font-size:13px"><a href="${esc(s.joinUrl)}" style="color:#1e6bff">${esc(s.joinUrl)}</a></p>`}`),
    };
  },
  confirmed(s, who) {
    const other = who === 'mentee' ? s.mentorName : s.menteeName;
    const name = who === 'mentee' ? s.menteeName : s.mentorName;
    const when = formatWhen(s.startAt, who === 'mentee' ? s.menteeTz : s.mentorTz);
    const rows = [[who === 'mentee' ? 'Mentor' : 'Mentee', other], ['Track', MENTOR_CATEGORIES[s.category]], ['When', `${when} · ${s.durationMin} min`], ['Focus', s.goal]];
    return {
      subject: `Confirmed: 1:1 with ${other}, ${when}`,
      // Google Meet sessions are already in Google Calendar; others get one-click add links.
      text: `Hi ${name},\n\nYour 1:1 session is confirmed.\n\n${plainFacts(rows)}\n\n${s.meetUrl ? 'Google Meet' : 'Join'}: ${s.joinUrl}\n${s.meetUrl ? '' : `\nAdd to Google Calendar: ${calendarLinks(s).google}\nAdd to Outlook: ${calendarLinks(s).outlook}\n`}\n${inviteNote(s)} We'll remind you before it starts.\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">Your 1:1 session is <strong>confirmed</strong>.</p>${facts([...rows, ['Video', s.meetUrl ? 'Google Meet' : 'huddlex video room']])}${joinBlock(s.joinUrl)}${s.meetUrl ? '' : calendarBlock(s)}<p style="margin:0;font-size:13px;color:#7d89a6">${inviteNote(s)} We'll remind you before it starts.</p>`),
    };
  },
  reminder(s, who, minutes) {
    const other = who === 'mentee' ? s.mentorName : s.menteeName;
    const name = who === 'mentee' ? s.menteeName : s.mentorName;
    const when = formatWhen(s.startAt, who === 'mentee' ? s.menteeTz : s.mentorTz);
    const soon = minutes <= 1 ? 'now' : `in ${minutes} minutes`;
    return {
      subject: `Starts ${soon}: 1:1 with ${other}`,
      text: `Hi ${name},\n\nYour ${MENTOR_CATEGORIES[s.category]} 1:1 with ${other} starts ${soon} (${when}).\n\nJoin: ${s.joinUrl}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">Your <strong>${esc(MENTOR_CATEGORIES[s.category])}</strong> 1:1 with <strong>${esc(other)}</strong> starts ${esc(soon)} (${esc(when)}).</p>${joinBlock(s.joinUrl)}<p style="margin:0;font-size:13px;color:#7d89a6">Tip: open the link a minute early to check your camera and mic.</p>`),
    };
  },
  /** The AI session report: the highlights in the email, the full report as a PDF attachment. */
  report(s, who, r, sessionsUrl) {
    const other = who === 'mentee' ? s.mentorName : s.menteeName;
    const name = who === 'mentee' ? s.menteeName : s.mentorName;
    const owner = { mentee: s.menteeName, mentor: s.mentorName, both: 'Both' };
    const actions = r.actionItems.slice(0, 6);
    const guidance = r.guidance.slice(0, 5);
    const li = (t) => `<li style="margin:0 0 6px">${esc(t)}</li>`;
    return {
      subject: `Your session report: ${MENTOR_CATEGORIES[s.category]} 1:1 with ${other}`,
      text: [
        `Hi ${name},`, '',
        `Here is the report of your ${MENTOR_CATEGORIES[s.category]} 1:1 with ${other}. The full report and transcript are in the attached PDF.`, '',
        r.overview, '',
        guidance.length ? `Guidance:\n${guidance.map((g) => `- ${g.advice}`).join('\n')}\n` : '',
        actions.length ? `Action items:\n${actions.map((a) => `- ${a.task} (${owner[a.owner] ?? a.owner})`).join('\n')}\n` : '',
        `See it on huddlex: ${sessionsUrl}`, '',
        'The report is written by AI from the call transcript. Speech recognition can mishear words, so check anything important.', '',
        'huddlex.io',
      ].filter((x) => x !== '').join('\n'),
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p>
<p style="margin:0 0 16px">Here is the report of your <strong>${esc(MENTOR_CATEGORIES[s.category])}</strong> 1:1 with <strong>${esc(other)}</strong>. The full report and transcript are in the attached PDF.</p>
<p style="margin:0 0 16px;line-height:1.6">${esc(r.overview)}</p>
${guidance.length ? `<p style="margin:0 0 6px;font-weight:700;color:#0a194e">Guidance from the mentor</p><ul style="margin:0 0 16px;padding-left:20px">${guidance.map((g) => li(g.advice)).join('')}</ul>` : ''}
${actions.length ? `<p style="margin:0 0 6px;font-weight:700;color:#0a194e">Action items</p><ul style="margin:0 0 16px;padding-left:20px">${actions.map((a) => li(`${a.task} (${owner[a.owner] ?? a.owner})`)).join('')}</ul>` : ''}
<p style="margin:0 0 16px">${button(sessionsUrl, 'Open the report')}</p>
<p style="margin:0;font-size:12px;color:#7d89a6">Written by AI from the call transcript. Speech recognition can mishear words, so check anything important.</p>`),
    };
  },
  completed(s, who, rateUrl) {
    const other = who === 'mentee' ? s.mentorName : s.menteeName;
    const name = who === 'mentee' ? s.menteeName : s.mentorName;
    return {
      subject: `How was your 1:1 with ${other}? Rate the session`,
      text: `Hi ${name},\n\nYour ${MENTOR_CATEGORIES[s.category]} 1:1 with ${other} is done. Thank you!\n\nPlease rate ${other} (1 to 5 stars). It takes ten seconds and helps everyone choose well:\n${rateUrl}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">Your <strong>${esc(MENTOR_CATEGORIES[s.category])}</strong> 1:1 with <strong>${esc(other)}</strong> is done. Thank you!</p><p style="margin:0 0 16px">Please rate ${esc(other)} from 1 to 5 stars. It takes ten seconds and helps everyone choose well.</p><p style="margin:0 0 8px">${button(rateUrl, `Rate ${other} ★`)}</p>`),
    };
  },
  closed(s, who, kind, { byMe = false } = {}) {
    // kind: declined | cancelled | expired. byMe: the email to the person who did it (a receipt).
    const other = who === 'mentee' ? s.mentorName : s.menteeName;
    const name = who === 'mentee' ? s.menteeName : s.mentorName;
    const when = formatWhen(s.startAt, who === 'mentee' ? s.menteeTz : s.mentorTz);
    const line = byMe
      ? (kind === 'declined' ? `You declined ${other}'s 1:1 request for ${when}. They have been told and can book another time.`
        : `You cancelled the 1:1 with ${other} on ${when}. They have been told${s.googleEventId ? ' and the Google Calendar event was cancelled' : ''}.`)
      : kind === 'declined' ? `${other} can't take your 1:1 request for ${when}.`
      : kind === 'expired' ? (who === 'mentor'
        ? `You didn't answer ${other}'s 1:1 request for ${when} before it started, so it was closed. Answer requests in Mentor Studio to keep your rating up.`
        : `${other} didn't answer your 1:1 request for ${when} in time, so it was closed.`)
      : `${other} cancelled the 1:1 session on ${when}.`;
    return {
      subject: byMe ? (kind === 'declined' ? `You declined: 1:1 request from ${other}, ${when}` : `You cancelled: 1:1 with ${other}, ${when}`)
        : kind === 'cancelled' ? `Cancelled: 1:1 with ${other}, ${when}`
        : kind === 'expired' && who === 'mentor' ? `Closed: unanswered 1:1 request from ${other}, ${when}`
        : `Your 1:1 request with ${other} was not confirmed`,
      text: `Hi ${name},\n\n${line}${who === 'mentee' ? ' You can book another mentor or another time on huddlex.' : ''}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">${esc(line)}</p>${who === 'mentee' ? '<p style="margin:0;color:#475273">You can book another mentor or another time on huddlex.</p>' : ''}`),
    };
  },
  priceSet(name, price, studioUrl) {
    const label = priceLabel(price);
    return {
      subject: `Your huddlex mentor price is now ${label}`,
      text: `Hi ${name},\n\nThe huddlex team set your 1:1 session price to ${label}. It shows on your mentor profile and when people book you.\n\nMentor Studio: ${studioUrl}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">The huddlex team set your 1:1 session price to <strong>${esc(label)}</strong>. It shows on your mentor profile and when people book you.</p><p style="margin:0">${ghost(studioUrl, 'Open Mentor Studio')}</p>`),
    };
  },
  verified(name, on, profileUrl) {
    return on ? {
      subject: 'You’re a verified huddlex mentor ✔',
      text: `Hi ${name},\n\nThe huddlex team verified your mentor profile. A blue tick now shows next to your name in the mentor directory and on your profile, so people know they can trust you.\n\nYour profile: ${profileUrl}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">The huddlex team <strong>verified</strong> your mentor profile. A blue tick now shows next to your name in the mentor directory and on your profile, so people know they can trust you.</p><p style="margin:0">${ghost(profileUrl, 'See your profile')}</p>`),
    } : {
      subject: 'Your huddlex mentor verification was removed',
      text: `Hi ${name},\n\nThe huddlex team removed the verified tick from your mentor profile. You can still mentor and take bookings. Questions? Contact the huddlex team from the app.\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 16px">The huddlex team removed the verified tick from your mentor profile. You can still mentor and take bookings.</p><p style="margin:0;font-size:13px;color:#7d89a6">Questions? Contact the huddlex team from the app.</p>`),
    };
  },
  slotsSet(name, { opened, closed, accepting, tz }, studioUrl) {
    const list = (xs) => xs.slice(0, 12).map((x) => formatWhen(x, tz));
    const more = (xs) => (xs.length > 12 ? ` and ${xs.length - 12} more` : '');
    const lines = [
      opened.length ? `Opened for booking: ${list(opened).join('; ')}${more(opened)}` : '',
      closed.length ? `Closed: ${list(closed).join('; ')}${more(closed)}` : '',
      accepting === true ? 'Bookings are now on.' : accepting === false ? 'Bookings are now paused.' : '',
    ].filter(Boolean);
    const ul = (title, xs) => (xs.length ? `<p style="margin:0 0 6px"><strong>${esc(title)}</strong></p><ul style="margin:0 0 14px;padding-left:18px">${list(xs).map((x) => `<li>${esc(x)}</li>`).join('')}${xs.length > 12 ? `<li>${xs.length - 12} more</li>` : ''}</ul>` : '');
    return {
      subject: opened.length ? `The huddlex team opened ${opened.length} slot${opened.length === 1 ? '' : 's'} for you` : 'The huddlex team updated your mentor availability',
      text: `Hi ${name},\n\nThe huddlex team updated your 1:1 availability:\n${lines.map((l) => `- ${l}`).join('\n')}\n\nCheck or change it in Mentor Studio: ${studioUrl}\n\nhuddlex.io`,
      html: layout(`<p style="margin:0 0 12px">Hi ${esc(name)},</p><p style="margin:0 0 14px">The huddlex team updated your 1:1 availability.</p>${ul('Opened for booking', opened)}${ul('Closed', closed)}${accepting === true ? '<p style="margin:0 0 14px">Bookings are now <strong>on</strong>.</p>' : accepting === false ? '<p style="margin:0 0 14px">Bookings are now <strong>paused</strong>.</p>' : ''}<p style="margin:0">${ghost(studioUrl, 'Open Mentor Studio')}</p>`),
    };
  },
};

/* ---------------- shaping ---------------- */
function publicSession(s, viewerId) {
  if (!s) return null;
  const as = s.mentorId === viewerId ? 'mentor' : s.menteeId === viewerId ? 'mentee' : 'admin';
  const out = {
    id: s.id,
    as,
    status: s.status,
    category: s.category,
    categoryLabel: MENTOR_CATEGORIES[s.category] ?? s.category,
    startAt: new Date(s.startAt).toISOString(),
    durationMin: s.durationMin ?? SESSION_MINUTES,
    goal: s.goal ?? '',
    roomId: s.roomId,
    joinUrl: s.joinUrl,
    /** 'google' = Google Meet (meetUrl once accepted); else the huddlex room. */
    meetProvider: s.meetProvider === 'google' ? 'google' : 'huddlex',
    meetUrl: s.meetUrl ?? null,
    mentorId: s.mentorId,
    mentorName: s.mentorName,
    mentorHeadline: s.mentorHeadline ?? '',
    menteeId: s.menteeId,
    menteeName: s.menteeName,
    menteeHeadline: s.menteeHeadline ?? '',
    menteeSkills: s.menteeSkills ?? [],
    ats: typeof s.ats === 'number' ? s.ats : null,
    createdAt: s.createdAt ? new Date(s.createdAt).toISOString() : null,
    completedAt: s.completedAt ? new Date(s.completedAt).toISOString() : null,
    cancelledBy: s.cancelledBy ?? null,
    /** Lines in the call transcript (huddlex video room only). */
    transcriptLines: Array.isArray(s.transcript) ? s.transcript.length : 0,
    /** The AI session report: pending → ready (or failed / skipped). */
    report: s.report?.status ? { status: s.report.status, generatedAt: s.report.generatedAt ?? null, reason: s.report.reason ?? '' } : null,
    // ratings.mentor = the mentee's rating of the mentor; ratings.mentee = the mentor's rating of the mentee
    ratings: {
      mentor: s.ratings?.mentor ? { stars: s.ratings.mentor.stars, comment: s.ratings.mentor.comment ?? '' } : null,
      mentee: s.ratings?.mentee ? { stars: s.ratings.mentee.stars, comment: s.ratings.mentee.comment ?? '' } : null,
    },
  };
  return out;
}

function cleanSettings(v = {}) {
  return {
    tracks: Array.isArray(v.tracks) ? v.tracks.filter((t) => CATEGORY_IDS.includes(t)) : [],
    accepting: v.accepting !== false,
    slots: Array.isArray(v.slots) ? v.slots.filter((x) => typeof x === 'string') : [],
    tz: validTz(v.tz),
  };
}
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

export function createMentors({ users, social = {}, media, requireUser, notify = () => 0, mailer, appUrl = '', trustProxy = false, log = () => {}, reminderLeadMin = 60, completeGraceMin = 15, tickMs = 60_000, google = {}, secret = '', googleFetch, ai = {}, generate, retryable = () => false, roomSize = () => 0, autoCompleteMs = 5 * 60_000, transcriptFlushMs = 15_000 }) {
  const { profiles, settings, mentorSessions: sessions, notifications } = social;
  const bookLimiter = createRateLimiter({ limit: 10, windowMs: 60 * 60_000 });

  const baseFrom = (req) => {
    if (appUrl) return appUrl.replace(/\/+$/, '');
    const proto = (trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()) || 'http';
    return req.headers.host ? `${proto}://${req.headers.host}` : '';
  };
  const linksFor = (s) => {
    const base = s.baseUrl || appUrl || '';
    return {
      sessionsUrl: `${base}/mentors`,
      studioUrl: `${base}/mentor/studio`,
      acceptUrl: `${base}/mentor/studio?accept=${encodeURIComponent(s.id)}`,
      rateUrl: `${base}/mentors?rate=${encodeURIComponent(s.id)}`,
    };
  };

  async function getSettings(userId) {
    const d = await settings?.get(settingsKey(userId));
    return cleanSettings(d?.value ?? {});
  }
  async function requireMentor(req) {
    const user = await requireUser(req);
    const p = await profiles.get(user.id);
    if (!p?.mentor) throw new HttpError(403, 'Mentor Studio is for mentors. Turn on “I’m available as a mentor” in your profile.', { code: 'not-mentor' });
    return { user, profile: p };
  }
  const calendar = createGoogleCalendar({
    clientId: google.clientId, clientSecret: google.clientSecret, secret, settings, requireMentor, appUrl, trustProxy, log,
    ...(googleFetch ? { fetchImpl: googleFetch } : {}),
  });
  async function getPrice(userId) {
    const d = await settings?.get(priceKey(userId));
    const v = d?.value;
    return v && Number.isFinite(Number(v.amount)) ? { amount: Number(v.amount), currency: PRICE_CURRENCIES.includes(v.currency) ? v.currency : 'INR' } : null;
  }
  const withLabel = (p) => (p ? { ...p, label: priceLabel(p) } : null);
  async function isVerified(userId) {
    return !!(await settings?.get(verifiedKey(userId)))?.value?.verified;
  }
  /** Check a slot list from a request: valid, future, within the window, at most MAX_SLOTS. */
  function cleanSlots(raw) {
    if (!Array.isArray(raw)) throw new HttpError(400, 'Slots must be a list of times.');
    const nowMs = Date.now();
    const max = nowMs + MAX_DAYS_AHEAD * 86400_000;
    const seen = new Set();
    for (const x of raw) {
      const d = new Date(String(x));
      if (Number.isNaN(d.getTime())) throw new HttpError(400, 'One of the slot times isn’t a valid date.');
      if (d.getTime() < nowMs - 60_000 || d.getTime() > max) continue; // drop past / too far ahead
      seen.add(d.toISOString());
    }
    if (seen.size > MAX_SLOTS) throw new HttpError(400, `Keep at most ${MAX_SLOTS} open slots.`);
    return [...seen].sort();
  }
  /** Taken = a pending or confirmed session at that time. */
  async function openSlots(mentorId, st, nowMs = Date.now()) {
    const { items } = await sessions.find({ mentorId, status: ['pending', 'confirmed'], startAfter: new Date(nowMs - 60_000) });
    return freeSlots(st, new Set(items.map((s) => new Date(s.startAt).toISOString())), nowMs);
  }
  function freeSlots(st, taken = new Set(), nowMs = Date.now()) {
    return st.slots
      .map((x) => new Date(x))
      .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() > nowMs + 5 * 60_000)
      .map((d) => d.toISOString())
      .filter((iso) => !taken.has(iso))
      .sort();
  }

  async function sendMail(userId, mail, attachments) {
    if (!mailer?.configured) return false;
    try {
      const u = await users.findById(userId);
      if (!u?.email || !/@/.test(u.email)) return false;
      const r = await mailer.send({ to: u.email, ...mail, attachments });
      return r.delivered;
    } catch (e) { log(`mentor email failed for ${userId}: ${e?.message || e}`); return false; }
  }
  async function inApp(userId, { actorId = null, actorName = '', text, roomId = null }) {
    try {
      const n = await notifications?.add({ userId, kind: 'mentor', actorId, actorName, roomId, text });
      if (n) notify(userId, { type: 'notification', notification: publicNotification(n), unread: await notifications.unreadCount(userId) });
    } catch (e) { log(`mentor in-app alert failed for ${userId}: ${e?.message || e}`); }
  }
  const push = (userId, session) => notify(userId, { type: 'mentor-session', session: publicSession(session, userId) });

  /* ---------- directory ---------- */
  // GET /api/mentors?category=&q=&page=&limit=  → one page of mentor cards.
  // Filtering and sorting use cheap data for every mentor (settings, one query for
  // taken slots, one for ratings); photos and card details are built for the page only.
  async function listMentors(req, res, url) {
    const me = await requireUser(req);
    const category = url.searchParams.get('category') || '';
    const q = (url.searchParams.get('q') || '').slice(0, 80);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(48, Math.max(1, Number(url.searchParams.get('limit')) || 12));
    const nowMs = Date.now();
    const [{ items }, done, upcoming] = await Promise.all([
      profiles.search({ role: 'mentor', limit: 1000 }),
      sessions.find({ status: 'completed', limit: 5000 }).then((r) => r.items),
      sessions.find({ status: ['pending', 'confirmed'], startAfter: new Date(nowMs - 60_000), limit: 5000 }).then((r) => r.items),
    ]);
    const takenBy = new Map();
    for (const s of upcoming) {
      if (!takenBy.has(s.mentorId)) takenBy.set(s.mentorId, new Set());
      takenBy.get(s.mentorId).add(new Date(s.startAt).toISOString());
    }
    const starsBy = new Map();
    const doneBy = new Map();
    for (const s of done) {
      doneBy.set(s.mentorId, (doneBy.get(s.mentorId) ?? 0) + 1);
      const st = s.ratings?.mentor?.stars;
      if (st) starsBy.set(s.mentorId, [...(starsBy.get(s.mentorId) ?? []), st]);
    }
    const needle = q.trim().toLowerCase();
    const rows = [];
    for (const p of items) {
      const st = await getSettings(p.userId);
      if (!st.accepting) continue;
      const tracks = st.tracks;
      if (category && !tracks.includes(category)) continue;
      if (needle && ![p.name, p.headline, ...(p.skills ?? []), ...tracks.map((t) => MENTOR_CATEGORIES[t])].join(' ').toLowerCase().includes(needle)) continue;
      const stars = starsBy.get(p.userId) ?? [];
      rows.push({ p, tracks, rating: { avg: avg(stars), count: stars.length }, slots: freeSlots(st, takenBy.get(p.userId), nowMs) });
    }
    // Bookable first, then best rated.
    rows.sort((a, b) => (b.slots.length > 0) - (a.slots.length > 0) || (b.rating.avg ?? 0) - (a.rating.avg ?? 0) || (a.p.name ?? '').localeCompare(b.p.name ?? ''));
    const pageRows = rows.slice((page - 1) * limit, page * limit);
    const mentors = await Promise.all(pageRows.map(async ({ p, tracks, rating, slots }) => ({
      userId: p.userId,
      name: p.name ?? '',
      headline: p.headline ?? '',
      location: p.location ?? '',
      skills: (p.skills ?? []).slice(0, 6),
      hasPhoto: !!p.photoKey,
      photoUrl: p.photoKey && media?.viewUrl ? await media.viewUrl(p.photoKey).catch(() => null) : null,
      tracks,
      rating,
      sessionsDone: doneBy.get(p.userId) ?? 0,
      nextSlots: slots.slice(0, 8),
      isMe: p.userId === me.id,
      price: withLabel(await getPrice(p.userId)),
      verified: await isVerified(p.userId),
    })));
    sendJson(res, 200, { mentors, categories: MENTOR_CATEGORIES, page, limit, total: rows.length });
  }

  /* ---------- booking ---------- */
  async function book(req, res) {
    const user = await requireUser(req);
    const limited = bookLimiter.hit(user.id);
    if (!limited.ok) throw new HttpError(429, 'Too many booking requests. Try again later.', { retryAfterSec: limited.retryAfterSec });
    const body = await readJson(req);
    const mentorId = String(body.mentorId ?? '');
    if (!mentorId) throw new HttpError(400, 'Choose a mentor.');
    if (mentorId === user.id) throw new HttpError(400, 'You can’t book a session with yourself.');
    const mentor = await profiles.get(mentorId);
    if (!mentor?.mentor) throw new HttpError(404, 'This mentor isn’t available.');
    const st = await getSettings(mentorId);
    if (!st.accepting) throw new HttpError(409, 'This mentor has paused new bookings.', { code: 'paused' });
    const category = String(body.category ?? '');
    if (!CATEGORY_IDS.includes(category) || (st.tracks.length && !st.tracks.includes(category))) throw new HttpError(400, 'Choose one of this mentor’s tracks.', { fields: { category: 'Choose a track.' } });
    const start = new Date(String(body.startAt ?? ''));
    if (Number.isNaN(start.getTime())) throw new HttpError(400, 'Choose a time slot.', { fields: { startAt: 'Choose a time slot.' } });
    const startIso = start.toISOString();
    if (!(await openSlots(mentorId, st)).includes(startIso)) throw new HttpError(409, 'That time was just taken or is no longer open. Pick another slot.', { code: 'slot-taken' });
    const clash = await sessions.find({ userId: user.id, status: ['pending', 'confirmed'], startAfter: new Date(start.getTime() - SESSION_MINUTES * 60_000), startBefore: new Date(start.getTime() + SESSION_MINUTES * 60_000) });
    if (clash.total) throw new HttpError(409, 'You already have a session at that time.', { code: 'mentee-clash' });
    const goal = typeof body.goal === 'string' ? body.goal.trim().slice(0, 300) : '';
    const ats = Number.isFinite(Number(body.ats)) && body.ats !== null && body.ats !== '' ? Math.max(0, Math.min(100, Math.round(Number(body.ats)))) : null;
    const mentee = (await profiles.get(user.id)) ?? {};
    const mentorUser = await users.findById(mentorId);
    const roomId = `session-${randomBytes(9).toString('hex')}`;
    const baseUrl = baseFrom(req);
    const viaGoogle = await calendar.isConnected(mentorId).catch(() => false);
    const price = await getPrice(mentorId);
    const s = await sessions.create({
      mentorId, menteeId: user.id,
      mentorName: mentorUser?.name || mentor.name || 'Mentor',
      mentorHeadline: mentor.headline ?? '',
      menteeName: user.name || mentee.name || 'Member',
      menteeHeadline: mentee.headline ?? '',
      menteeSkills: (mentee.skills ?? []).slice(0, 12),
      ats, category, goal,
      startAt: startIso, durationMin: SESSION_MINUTES,
      menteeTz: validTz(body.tz), mentorTz: st.tz,
      roomId, joinUrl: `${baseUrl}/r/${roomId}`, baseUrl,
      meetProvider: viaGoogle ? 'google' : 'huddlex',
      price,
      status: 'pending',
    });
    const links = linksFor(s);
    // Google Meet sessions get their invite from Google once accepted (no .ics with a link that would change).
    const files = viaGoogle ? [] : [sessionIcs(s)];
    // Both emails go out together; neither failing blocks the booking.
    const [menteeMailed, mentorMailed] = await Promise.all([
      sendMail(s.menteeId, mentorEmails.requestToMentee(s, links), files),
      sendMail(s.mentorId, mentorEmails.requestToMentor(s, links), files),
    ]);
    await inApp(s.mentorId, { actorId: user.id, actorName: s.menteeName, text: `requested a ${MENTOR_CATEGORIES[category]} 1:1 on ${formatWhen(startIso, s.mentorTz)}` });
    push(s.mentorId, s);
    recordAudit({ ...actorOf(user), action: 'booked a 1:1 mentor session', category: 'mentors', target: `${s.mentorName} · ${MENTOR_CATEGORIES[category]}`, meta: s.id });
    log(`mentor session ${s.id} requested (${user.id} → ${mentorId}); emails: mentee=${menteeMailed} mentor=${mentorMailed}`);
    sendJson(res, 201, { session: publicSession(s, user.id), emailed: { mentee: menteeMailed, mentor: mentorMailed } });
  }

  /* ---------- session actions ---------- */
  async function loadFor(req, id) {
    const user = await requireUser(req);
    const s = await sessions.get(id);
    if (!s || (s.mentorId !== user.id && s.menteeId !== user.id)) throw new HttpError(404, 'Session not found.');
    return { user, s, role: s.mentorId === user.id ? 'mentor' : 'mentee' };
  }
  const changed = (s, by) => { push(s.mentorId, s); push(s.menteeId, s); recordAudit({ ...actorOf(by), action: `mentor session ${s.status}`, category: 'mentors', target: `${s.mentorName} & ${s.menteeName}`, meta: s.id }); };

  async function finish(s) {
    // "Done" emails to both, once.
    const marked = await sessions.update(s.id, { doneMailSentAt: new Date() });
    const { rateUrl } = linksFor(s);
    await Promise.all([
      sendMail(s.menteeId, mentorEmails.completed(s, 'mentee', rateUrl)),
      sendMail(s.mentorId, mentorEmails.completed(s, 'mentor', rateUrl)),
      inApp(s.menteeId, { actorId: s.mentorId, actorName: s.mentorName, text: 'Your 1:1 is done. Rate your mentor.' }),
      inApp(s.mentorId, { actorId: s.menteeId, actorName: s.menteeName, text: 'Your 1:1 is done. Rate your mentee.' }),
    ]);
    void makeReport(s.id); // in the background: the AI report follows in its own email
    return marked;
  }

  /* ---------- call transcript + AI session report ---------- */
  // Final caption lines from the session's huddlex room, buffered and saved in batches.
  const pending = new Map(); // roomId -> lines waiting to be saved
  const sessionByRoom = new Map(); // roomId -> session id (or null: not a session room)
  let flushing = Promise.resolve();
  const features = () => readSiteFeatures(settings);
  const isSessionRoom = (roomId) => /^session-[a-f0-9]+$/.test(roomId);
  async function sessionForRoom(roomId) {
    if (!isSessionRoom(roomId)) return null;
    if (!sessionByRoom.has(roomId)) {
      const { items } = await sessions.find({ roomId, limit: 1 });
      sessionByRoom.set(roomId, items[0]?.id ?? null);
    }
    const id = sessionByRoom.get(roomId);
    return id ? sessions.get(id) : null;
  }
  /** Save buffered lines (one at a time, so two saves never overwrite each other). */
  function flushTranscripts(roomId) {
    flushing = flushing.then(async () => {
      for (const [rid, lines] of [...pending]) {
        if (roomId && rid !== roomId) continue;
        pending.delete(rid);
        if (!lines.length) continue;
        try {
          const s = await sessionForRoom(rid);
          if (!s) continue;
          const kept = lines.filter((l) => l.userId === s.mentorId || l.userId === s.menteeId); // the two people booked
          if (!kept.length) continue;
          const all = [...(s.transcript ?? []), ...kept].sort((x, y) => x.ts - y.ts).slice(-MAX_TRANSCRIPT_LINES);
          await sessions.update(s.id, { transcript: all });
        } catch (e) { log(`transcript save failed room=${rid}: ${e?.message || e}`); }
      }
    });
    return flushing;
  }
  const flushTimer = transcriptFlushMs > 0 ? setInterval(() => { if (pending.size) void flushTranscripts(); }, transcriptFlushMs) : null;
  flushTimer?.unref?.();

  /** Write (or rewrite) the report for a completed session and send it to both people. */
  const reportsRunning = new Set();
  async function makeReport(id, { force = false } = {}) {
    if (reportsRunning.has(id)) return null;
    reportsRunning.add(id);
    try {
      const f = await features();
      if (!f.sessionReports && !force) return null;
      await flushTranscripts();
      const s = await sessions.get(id);
      if (!s || s.status !== 'completed') return null;
      if (s.report?.status === 'ready' && !force) return s;
      const lines = Array.isArray(s.transcript) ? s.transcript : [];
      if (lines.length < MIN_REPORT_LINES) {
        const skipped = await sessions.update(id, { report: { status: 'skipped', reason: s.meetProvider === 'google' ? 'The session was on Google Meet, so huddlex has no transcript.' : 'There was too little transcript for a report.', generatedAt: new Date().toISOString() } });
        if (skipped) { push(s.mentorId, skipped); push(s.menteeId, skipped); }
        return skipped;
      }
      await sessions.update(id, { report: { status: 'pending' } });
      const categoryLabel = MENTOR_CATEGORIES[s.category] ?? s.category;
      let data; let byAi = false;
      if (ai.apiKey && generate) {
        try { data = await writeReport({ generate, apiKey: ai.apiKey, model: ai.model, fallbackModel: ai.fallbackModel, retryable, session: s, lines, categoryLabel }); byAi = true; } catch (e) {
          log(`session report AI failed ${id}: ${String(e?.message || e).slice(0, 200)}`);
        }
      }
      data ??= basicReport(s, lines, { categoryLabel });
      const next = await sessions.update(id, { report: { status: 'ready', byAi, generatedAt: new Date().toISOString(), data } });
      const pdf = await reportPdf(next, data, lines, { categoryLabel, appUrl: appUrl || 'https://huddlex.io' }).catch((e) => { log(`session report pdf failed ${id}: ${e?.message || e}`); return null; });
      const file = pdf ? [{ filename: `huddlex-session-report-${new Date(s.startAt).toISOString().slice(0, 10)}.pdf`, content: pdf, contentType: 'application/pdf' }] : [];
      await Promise.all([
        sendMail(s.menteeId, mentorEmails.report(next, 'mentee', data, linksFor(next).sessionsUrl), file),
        sendMail(s.mentorId, mentorEmails.report(next, 'mentor', data, linksFor(next).sessionsUrl), file),
        inApp(s.menteeId, { actorId: s.mentorId, actorName: s.mentorName, text: 'Your session report is ready.' }),
        inApp(s.mentorId, { actorId: s.menteeId, actorName: s.menteeName, text: 'Your session report is ready.' }),
      ]);
      push(next.mentorId, next); push(next.menteeId, next);
      log(`session report ready ${id} (${lines.length} lines, ${byAi ? 'AI' : 'basic'})`);
      return next;
    } catch (e) {
      log(`session report failed ${id}: ${e?.message || e}`);
      await sessions.update(id, { report: { status: 'failed', reason: 'The report couldn’t be written. Try again.', generatedAt: new Date().toISOString() } }).catch(() => {});
      return null;
    } finally {
      reportsRunning.delete(id);
    }
  }

  // Hooks the call server calls (see signaling.js).
  const emptyTimers = new Map();
  const callHooks = {
    /** Transcripts allowed in this room? Session calls start with the transcript on. */
    async transcriptPolicy(roomId) {
      const f = await features();
      if (!f.callTranscripts) return { allowed: false, auto: false };
      const s = await sessionForRoom(roomId).catch(() => null);
      return { allowed: true, auto: !!s && s.status === 'confirmed' && f.sessionReports };
    },
    /** A final line of someone's speech. Only session rooms keep it on the server. */
    onCaption(line) {
      if (!isSessionRoom(line.roomId)) return;
      const list = pending.get(line.roomId) ?? [];
      list.push({ userId: line.userId, name: line.name, text: line.text, ts: line.ts });
      pending.set(line.roomId, list);
    },
    /** The other side of a session, so they get "X joined · Join / Decline" when one walks in. */
    async roomContacts(roomId) {
      const s = await sessionForRoom(roomId).catch(() => null);
      if (!s || s.status !== 'confirmed') return [];
      const start = new Date(s.startAt).getTime();
      const now = Date.now();
      if (now < start - 30 * 60_000 || now > start + ((s.durationMin ?? SESSION_MINUTES) + 60) * 60_000) return [];
      return [s.mentorId, s.menteeId];
    },
    /** Everyone left: save the transcript; if the session took place, mark it done a little later. */
    async onRoomEmpty(roomId) {
      if (!isSessionRoom(roomId)) return;
      await flushTranscripts(roomId);
      const s = await sessionForRoom(roomId).catch(() => null);
      if (!s || s.status !== 'confirmed') return;
      const started = new Date(s.startAt).getTime();
      if (Date.now() < started + 10 * 60_000 || (s.transcript?.length ?? 0) < MIN_REPORT_LINES) return; // too early, or nobody really talked
      clearTimeout(emptyTimers.get(roomId));
      const t = setTimeout(async () => {
        emptyTimers.delete(roomId);
        if (roomSize(roomId) > 0) return; // they came back
        const next = await sessions.transition(s.id, 'confirmed', { status: 'completed', completedAt: new Date() }).catch(() => null);
        if (!next) return;
        log(`mentor session ${s.id} done: both left the call`);
        const done = await finish(next);
        push(done.mentorId, done); push(done.menteeId, done);
      }, autoCompleteMs);
      t.unref?.();
      emptyTimers.set(roomId, t);
    },
  };

  async function loadReport(req, id) {
    const user = await requireUser(req);
    const s = await sessions.get(id);
    const admin = isSuperAdmin(user.role);
    if (!s || (!admin && s.mentorId !== user.id && s.menteeId !== user.id)) throw new HttpError(404, 'Session not found.');
    return { user, s, admin };
  }
  async function getReport(req, res, id) {
    const { user, s } = await loadReport(req, id);
    sendJson(res, 200, {
      session: publicSession(s, user.id),
      report: s.report?.status === 'ready' ? { ...s.report.data, byAi: !!s.report.byAi, generatedAt: s.report.generatedAt } : null,
      transcript: (s.transcript ?? []).map((l) => ({ name: l.name, role: l.userId === s.mentorId ? 'mentor' : l.userId === s.menteeId ? 'mentee' : 'guest', text: l.text, ts: l.ts })),
    });
  }
  async function getReportPdf(req, res, id) {
    const { s } = await loadReport(req, id);
    if (s.report?.status !== 'ready') throw new HttpError(404, 'There is no report for this session yet.');
    const pdf = await reportPdf(s, s.report.data, s.transcript ?? [], { categoryLabel: MENTOR_CATEGORIES[s.category] ?? s.category, appUrl: appUrl || 'https://huddlex.io' });
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': pdf.length, 'Content-Disposition': `attachment; filename="huddlex-session-report-${new Date(s.startAt).toISOString().slice(0, 10)}.pdf"`, 'Cache-Control': 'no-store' });
    res.end(pdf);
  }
  async function getTranscriptText(req, res, id) {
    const { s } = await loadReport(req, id);
    const body = Buffer.from(transcriptText(s, s.transcript ?? []) || 'No transcript.', 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length, 'Content-Disposition': `attachment; filename="huddlex-transcript-${new Date(s.startAt).toISOString().slice(0, 10)}.txt"`, 'Cache-Control': 'no-store' });
    res.end(body);
  }
  const regenLimiter = createRateLimiter({ limit: 3, windowMs: 60 * 60_000 });
  async function regenerate(req, res, id) {
    const { user, s, admin } = await loadReport(req, id);
    if (s.status !== 'completed') throw new HttpError(409, 'A report is written once the session is done.');
    if (!(await features()).sessionReports && !admin) throw new HttpError(403, 'Session reports are turned off.', { code: 'reports-off' });
    if (!admin && !regenLimiter.hit(`${user.id}:${id}`).ok) throw new HttpError(429, 'You asked for this report a few times already. Try again later.');
    if (admin) recordAudit({ ...actorOf(user), action: 'rewrote a session report', category: 'mentors', target: `${s.mentorName} & ${s.menteeName}`, meta: s.id });
    const next = await makeReport(id, { force: true });
    sendJson(res, 200, { session: publicSession(next ?? (await sessions.get(id)), user.id) });
  }
  async function deleteReport(req, res, id) {
    const admin = await requireAdmin(req);
    const s = await sessions.get(id);
    if (!s) throw new HttpError(404, 'Session not found.');
    const next = await sessions.update(id, { report: null, transcript: [] });
    recordAudit({ ...actorOf(admin), action: 'deleted a session report and transcript', category: 'mentors', target: `${s.mentorName} & ${s.menteeName}`, meta: s.id });
    push(next.mentorId, next); push(next.menteeId, next);
    sendJson(res, 200, { session: publicSession(next, admin.id) });
  }

  async function act(req, res, id, action) {
    const { user, s, role } = await loadFor(req, id);
    const nowMs = Date.now();
    const startMs = new Date(s.startAt).getTime();
    let next;
    if (action === 'accept' || action === 'decline') {
      if (role !== 'mentor') throw new HttpError(403, 'Only the mentor can answer this request.');
      if (action === 'accept' && startMs < nowMs) throw new HttpError(409, 'This request’s time has passed.');
      next = await sessions.transition(id, 'pending', { status: action === 'accept' ? 'confirmed' : 'declined', decidedAt: new Date() });
      if (!next) throw new HttpError(409, 'This request was already answered.', { code: 'not-pending' });
      if (action === 'accept') {
        if (next.meetProvider === 'google') {
          // Into the mentor's Google Calendar with a Meet link; Google invites the mentee.
          const mentee = await users.findById(next.menteeId).catch(() => null);
          const ev = await calendar.createSessionEvent(next.mentorId, {
            id: next.id,
            title: `${MENTOR_CATEGORIES[next.category]} 1:1: ${next.mentorName} & ${next.menteeName}`,
            description: `huddlex 1:1 mentor session.${next.goal ? `\nFocus: ${next.goal}` : ''}\nManage it: ${linksFor(next).sessionsUrl}`,
            startAt: next.startAt, durationMin: next.durationMin ?? SESSION_MINUTES, menteeEmail: mentee?.email || '', timeZone: next.mentorTz,
          });
          next = (ev?.meetUrl
            ? await sessions.update(next.id, { meetUrl: ev.meetUrl, joinUrl: ev.meetUrl, googleEventId: ev.eventId })
            // Google failed (or the mentor disconnected): keep the huddlex room, with the usual invite.
            : await sessions.update(next.id, { meetProvider: 'huddlex' })) ?? next;
        }
        const files = next.meetUrl ? [] : [sessionIcs(next)];
        await Promise.all([
          sendMail(next.menteeId, mentorEmails.confirmed(next, 'mentee'), files),
          sendMail(next.mentorId, mentorEmails.confirmed(next, 'mentor'), files),
          inApp(next.menteeId, { actorId: user.id, actorName: next.mentorName, roomId: next.roomId, text: `accepted your 1:1 on ${formatWhen(next.startAt, next.menteeTz)}` }),
        ]);
      } else {
        await Promise.all([
          sendMail(next.menteeId, mentorEmails.closed(next, 'mentee', 'declined')),
          sendMail(next.mentorId, mentorEmails.closed(next, 'mentor', 'declined', { byMe: true })),
          inApp(next.menteeId, { actorId: user.id, actorName: next.mentorName, text: 'couldn’t take your 1:1 request' }),
        ]);
      }
    } else if (action === 'cancel') {
      if (startMs < nowMs) throw new HttpError(409, 'This session has already started.');
      next = await sessions.transition(id, ['pending', 'confirmed'], { status: 'cancelled', cancelledBy: role });
      if (!next) throw new HttpError(409, 'This session can’t be cancelled now.');
      const otherId = role === 'mentor' ? next.menteeId : next.mentorId;
      const otherWho = role === 'mentor' ? 'mentee' : 'mentor';
      if (next.googleEventId) await calendar.cancelSessionEvent(next.mentorId, next.googleEventId);
      const cancelIcs = next.meetUrl ? [] : [sessionIcs(next, { cancelled: true })];
      await Promise.all([
        sendMail(otherId, mentorEmails.closed(next, otherWho, 'cancelled'), cancelIcs),
        sendMail(user.id, mentorEmails.closed(next, role, 'cancelled', { byMe: true }), cancelIcs),
        inApp(otherId, { actorId: user.id, actorName: user.name, text: 'cancelled your 1:1 session' }),
      ]);
    } else if (action === 'complete') {
      if (startMs > nowMs) throw new HttpError(409, 'You can mark it done once the session has started.');
      next = await sessions.transition(id, 'confirmed', { status: 'completed', completedAt: new Date() });
      if (!next) throw new HttpError(409, 'Only a confirmed session can be marked done.');
      next = await finish(next);
    }
    changed(next, user);
    sendJson(res, 200, { session: publicSession(next, user.id) });
  }

  async function rate(req, res, id) {
    const { user, s, role } = await loadFor(req, id);
    if (s.status !== 'completed') throw new HttpError(409, 'You can rate a session once it’s done.');
    const body = await readJson(req);
    const stars = Number(body.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'Choose 1 to 5 stars.', { fields: { stars: 'Choose 1 to 5 stars.' } });
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 500) : '';
    // The mentee rates the mentor; the mentor rates the mentee.
    const target = role === 'mentee' ? 'mentor' : 'mentee';
    if (s.ratings?.[target]) throw new HttpError(409, 'You already rated this session.', { code: 'already-rated' });
    const next = await sessions.update(id, { ratings: { ...(s.ratings ?? {}), [target]: { stars, comment, by: user.id, at: new Date().toISOString() } } });
    recordAudit({ ...actorOf(user), action: `rated their ${target} ${stars}★`, category: 'mentors', target: target === 'mentor' ? s.mentorName : s.menteeName, meta: s.id });
    push(role === 'mentee' ? s.mentorId : s.menteeId, next);
    sendJson(res, 200, { session: publicSession(next, user.id) });
  }

  /* ---------- your sessions + studio ---------- */
  async function mySessions(req, res) {
    const user = await requireUser(req);
    const { items } = await sessions.find({ userId: user.id, limit: 200 });
    sendJson(res, 200, { sessions: items.map((s) => publicSession(s, user.id)) });
  }

  async function studio(req, res) {
    const { user } = await requireMentor(req);
    const st = await getSettings(user.id);
    const { items } = await sessions.find({ mentorId: user.id, limit: 300 });
    const done = items.filter((s) => s.status === 'completed');
    const stars = done.map((s) => s.ratings?.mentor?.stars).filter(Boolean);
    const atsList = items.map((s) => s.ats).filter((x) => typeof x === 'number');
    sendJson(res, 200, {
      settings: { ...st, slots: st.slots.filter((x) => new Date(x).getTime() > Date.now() - 24 * 3600_000).sort() },
      openSlots: await openSlots(user.id, st),
      sessions: items.map((s) => publicSession(s, user.id)),
      stats: { completed: done.length, pending: items.filter((s) => s.status === 'pending').length, avgAts: avg(atsList), rating: { avg: avg(stars), count: stars.length } },
      categories: MENTOR_CATEGORIES,
      price: withLabel(await getPrice(user.id)),
    });
  }

  async function saveSettings(req, res) {
    const { user } = await requireMentor(req);
    const body = await readJson(req);
    const cur = await getSettings(user.id);
    const next = { ...cur };
    if (body.tracks !== undefined) {
      if (!Array.isArray(body.tracks)) throw new HttpError(400, 'Tracks must be a list.');
      next.tracks = [...new Set(body.tracks.map(String).filter((t) => CATEGORY_IDS.includes(t)))];
    }
    if (body.accepting !== undefined) next.accepting = !!body.accepting;
    if (body.tz !== undefined) next.tz = validTz(body.tz);
    if (body.slots !== undefined) next.slots = cleanSlots(body.slots);
    await settings.set(settingsKey(user.id), next, user.id);
    sendJson(res, 200, { settings: next, openSlots: await openSlots(user.id, next) });
  }

  async function menteeProfile(req, res, id) {
    const { s, role } = await loadFor(req, id);
    if (role !== 'mentor') throw new HttpError(403, 'Only the mentor can open the mentee’s CV.');
    const p = await profiles.get(s.menteeId);
    sendJson(res, 200, {
      mentee: {
        userId: s.menteeId,
        name: s.menteeName,
        headline: p?.headline ?? s.menteeHeadline ?? '',
        location: p?.location ?? '',
        bio: p?.bio ?? '',
        skills: p?.skills ?? s.menteeSkills ?? [],
        experience: (p?.experience ?? []).slice(0, 6),
        education: (p?.education ?? []).slice(0, 4),
        ats: typeof s.ats === 'number' ? s.ats : null,
        cvName: p?.cvName ?? '',
        cvUrl: p?.cvKey && media?.viewUrl ? await media.viewUrl(p.cvKey, { download: p.cvName || 'cv' }).catch(() => null) : null,
      },
    });
  }

  /* ---------- one mentor's profile (premium page) ---------- */
  // GET /api/mentors/:userId → everything the profile page shows. Reviews are the
  // mentees' ratings with comments, newest first, first names only.
  async function mentorProfile(req, res, userId) {
    const me = await requireUser(req);
    const p = await profiles.get(userId);
    if (!p?.mentor) throw new HttpError(404, 'This mentor isn’t available.');
    const st = await getSettings(userId);
    const { items } = await sessions.find({ mentorId: userId, limit: 2000 });
    const done = items.filter((x) => x.status === 'completed');
    const rated = done.filter((x) => x.ratings?.mentor?.stars).sort((a, b) => String(b.completedAt ?? b.startAt).localeCompare(String(a.completedAt ?? a.startAt)));
    const stars = rated.map((x) => x.ratings.mentor.stars);
    const mentees = new Set(done.map((x) => x.menteeId)).size;
    const decided = items.filter((x) => ['confirmed', 'completed', 'declined', 'expired'].includes(x.status));
    const accepted = decided.filter((x) => x.status === 'confirmed' || x.status === 'completed').length;
    const u = await users.findById(userId).catch(() => null);
    sendJson(res, 200, {
      mentor: {
        userId,
        name: p.name || u?.name || 'Mentor',
        headline: p.headline ?? '',
        location: p.location ?? '',
        bio: p.bio ?? '',
        skills: p.skills ?? [],
        focusAreas: p.focusAreas ?? [],
        experience: (p.experience ?? []).slice(0, 8),
        education: (p.education ?? []).slice(0, 4),
        photoUrl: p.photoKey && media?.viewUrl ? await media.viewUrl(p.photoKey).catch(() => null) : null,
        tracks: st.tracks,
        accepting: st.accepting,
        nextSlots: st.accepting ? (await openSlots(userId, st)).slice(0, 24) : [],
        rating: { avg: avg(stars), count: stars.length, breakdown: [5, 4, 3, 2, 1].map((n) => stars.filter((x) => x === n).length) },
        sessionsDone: done.length,
        mentees,
        // Share of answered requests the mentor accepted (null until there are a few).
        acceptRate: decided.length >= 3 ? Math.round((accepted / decided.length) * 100) : null,
        memberSince: u?.createdAt ? new Date(u.createdAt).toISOString() : null,
        googleMeet: await calendar.isConnected(userId).catch(() => false),
        price: withLabel(await getPrice(userId)),
        verified: await isVerified(userId),
        reviews: rated.filter((x) => x.ratings.mentor.comment).slice(0, 12).map((x) => ({
          stars: x.ratings.mentor.stars,
          comment: x.ratings.mentor.comment,
          by: String(x.menteeName || 'Member').split(/\s+/)[0],
          category: MENTOR_CATEGORIES[x.category] ?? x.category,
          at: new Date(x.completedAt ?? x.startAt).toISOString(),
        })),
        isMe: userId === me.id,
      },
      categories: MENTOR_CATEGORIES,
    });
  }

  /* ---------- CV prep mentors (suggested in the apply popup) ---------- */
  async function cvPrepConfig() {
    const v = (await settings?.get(CV_PREP_KEY))?.value ?? {};
    return { mode: CV_PREP_MODES.includes(v.mode) ? v.mode : 'rotate', mentorId: typeof v.mentorId === 'string' ? v.mentorId : '' };
  }
  /** CV mentors: mentors taking bookings with the CV Builder track, in a stable order. */
  async function cvPrepPool() {
    const { items } = await profiles.search({ role: 'mentor', limit: 1000 });
    const pool = [];
    for (const p of items) {
      const st = await getSettings(p.userId);
      if (st.accepting && st.tracks.includes('cv')) pool.push(p);
    }
    return pool.sort((a, b) => String(a.userId).localeCompare(String(b.userId)));
  }
  /**
   * The mentors to suggest: the one an admin picked (while they take bookings), else
   * CV mentors in turn (round robin), so requests spread evenly. Empty when there are none.
   */
  async function cvPrepPick(limit, excludeId) {
    const cfg = await cvPrepConfig();
    if (cfg.mode === 'pick' && cfg.mentorId && cfg.mentorId !== excludeId) {
      const p = await profiles.get(cfg.mentorId);
      if (p?.mentor && (await getSettings(cfg.mentorId)).accepting) return [{ ...p, userId: p.userId ?? cfg.mentorId }];
    }
    const pool = (await cvPrepPool()).filter((p) => p.userId !== excludeId);
    if (!pool.length) return [];
    const turn = Number((await settings.get(CV_PREP_TURN_KEY))?.value?.next) || 0;
    const n = Math.min(limit, pool.length);
    const out = Array.from({ length: n }, (_, i) => pool[(turn + i) % pool.length]);
    await settings.set(CV_PREP_TURN_KEY, { next: (turn + n) % pool.length }, 'system');
    return out;
  }
  // GET /api/mentors/recommended?skills=a,b&limit=2
  async function recommended(req, res, url) {
    const me = await requireUser(req);
    const limit = Math.min(2, Math.max(1, Number(url.searchParams.get('limit')) || 2));
    const wanted = String(url.searchParams.get('skills') || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 30);
    const picks = await cvPrepPick(limit, me.id);
    const mentors = await Promise.all(picks.map(async (p) => {
      const st = await getSettings(p.userId);
      const done = (await sessions.find({ mentorId: p.userId, status: 'completed', limit: 5000 })).items;
      const stars = done.map((x) => x.ratings?.mentor?.stars).filter(Boolean);
      const skills = p.skills ?? [];
      return {
        userId: p.userId,
        name: p.name ?? '',
        headline: p.headline ?? '',
        photoUrl: p.photoKey && media?.viewUrl ? await media.viewUrl(p.photoKey).catch(() => null) : null,
        skills: skills.slice(0, 6),
        matchedSkills: skills.filter((x) => wanted.includes(String(x).toLowerCase())).slice(0, 4),
        rating: { avg: avg(stars), count: stars.length },
        sessionsDone: done.length,
        price: withLabel(await getPrice(p.userId)),
        verified: await isVerified(p.userId),
        nextSlot: (await openSlots(p.userId, st))[0] ?? null,
      };
    }));
    sendJson(res, 200, { mentors });
  }
  // GET|PUT /api/admin/mentors/cv-prep → how CV prep mentors are chosen.
  async function adminCvPrep(req, res) {
    const admin = await requireAdmin(req);
    if (req.method === 'PUT') {
      const body = await readJson(req);
      if (!CV_PREP_MODES.includes(body.mode)) throw new HttpError(400, 'Choose rotate or pick.');
      const mentorId = body.mode === 'pick' ? String(body.mentorId ?? '') : '';
      let name = '';
      if (body.mode === 'pick') {
        const p = mentorId ? await profiles.get(mentorId) : null;
        if (!p?.mentor) throw new HttpError(400, 'Choose a mentor.', { fields: { mentorId: 'Choose a mentor.' } });
        name = p.name ?? mentorId;
      }
      await settings.set(CV_PREP_KEY, { mode: body.mode, mentorId }, admin.id);
      recordAudit({ ...actorOf(admin), action: 'set CV prep mentors', category: 'mentors', target: body.mode === 'pick' ? name : 'rotate between CV mentors' });
    }
    const cfg = await cvPrepConfig();
    const pool = await cvPrepPool();
    sendJson(res, 200, { ...cfg, pool: pool.map((p) => ({ userId: p.userId, name: p.name ?? '' })) });
  }

  /* ---------- admin: mentors and their prices ---------- */
  async function requireAdmin(req) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    return user;
  }
  // GET /api/admin/mentors → every mentor with price, rating and sessions.
  async function adminMentors(req, res) {
    await requireAdmin(req);
    const [{ items }, all] = await Promise.all([
      profiles.search({ role: 'mentor', limit: 2000 }),
      sessions.find({ limit: 20_000 }).then((r) => r.items),
    ]);
    const mentors = await Promise.all(items.map(async (p) => {
      const mine = all.filter((x) => x.mentorId === p.userId);
      const done = mine.filter((x) => x.status === 'completed');
      const st = await getSettings(p.userId);
      return {
        userId: p.userId, name: p.name ?? '', headline: p.headline ?? '', tracks: st.tracks, accepting: st.accepting,
        openSlots: (await openSlots(p.userId, st)).length,
        sessionsDone: done.length, upcoming: mine.filter((x) => x.status === 'pending' || x.status === 'confirmed').length,
        rating: avg(done.map((x) => x.ratings?.mentor?.stars).filter(Boolean)),
        googleMeet: await calendar.isConnected(p.userId).catch(() => false),
        price: withLabel(await getPrice(p.userId)),
        verified: await isVerified(p.userId),
        tz: st.tz,
      };
    }));
    mentors.sort((a, b) => a.name.localeCompare(b.name));
    sendJson(res, 200, { mentors, currencies: PRICE_CURRENCIES });
  }
  // PUT /api/admin/mentors/:userId/price { amount (0 = free), currency } → emails the mentor.
  async function adminSetPrice(req, res, userId) {
    const admin = await requireAdmin(req);
    const p = await profiles.get(userId);
    if (!p?.mentor) throw new HttpError(404, 'That person isn’t a mentor.');
    const body = await readJson(req);
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) throw new HttpError(400, 'Enter a price from 0 (free) up to 1,000,000.', { fields: { amount: 'Enter a valid price.' } });
    const currency = PRICE_CURRENCIES.includes(body.currency) ? body.currency : 'INR';
    const price = { amount: Math.round(amount), currency };
    const before = await getPrice(userId);
    await settings.set(priceKey(userId), price, admin.id);
    const changedPrice = !before || before.amount !== price.amount || before.currency !== price.currency;
    let emailed = false;
    if (changedPrice) {
      const name = (await users.findById(userId).catch(() => null))?.name || p.name || 'there';
      emailed = await sendMail(userId, mentorEmails.priceSet(name, price, linksFor({ baseUrl: appUrl || baseFrom(req), id: '' }).studioUrl));
      await inApp(userId, { actorId: admin.id, actorName: 'huddlex team', text: `set your 1:1 price to ${priceLabel(price)}` });
      recordAudit({ ...actorOf(admin), action: 'set a mentor price', category: 'mentors', target: `${p.name ?? userId} · ${priceLabel(price)}` });
    }
    sendJson(res, 200, { price: withLabel(price), emailed });
  }

  // PUT /api/admin/mentors/:userId/verified { verified } → blue tick on/off; emails the mentor.
  async function adminSetVerified(req, res, userId) {
    const admin = await requireAdmin(req);
    const p = await profiles.get(userId);
    if (!p?.mentor) throw new HttpError(404, 'That person isn’t a mentor.');
    const body = await readJson(req);
    if (typeof body.verified !== 'boolean') throw new HttpError(400, 'Say whether the mentor is verified (true or false).');
    const before = await isVerified(userId);
    if (body.verified) await settings.set(verifiedKey(userId), { verified: true, at: new Date().toISOString(), by: admin.id }, admin.id);
    else await settings.remove(verifiedKey(userId));
    let emailed = false;
    if (before !== body.verified) {
      const name = (await users.findById(userId).catch(() => null))?.name || p.name || 'there';
      const profileUrl = `${appUrl || baseFrom(req)}/mentors?mentor=${encodeURIComponent(userId)}`;
      emailed = await sendMail(userId, mentorEmails.verified(name, body.verified, profileUrl));
      await inApp(userId, { actorId: admin.id, actorName: 'huddlex team', text: body.verified ? 'verified your mentor profile ✔' : 'removed the verified tick from your mentor profile' });
      recordAudit({ ...actorOf(admin), action: body.verified ? 'verified a mentor' : 'removed mentor verification', category: 'mentors', target: p.name ?? userId });
    }
    sendJson(res, 200, { verified: body.verified, emailed });
  }

  // GET /api/admin/mentors/:userId/slots → the mentor's slots, booked times and time zone.
  // PUT { slots?, accepting? } → saves for the mentor (admin opens slots on their behalf); emails them once.
  async function adminSlots(req, res, userId) {
    const admin = await requireAdmin(req);
    const p = await profiles.get(userId);
    if (!p?.mentor) throw new HttpError(404, 'That person isn’t a mentor.');
    const cur = await getSettings(userId);
    const bookedNow = async () => (await sessions.find({ mentorId: userId, status: ['pending', 'confirmed'], startAfter: new Date(Date.now() - 60_000) })).items.map((x) => new Date(x.startAt).toISOString());
    if (req.method === 'GET') {
      sendJson(res, 200, { name: p.name ?? '', settings: cur, openSlots: await openSlots(userId, cur), booked: await bookedNow() });
      return;
    }
    const body = await readJson(req);
    const next = { ...cur };
    if (body.slots !== undefined) next.slots = cleanSlots(body.slots);
    if (body.accepting !== undefined) next.accepting = !!body.accepting;
    const before = new Set(cur.slots.filter((x) => new Date(x).getTime() > Date.now()));
    const after = new Set(next.slots);
    const opened = [...after].filter((x) => !before.has(x)).sort();
    const closed = [...before].filter((x) => !after.has(x)).sort();
    const acceptingChanged = next.accepting !== cur.accepting;
    await settings.set(settingsKey(userId), next, admin.id);
    let emailed = false;
    if (opened.length || closed.length || acceptingChanged) {
      const name = (await users.findById(userId).catch(() => null))?.name || p.name || 'there';
      const change = { opened, closed, accepting: acceptingChanged ? next.accepting : undefined, tz: next.tz };
      emailed = await sendMail(userId, mentorEmails.slotsSet(name, change, linksFor({ baseUrl: appUrl || baseFrom(req), id: '' }).studioUrl));
      const bits = [opened.length && `opened ${opened.length} slot${opened.length === 1 ? '' : 's'}`, closed.length && `closed ${closed.length}`, acceptingChanged && (next.accepting ? 'turned bookings on' : 'paused bookings')].filter(Boolean);
      await inApp(userId, { actorId: admin.id, actorName: 'huddlex team', text: `${bits.join(', ')} for you` });
      recordAudit({ ...actorOf(admin), action: 'changed a mentor’s slots', category: 'mentors', target: `${p.name ?? userId} · ${bits.join(', ')}` });
    }
    sendJson(res, 200, { settings: next, openSlots: await openSlots(userId, next), booked: await bookedNow(), emailed, opened: opened.length, closed: closed.length });
  }

  /* ---------- admin ---------- */
  async function adminList(req, res, url) {
    const user = await requireUser(req);
    if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
    const status = url.searchParams.get('status') || '';
    const q = (url.searchParams.get('search') || '').slice(0, 80);
    const filter = { ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) };
    const { items, total } = await sessions.find({ ...filter, skip: (page - 1) * limit, limit });
    const all = (await sessions.find({ limit: 10_000 })).items;
    const byStatus = {};
    for (const s of all) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
    sendJson(res, 200, {
      sessions: items.map((s) => ({ ...publicSession(s, user.id), reminderSent: !!s.reminderSentAt })),
      total, page, limit,
      summary: {
        total: all.length,
        byStatus,
        avgMentorRating: avg(all.map((s) => s.ratings?.mentor?.stars).filter(Boolean)),
        avgMenteeRating: avg(all.map((s) => s.ratings?.mentee?.stars).filter(Boolean)),
        mentors: new Set(all.map((s) => s.mentorId)).size,
      },
    });
  }

  /* ---------- background: reminders, auto-complete, expiry ---------- */
  let ticking = false;
  async function tick(nowMs = Date.now()) {
    if (ticking || !sessions) return { reminded: 0, completed: 0, expired: 0 };
    ticking = true;
    const counts = { reminded: 0, completed: 0, expired: 0 };
    try {
      // 1) Reminder before a confirmed session (once).
      const due = await sessions.find({ status: 'confirmed', reminderUnsent: true, startBefore: new Date(nowMs + reminderLeadMin * 60_000), startAfter: new Date(nowMs - 10 * 60_000) });
      for (const s of due.items) {
        const marked = await sessions.update(s.id, { reminderSentAt: new Date(nowMs) });
        if (!marked) continue;
        const minutes = Math.max(1, Math.round((new Date(s.startAt).getTime() - nowMs) / 60_000));
        await Promise.all([
          sendMail(s.menteeId, mentorEmails.reminder(s, 'mentee', minutes)),
          sendMail(s.mentorId, mentorEmails.reminder(s, 'mentor', minutes)),
          inApp(s.menteeId, { actorId: s.mentorId, actorName: s.mentorName, roomId: s.roomId, text: `Your 1:1 starts in ${minutes} min` }),
          inApp(s.mentorId, { actorId: s.menteeId, actorName: s.menteeName, roomId: s.roomId, text: `Your 1:1 starts in ${minutes} min` }),
        ]);
        counts.reminded++;
      }
      // 2) Over (start + length + grace) and still confirmed → completed, ask both to rate.
      const over = await sessions.find({ status: 'confirmed', startBefore: new Date(nowMs - (SESSION_MINUTES + completeGraceMin) * 60_000) });
      for (const s of over.items) {
        const next = await sessions.transition(s.id, 'confirmed', { status: 'completed', completedAt: new Date(nowMs) });
        if (!next) continue;
        await finish(next);
        push(next.mentorId, next); push(next.menteeId, next);
        counts.completed++;
      }
      // 3) Never answered before the start time → expired.
      const stale = await sessions.find({ status: 'pending', startBefore: new Date(nowMs) });
      for (const s of stale.items) {
        const next = await sessions.transition(s.id, 'pending', { status: 'expired' });
        if (!next) continue;
        await Promise.all([
          sendMail(next.menteeId, mentorEmails.closed(next, 'mentee', 'expired')),
          sendMail(next.mentorId, mentorEmails.closed(next, 'mentor', 'expired')),
        ]);
        push(next.menteeId, next);
        counts.expired++;
      }
      if (counts.reminded || counts.completed || counts.expired) log(`mentor tick: ${counts.reminded} reminded, ${counts.completed} completed, ${counts.expired} expired`);
    } catch (e) {
      log(`mentor tick failed: ${e?.message || e}`);
    } finally {
      ticking = false;
    }
    return counts;
  }
  const timer = tickMs > 0 ? setInterval(() => void tick(), tickMs) : null;
  timer?.unref?.();

  async function handle(req, res, path, url) {
    if (!sessions) return false;
    const m = req.method;
    if (path === '/api/mentors' && m === 'GET') return (await listMentors(req, res, url), true);
    if (path === '/api/mentors/recommended' && m === 'GET') return (await recommended(req, res, url), true);
    if (path === '/api/admin/mentors/cv-prep' && (m === 'GET' || m === 'PUT')) return (await adminCvPrep(req, res), true);
    if (path === '/api/mentors/book-session' && m === 'POST') return (await book(req, res), true);
    if (path === '/api/mentors/sessions' && m === 'GET') return (await mySessions(req, res), true);
    const rep = path.match(/^\/api\/mentors\/sessions\/([a-f0-9]{24})\/(report|report\.pdf|transcript\.txt)$/);
    if (rep && m === 'GET') return (rep[2] === 'report' ? await getReport(req, res, rep[1]) : rep[2] === 'report.pdf' ? await getReportPdf(req, res, rep[1]) : await getTranscriptText(req, res, rep[1]), true);
    if (rep && rep[2] === 'report' && m === 'POST') return (await regenerate(req, res, rep[1]), true);
    const delRep = path.match(/^\/api\/admin\/mentor-sessions\/([a-f0-9]{24})\/report$/);
    if (delRep && m === 'DELETE') return (await deleteReport(req, res, delRep[1]), true);
    const act1 = path.match(/^\/api\/mentors\/sessions\/([a-f0-9]{24})\/(accept|decline|cancel|complete|rate)$/);
    if (act1 && m === 'POST') return (act1[2] === 'rate' ? await rate(req, res, act1[1]) : await act(req, res, act1[1], act1[2]), true);
    if (path === '/api/mentor/studio' && m === 'GET') return (await studio(req, res), true);
    if (path === '/api/mentor/studio/settings' && m === 'PUT') return (await saveSettings(req, res), true);
    const mentee = path.match(/^\/api\/mentor\/sessions\/([a-f0-9]{24})\/mentee$/);
    if (mentee && m === 'GET') return (await menteeProfile(req, res, mentee[1]), true);
    if (path === '/api/admin/mentor-sessions' && m === 'GET') return (await adminList(req, res, url), true);
    if (path === '/api/admin/mentors' && m === 'GET') return (await adminMentors(req, res), true);
    const price = path.match(/^\/api\/admin\/mentors\/([a-f0-9]{24})\/price$/);
    if (price && m === 'PUT') return (await adminSetPrice(req, res, price[1]), true);
    const verified = path.match(/^\/api\/admin\/mentors\/([a-f0-9]{24})\/verified$/);
    if (verified && m === 'PUT') return (await adminSetVerified(req, res, verified[1]), true);
    const slots = path.match(/^\/api\/admin\/mentors\/([a-f0-9]{24})\/slots$/);
    if (slots && (m === 'GET' || m === 'PUT')) return (await adminSlots(req, res, slots[1]), true);
    const prof = path.match(/^\/api\/mentors\/([a-f0-9]{24})$/);
    if (prof && m === 'GET') return (await mentorProfile(req, res, prof[1]), true);
    if (await calendar.handle(req, res, path, url)) return true;
    return false;
  }

  return {
    handle, tick, callHooks, makeReport, flushTranscripts,
    close: () => {
      if (timer) clearInterval(timer);
      if (flushTimer) clearInterval(flushTimer);
      for (const t of emptyTimers.values()) clearTimeout(t);
      bookLimiter.close?.(); regenLimiter.close?.();
    },
  };
}
