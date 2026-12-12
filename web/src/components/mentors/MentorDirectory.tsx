// Mentors directory: find a mentor by track or search, book a 1:1 (your Smart CV
// score goes with the request), and follow your booked sessions.
import { MENTOR_CATEGORIES, MENTOR_CATEGORY_IDS, type MentorCard, type MentorCategory, type MentorPrice, type MentorSession } from '@vca/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useCalling } from '../../calling';
import { useProfile } from '../../profile/ProfileContext';
import { atsScore } from '../career/ats';
import { cvFromProfile } from '../career/MasterCv';
import { Pager } from '../Pager';
import { SessionReportButton } from './SessionReport';
import { CAT_ICON, catLabel, errText, fmtWhen, initials, Modal, StatusPill, Stars, Toast, useToast, VerifiedTick, AddToCalendar } from './shared';
import { confirmDialog } from '../ConfirmDialog';
import { MentorProfile } from './MentorProfile';

/** What the booking popup needs (from a directory card or the profile page). */
type Bookable = Pick<MentorCard, 'userId' | 'name' | 'headline' | 'tracks' | 'nextSlots'> & { price?: MentorPrice | null; googleMeet?: boolean; slot?: string };
/** Google Meet sessions open Meet in a new tab; others join the huddlex room. */
export const joinSession = (s: MentorSession, joinRoom: (id: string) => void) => (s.meetUrl ? window.open(s.meetUrl, '_blank', 'noopener,noreferrer') : joinRoom(s.roomId));

const MENTOR_PAGE = 12;

