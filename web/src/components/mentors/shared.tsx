// Small pieces shared by the Mentors directory and the Mentor Studio.
import { MENTOR_CATEGORIES, type MentorCategory, type MentorSession, type MentorSessionStatus } from '@vca/shared';
import { useEffect, useState, type ReactNode } from 'react';

export const CAT_ICON: Record<MentorCategory, string> = { cv: '📄', ai: '🤖', frontend: '🎨', backend: '⚙️' };
export const catLabel = (c: MentorCategory) => `${CAT_ICON[c]} ${MENTOR_CATEGORIES[c]}`;

/** "Tue 9 Dec, 7:30 pm" in the viewer's own time zone. */
export function fmtWhen(iso: string, opts: { day?: boolean } = {}): string {
  const d = new Date(iso);
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (opts.day === false) return time;
  if (d.toDateString() === today.toDateString()) return `Today, ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${time}`;
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?';
}

export const STATUS_LABEL: Record<MentorSessionStatus, string> = {
  pending: 'Awaiting mentor', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled', completed: 'Done', expired: 'Expired',
};
export function StatusPill({ status }: { status: MentorSessionStatus }) {
  return <span className={`mn-status mn-status--${status}`}>{STATUS_LABEL[status]}</span>;
}

export function Stars({ value, count }: { value: number | null; count?: number }) {
  if (value == null) return <span className="mn-stars mn-stars--none">New</span>;
  return (
    <span className="mn-stars" aria-label={`Rated ${value} out of 5${count != null ? ` from ${count} reviews` : ''}`}>
      ★ {value.toFixed(1)}{count != null && <small> ({count})</small>}
    </span>
  );
}

export function Modal({ title, onClose, children, wide, testId }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; testId?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="mn-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`mn-modal${wide ? ' mn-modal--wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <button type="button" className="mn-modal__x" onClick={onClose} aria-label="Close">✕</button>
        {children}
      </div>
    </div>
  );
}

/** Rate the other side of a finished session (1–5 stars + optional comment). */
export function RatingModal({ session, onClose, onRate }: { session: MentorSession; onClose: () => void; onRate: (stars: number, comment: string) => Promise<void> }) {
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const other = session.as === 'mentor' ? session.menteeName : session.mentorName;
  const submit = async () => {
    if (!stars) { setError('Choose 1 to 5 stars.'); return; }
    setBusy(true); setError('');
    try { await onRate(stars, comment.trim()); } catch (e) { setError(e instanceof Error && e.message ? e.message : 'Could not save your rating.'); setBusy(false); }
  };
  return (
    <Modal title={`Rate ${other}`} onClose={onClose} testId="rate-modal">
      <span className="mn-badge">{catLabel(session.category)}</span>
      <h3 className="mn-modal__title">How was your 1:1 with {other}?</h3>
      <p className="mn-muted">{fmtWhen(session.startAt)} · Your rating helps everyone choose well.</p>
      <div className="mn-rate" role="radiogroup" aria-label="Stars" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
            className={`mn-rate__star${(hover || stars) >= n ? ' is-on' : ''}`} onMouseEnter={() => setHover(n)} onClick={() => setStars(n)} data-testid={`rate-star-${n}`}>★</button>
        ))}
      </div>
      <label className="mn-label" htmlFor="rate-comment">A few words (optional)</label>
      <textarea id="rate-comment" className="mn-input" rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={session.as === 'mentor' ? 'e.g. Came well prepared' : 'e.g. Clear, practical CV feedback'} />
      {error && <p className="mn-error" role="alert">{error}</p>}
      <button type="button" className="btn btn--primary btn--wide" onClick={() => void submit()} disabled={busy} data-testid="rate-submit">{busy ? 'Saving…' : 'Submit rating'}</button>
    </Modal>
  );
}

export function useToast(): [string, (msg: string) => void] {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(''), 3200);
    return () => clearTimeout(t);
  }, [msg]);
  return [msg, setMsg];
}
export function Toast({ msg }: { msg: string }) {
  return msg ? <div className="mn-toast" role="status" data-testid="mn-toast">{msg}</div> : null;
}

export function errText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** The blue "verified mentor" tick (turned on by an admin). */
export function VerifiedTick({ size = 18 }: { size?: number }) {
  return (
    <span className="mn-verified" title="Verified by huddlex" role="img" aria-label="Verified mentor" data-testid="mentor-verified">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#1d9bf0" d="M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81C14.67 2.63 13.43 1.75 12 1.75s-2.67.88-3.34 2.19c-1.39-.46-2.9-.2-3.91.81s-1.27 2.52-.81 3.91C2.63 9.33 1.75 10.57 1.75 12s.88 2.67 2.19 3.34c-.46 1.39-.2 2.9.81 3.91s2.52 1.27 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.67-.88 3.34-2.19c1.39.46 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34z" />
        <path fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="m8 12.3 2.6 2.6L16.2 9.4" />
      </svg>
    </span>
  );
}

/* ─── add a session to your calendar ───────────────────── */
/** Google Meet sessions are already in Google Calendar; the others get one-click links. */
function sessionTimes(s: MentorSession) {
  const start = new Date(s.startAt);
  const end = new Date(start.getTime() + s.durationMin * 60_000);
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const title = `huddlex 1:1 · ${MENTOR_CATEGORIES[s.category]} · ${s.mentorName} & ${s.menteeName}`;
  const details = `Join the video call: ${s.joinUrl}${s.goal ? `\nFocus: ${s.goal}` : ''}`;
  return { start, end, stamp, title, details };
}
export function calendarLinks(s: MentorSession) {
  const { start, end, stamp, title, details } = sessionTimes(s);
  const g = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${stamp(start)}/${stamp(end)}`, details, location: s.joinUrl });
  const o = new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', subject: title, startdt: start.toISOString(), enddt: end.toISOString(), body: details, location: s.joinUrl });
  return { google: `https://calendar.google.com/calendar/render?${g}`, outlook: `https://outlook.live.com/calendar/0/deeplink/compose?${o}` };
}
function downloadIcs(s: MentorSession) {
  const { start, end, stamp, title, details } = sessionTimes(s);
  const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//huddlex//Mentor sessions//EN', 'BEGIN:VEVENT', `UID:${s.id}@huddlex.io`, `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(details)}`, `LOCATION:${esc(s.joinUrl)}`, `URL:${s.joinUrl}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'huddlex-session.ics' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function AddToCalendar({ session }: { session: MentorSession }) {
  if (session.status !== 'confirmed' || session.meetUrl) return null;
  const links = calendarLinks(session);
  return (
    <details className="mn-cal" data-testid="add-to-calendar" onClick={(e) => e.stopPropagation()}>
      <summary className="btn btn--secondary btn--small">📅 Add to calendar</summary>
      <div className="mn-cal__menu" role="menu">
        <a role="menuitem" href={links.google} target="_blank" rel="noreferrer" data-testid="cal-google">Google Calendar</a>
        <a role="menuitem" href={links.outlook} target="_blank" rel="noreferrer" data-testid="cal-outlook">Outlook</a>
        <button role="menuitem" type="button" onClick={() => downloadIcs(session)} data-testid="cal-ics">Apple / other (.ics)</button>
      </div>
    </details>
  );
}