export function MentorDirectory({ sessions, reloadSessions, onRate, openProfile, query: topQuery, onQueryChange, mentorId, onMentorChange }: {
  sessions: MentorSession[] | null;
  /** The mentor whose profile is open (from /mentors?mentor=<id>). */
  mentorId?: string | null;
  onMentorChange?: (id: string | null) => void;
  reloadSessions: () => void;
  onRate: (s: MentorSession) => void;
  openProfile: () => void;
  /** The top search bar's text on this page (kept in step with the box below). */
  query?: string;
  onQueryChange?: (q: string) => void;
}) {
  const { api, user } = useAuth();
  const { profile } = useProfile();
  const { joinRoom } = useCalling();
  const [category, setCategory] = useState<MentorCategory | ''>('');
  const [q, setQRaw] = useState(topQuery ?? '');
  const setQ = (v: string) => { setQRaw(v); onQueryChange?.(v); };
  useEffect(() => { if (topQuery !== undefined) setQRaw(topQuery); }, [topQuery]);
  const [query, setQuery] = useState('');
  const [mentors, setMentors] = useState<MentorCard[] | null>(null);
  const [allCount, setAllCount] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [booking, setBooking] = useState<Bookable | null>(null);
  const [profileIdOwn, setProfileIdOwn] = useState<string | null>(null);
  const profileId = mentorId !== undefined ? mentorId : profileIdOwn;
  const setProfileId = (id: string | null) => (onMentorChange ? onMentorChange(id) : setProfileIdOwn(id));
  const [toast, setToast] = useToast();

  useEffect(() => { const t = setTimeout(() => setQuery(q), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(1); }, [category, query]);
  const load = useCallback(() => {
    setError('');
    api.listMentors({ category, q: query, page, limit: MENTOR_PAGE })
      .then(({ mentors: m, total: n }) => { setMentors(m); setTotal(n); if (!category && !query) setAllCount(n); })
      .catch((e) => { setMentors([]); setError(errText(e, 'Could not load mentors.')); });
  }, [api, category, query, page]);
  useEffect(() => load(), [load]);

  const ats = useMemo(() => {
    if (!profile || !user) return null;
    const cv = cvFromProfile(profile, { name: user.name, email: user.email ?? '' });
    if (!cv.title && !cv.skills.length && !cv.experience.length) return null;
    return atsScore(cv, { hasUploadedCV: !!profile.hasCv }).score;
  }, [profile, user]);

  const mine = (sessions ?? []).filter((s) => s.as === 'mentee');
  const upcoming = mine.filter((s) => s.status === 'pending' || s.status === 'confirmed').sort((a, b) => a.startAt.localeCompare(b.startAt));
  const past = mine.filter((s) => s.status !== 'pending' && s.status !== 'confirmed').slice(0, 8);

  const cancel = async (s: MentorSession) => {
    if (!(await confirmDialog({ title: 'Cancel this session?', message: `Your 1:1 with ${s.mentorName} on ${fmtWhen(s.startAt)} will be cancelled and your mentor told.`, confirmLabel: 'Cancel session', cancelLabel: 'Keep it', danger: true }))) return;
    try { await api.mentorSessionAction(s.id, 'cancel'); setToast('Session cancelled. We told your mentor.'); reloadSessions(); load(); } catch (e) { setToast(errText(e, 'Could not cancel.')); }
  };

  return (
    <div className="mn-stack" data-testid="mentor-directory">
      {upcoming.length + past.length > 0 && (
        <section className="mn-card" aria-labelledby="my-sessions-title" data-testid="my-sessions">
          <div className="mn-card__head">
            <div>
              <h2 id="my-sessions-title" className="mn-h3">My 1:1 sessions</h2>
              <p className="mn-muted">Join from here at the session time. We email you a reminder with the link.</p>
            </div>
          </div>
          <ul className="mn-list">
            {[...upcoming, ...past].map((s) => (
              <li key={s.id} className="mn-row" data-testid="my-session">
                <div className="mn-row__main">
                  <span className="mn-avatar mn-avatar--sm">{initials(s.mentorName)}</span>
                  <div>
                    <div className="mn-row__title">
                      <strong>{s.mentorName}</strong> <span className="mn-badge">{catLabel(s.category)}</span> <StatusPill status={s.status} />
                    </div>
                    <div className="mn-muted mn-small"><strong className="mn-accent">{fmtWhen(s.startAt)}</strong> · {s.durationMin} min{s.goal ? ` · “${s.goal}”` : ''}</div>
                    {s.ratings.mentor && <div className="mn-small mn-muted">You rated {'★'.repeat(s.ratings.mentor.stars)}</div>}
                  </div>
                </div>
                <div className="mn-row__actions">
                  {s.status === 'confirmed' && (
                    <button type="button" className="btn btn--primary btn--small" onClick={() => joinSession(s, joinRoom)} data-testid="session-join" title={s.joinUrl}>{s.meetUrl ? 'Join Google Meet ↗' : 'Join Meet →'}</button>
                  )}
                  <AddToCalendar session={s} />
                  <SessionReportButton session={s} onChanged={() => reloadSessions()} />
                  {(s.status === 'pending' || s.status === 'confirmed') && new Date(s.startAt).getTime() > Date.now() && (
                    <button type="button" className="btn btn--secondary btn--small" onClick={() => void cancel(s)} data-testid="session-cancel">Cancel</button>
                  )}
                  {s.status === 'completed' && !s.ratings.mentor && (
                    <button type="button" className="btn btn--primary btn--small" onClick={() => onRate(s)} data-testid="session-rate">Rate ★</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mn-card">
        <div className="mn-dir-head">
          <div>
            <span className="mn-eyebrow">Mentors directory{allCount != null ? ` · ${allCount} available` : ''}</span>
            <h2 className="mn-h2">Book a 1:1 domain mentor</h2>
            <p className="mn-muted">Filter by CV Builder, AI Coach, Frontend or Backend. Your Smart CV score goes with every request.</p>
          </div>
          <div className="mn-dir-tools">
            <label className="mn-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or skill…" aria-label="Search mentors" data-testid="mentor-search" />
            </label>
            <div className="mn-pills" role="group" aria-label="Track">
              <button type="button" className={`mn-pill${category === '' ? ' is-on' : ''}`} onClick={() => setCategory('')} aria-pressed={category === ''} data-testid="mentor-cat-all">All{allCount != null ? ` (${allCount})` : ''}</button>
              {MENTOR_CATEGORY_IDS.map((c) => (
                <button key={c} type="button" className={`mn-pill${category === c ? ' is-on' : ''}`} onClick={() => setCategory(c)} aria-pressed={category === c} data-testid={`mentor-cat-${c}`}>
                  {CAT_ICON[c]} {MENTOR_CATEGORIES[c]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {error && <p className="mn-error" role="alert">{error}</p>}
      {mentors === null ? (
        <div className="mn-grid" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="mn-card mn-skel" />)}</div>
      ) : mentors.length === 0 ? (
        <div className="mn-card mn-empty" data-testid="mentor-empty">
          <strong>No mentors match{query || category ? ' your search' : ' yet'}</strong>
          <p className="mn-muted">{query || category ? 'Try clearing your search or picking another track.' : 'Mentors appear here once they open their first slots. Are you a mentor? Turn it on in your profile.'}</p>
          {(query || category) && <button type="button" className="btn btn--primary btn--small" onClick={() => { setQ(''); setCategory(''); }}>Show all mentors</button>}
        </div>
      ) : (
        <div className="mn-grid">
          {mentors.map((m) => (
            <article key={m.userId} className="mn-card mn-mentor" data-testid="mentor-card">
              <div>
                <div className="mn-mentor__top">
                  <span className="mn-badge">{m.tracks.length ? catLabel(m.tracks[0]) : 'Mentor'}{m.tracks.length > 1 ? ` +${m.tracks.length - 1}` : ''}</span>
                  <Stars value={m.rating.avg} count={m.rating.count || undefined} />
                </div>
                <button type="button" className="mn-mentor__who mn-mentor__link" onClick={() => setProfileId(m.userId)} aria-label={`View ${m.name}’s profile`} data-testid="mentor-open-profile">
                  {m.photoUrl ? <img className="mn-avatar" src={m.photoUrl} alt="" /> : <span className="mn-avatar">{initials(m.name)}</span>}
                  <div className="mn-min0">
                    <h3 className="mn-mentor__name">{m.name}{m.verified && <VerifiedTick size={16} />}{m.isMe && <small className="mn-muted"> (you)</small>}</h3>
                    <p className="mn-muted mn-small mn-clamp">{m.headline || 'Mentor on huddlex'}</p>
                  </div>
                </button>
                {m.skills.length > 0 && <div className="mn-chips">{m.skills.map((s) => <span key={s} className="mn-chip">{s}</span>)}</div>}
              </div>
              <div className="mn-mentor__foot">
                <div className="mn-mentor__meta">
                  <span>{m.sessionsDone} session{m.sessionsDone === 1 ? '' : 's'} · Next slot:</span>
                  <strong className={m.nextSlots[0] ? 'mn-good' : 'mn-muted'}>{m.nextSlots[0] ? fmtWhen(m.nextSlots[0]) : 'None open'}</strong>
                </div>
                <div className="mn-mentor__meta">
                  {m.price ? <span className="mn-mentor__price" data-testid="mentor-card-price">{m.price.amount ? <>{m.price.label.replace(' / session', '')} <small>/ session</small></> : 'Free'}</span> : <span />}
                  <button type="button" className="link-btn" onClick={() => setProfileId(m.userId)}>View profile</button>
                </div>
                <button type="button" className="btn btn--primary btn--wide" disabled={m.isMe || m.nextSlots.length === 0} onClick={() => setBooking(m)} data-testid="mentor-book">
                  {m.isMe ? 'This is you' : m.nextSlots.length ? 'Book 1:1 Session' : 'No open slots'}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      <Pager page={page} limit={MENTOR_PAGE} total={total} onPage={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }} label="Mentor pages" testId="mentors-pager" />

      {booking && (
        <BookingModal
          mentor={booking}
          ats={ats}
          onClose={() => setBooking(null)}
          openProfile={openProfile}
          onBooked={(s, emailed) => {
            setBooking(null);
            setProfileId(null);
            setToast(`✓ Request sent to ${s.mentorName}.${emailed ? ' Check your email for the invite and join link.' : ''}`);
            reloadSessions();
            load();
          }}
        />
      )}
      {profileId && !booking && (
        <MentorProfile userId={profileId} onClose={() => setProfileId(null)} onBook={(pm, slot) => setBooking({ ...pm, slot })} />
      )}
      <Toast msg={toast} />
    </div>
  );
}

function BookingModal({ mentor, ats, onClose, onBooked, openProfile }: {
  mentor: Bookable;
  ats: number | null;
  onClose: () => void;
  onBooked: (s: MentorSession, emailed: boolean) => void;
  openProfile: () => void;
}) {
  const { api } = useAuth();
  const tracks = mentor.tracks.length ? mentor.tracks : MENTOR_CATEGORY_IDS;
  const [category, setCategory] = useState<MentorCategory>(tracks[0]);
  const [slot, setSlot] = useState(mentor.slot && mentor.nextSlots.includes(mentor.slot) ? mentor.slot : mentor.nextSlots[0]);
  const [goal, setGoal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true); setError('');
    try {
      const { session, emailed } = await api.bookMentorSession({
        mentorId: mentor.userId, category, startAt: slot, goal: goal.trim(), ats,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      onBooked(session, emailed.mentee);
    } catch (e) {
      setError(errText(e, 'Could not book this session.'));
      setBusy(false);
    }
  };
  return (
    <Modal title={`Book 1:1 with ${mentor.name}`} onClose={onClose} testId="booking-modal">
      <span className="mn-badge">{catLabel(category)}</span>
      <h3 className="mn-modal__title">Book 1:1 with {mentor.name}</h3>
      <p className="mn-muted mn-small">{mentor.headline || 'Mentor on huddlex'} · 30 min {mentor.googleMeet ? 'Google Meet' : 'video call'}</p>
      {mentor.price && <p className="mn-book-price" data-testid="booking-price">{mentor.price.amount ? <><strong>{mentor.price.label.replace(' / session', '')}</strong> per session</> : <strong>Free session</strong>}</p>}

      <div className={`mn-attach${ats == null ? ' mn-attach--warn' : ''}`}>
        {ats != null
          ? <><span>✓ Smart CV (ATS {ats}/100) attached</span><span className="mn-strong">Synced</span></>
          : <><span>Add your headline and skills so your mentor sees your Smart CV score.</span><button type="button" className="link-btn" onClick={openProfile}>Profile</button></>}
      </div>

      {tracks.length > 1 && (
        <>
          <span className="mn-label">Track</span>
          <div className="mn-pills mn-pills--tight" role="radiogroup" aria-label="Track">
            {tracks.map((c) => (
              <button key={c} type="button" role="radio" aria-checked={category === c} className={`mn-pill${category === c ? ' is-on' : ''}`} onClick={() => setCategory(c)} data-testid={`book-cat-${c}`}>{catLabel(c)}</button>
            ))}
          </div>
        </>
      )}

      <span className="mn-label">Select time slot</span>
      <div className="mn-slots" role="radiogroup" aria-label="Time slot">
        {mentor.nextSlots.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={slot === s} className={`mn-slot${slot === s ? ' is-on' : ''}`} onClick={() => setSlot(s)} data-testid="book-slot">{fmtWhen(s)}</button>
        ))}
      </div>

      <label className="mn-label" htmlFor="session-goal">Session focus (optional)</label>
      <input id="session-goal" className="mn-input" maxLength={300} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Review my CV for senior frontend roles" data-testid="book-goal" />

      {error && <p className="mn-error" role="alert">{error}</p>}
      <button type="button" className="btn btn--primary btn--wide" onClick={() => void confirm()} disabled={busy || !slot} data-testid="book-confirm">
        {busy ? 'Booking…' : 'Confirm 1:1 Session'}
      </button>
      <p className="mn-muted mn-small mn-center">{mentor.googleMeet
        ? <>You get an email now, and a Google Calendar invite with the Meet link when {mentor.name.split(' ')[0]} accepts.</>
        : <>You and {mentor.name.split(' ')[0]} both get an email with the calendar invite and the join link.</>}</p>
    </Modal>
  );
}
