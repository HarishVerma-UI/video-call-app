// A mentor's own page: a premium profile people pay to book. Opens over the Mentors
// directory (card → "View profile", /mentors?mentor=<id>, or a person's profile).
// Shows the admin-set price, rating with reviews, sessions done, tracks, about,
// experience and the open slots; choosing a slot opens the booking popup.
import { MENTOR_CATEGORIES, type MentorProfileDetail } from '@vca/shared';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { CAT_ICON, errText, fmtWhen, initials, VerifiedTick } from './shared';

const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const since = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : '');

export function MentorProfile({ userId, onClose, onBook }: {
  userId: string;
  onClose: () => void;
  /** Book this mentor, optionally at a chosen slot. */
  onBook: (m: MentorProfileDetail, slot?: string) => void;
}) {
  const { api } = useAuth();
  const [m, setM] = useState<MentorProfileDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setM(null); setError('');
    api.mentorProfile(userId).then((r) => { if (live) setM(r.mentor); }).catch((e) => { if (live) setError(errText(e, 'Could not load this mentor.')); });
    return () => { live = false; };
  }, [api, userId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const days = useMemo(() => {
    const out = new Map<string, string[]>();
    for (const s of m?.nextSlots ?? []) {
      const k = new Date(s).toDateString();
      out.set(k, [...(out.get(k) ?? []), s]);
    }
    return [...out.values()].slice(0, 6);
  }, [m]);

  const canBook = !!m && !m.isMe && m.accepting && m.nextSlots.length > 0;
  const first = m?.name.split(' ')[0] ?? '';
  return createPortal(
    <div className="mp-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <article className="mp" role="dialog" aria-modal="true" aria-label={m ? `${m.name}, mentor profile` : 'Mentor profile'} data-testid="mentor-profile">
        <div className="mp__bar">
        <button type="button" className="mp__x" onClick={onClose} aria-label="Close" title="Close (Esc)" data-testid="mentor-profile-close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
        </div>
        {error ? <p className="mn-error mp__pad" role="alert">{error}</p> : !m ? (
          <div className="mp__pad" aria-busy="true"><div className="mn-skel mn-skel--tall" /></div>
        ) : (
          <>
            <header className="mp-hero">
              <div className="mp-hero__glow" aria-hidden="true" />
              <div className="mp-hero__who">
                <span className="mp-ring">{m.photoUrl ? <img src={m.photoUrl} alt="" /> : <span>{initials(m.name)}</span>}</span>
                <div className="mn-min0">
                  <span className="mp-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 21l1.6-7L2 9.2l7.1-.6z" /></svg> huddlex mentor</span>
                  <h2 className="mp-name"><span data-testid="mentor-profile-name">{m.name}</span>{m.verified && <VerifiedTick size={26} />}</h2>
                  <p className="mp-headline">{m.headline || 'Mentor on huddlex'}</p>
                  <p className="mp-meta">
                    {m.location && <span>📍 {m.location}</span>}
                    {m.memberSince && <span>Mentor since {since(m.memberSince)}</span>}
                    {m.verified && <span>✔ Verified by huddlex</span>}
                    {m.googleMeet && <span>🎥 Google Meet</span>}
                  </p>
                </div>
              </div>
              <ul className="mp-stats" aria-label="Mentor stats">
                <li><strong>{m.rating.avg != null ? <>★ {m.rating.avg.toFixed(1)}</> : 'New'}</strong><span>{m.rating.count ? `${m.rating.count} review${m.rating.count === 1 ? '' : 's'}` : 'No reviews yet'}</span></li>
                <li><strong>{m.sessionsDone}</strong><span>sessions done</span></li>
                <li><strong>{m.mentees}</strong><span>people helped</span></li>
                <li><strong>{m.acceptRate != null ? `${m.acceptRate}%` : '30 min'}</strong><span>{m.acceptRate != null ? 'requests accepted' : '1:1 video call'}</span></li>
              </ul>
            </header>

            <div className="mp-body">
              <div className="mp-main">
                {m.tracks.length > 0 && (
                  <section className="mp-sec">
                    <h3>Mentors on</h3>
                    <div className="mp-tracks">{m.tracks.map((t) => <span key={t} className="mp-track">{CAT_ICON[t]} {MENTOR_CATEGORIES[t]}</span>)}</div>
                  </section>
                )}
                <section className="mp-sec">
                  <h3>About {first}</h3>
                  <p className="mp-bio">{m.bio || `${first} hasn’t written an introduction yet.`}</p>
                  {m.focusAreas.length > 0 && <div className="mn-chips">{m.focusAreas.map((f) => <span key={f} className="mn-chip mn-chip--accent">{f}</span>)}</div>}
                </section>
                {m.skills.length > 0 && (
                  <section className="mp-sec">
                    <h3>Skills</h3>
                    <div className="mn-chips">{m.skills.map((s) => <span key={s} className="mn-chip">{s}</span>)}</div>
                  </section>
                )}
                {m.experience.length > 0 && (
                  <section className="mp-sec">
                    <h3>Experience</h3>
                    <ol className="mp-tl">
                      {m.experience.map((e, i) => (
                        <li key={i}>
                          <strong>{e.title || 'Role'}</strong>{e.company && <span> · {e.company}</span>}
                          {(e.start || e.end) && <small>{[e.start, e.end || 'Present'].filter(Boolean).join(' – ')}</small>}
                        </li>
                      ))}
                    </ol>
                  </section>
                )}
                {m.education.length > 0 && (
                  <section className="mp-sec">
                    <h3>Education</h3>
                    <ul className="mp-edu">{m.education.map((e, i) => <li key={i}><strong>{e.school}</strong>{e.degree && <span> · {e.degree}</span>}</li>)}</ul>
                  </section>
                )}
                <section className="mp-sec" aria-labelledby="mp-reviews">
                  <h3 id="mp-reviews">Reviews</h3>
                  {m.rating.count > 0 && (
                    <div className="mp-bars" aria-label="Rating breakdown">
                      {m.rating.breakdown.map((n, i) => (
                        <div key={i} className="mp-bar"><span>{5 - i}★</span><i><b style={{ width: `${(n / m.rating.count) * 100}%` }} /></i><small>{n}</small></div>
                      ))}
                    </div>
                  )}
                  {m.reviews.length ? (
                    <ul className="mp-reviews" data-testid="mentor-reviews">
                      {m.reviews.map((r, i) => (
                        <li key={i}>
                          <div className="mp-review__top"><span className="mn-stars">{'★'.repeat(r.stars)}</span><small>{r.by} · {r.category} · {new Date(r.at).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}</small></div>
                          <p>“{r.comment}”</p>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mn-muted mn-small">No written reviews yet. Reviews appear after sessions.</p>}
                </section>
              </div>

              <aside className="mp-side" aria-label="Book a session">
                <div className="mp-book">
                  <div className="mp-price" data-testid="mentor-price">
                    {m.price ? (m.price.amount ? <><strong>{m.price.label.replace(' / session', '')}</strong><span>/ 30-min session</span></> : <strong>Free</strong>) : <strong className="mp-price--na">Price on request</strong>}
                  </div>
                  <ul className="mp-perks">
                    <li>1:1 video call, 30 minutes</li>
                    <li>{m.googleMeet ? 'Google Meet link + Google Calendar invite' : 'Join link + calendar invite by email'}</li>
                    <li>Your Smart CV goes with the request</li>
                    <li>Email updates at every step</li>
                  </ul>
                  {m.isMe ? <p className="mn-muted mn-small">This is your mentor profile, as others see it.</p> : !m.accepting ? (
                    <p className="mn-muted mn-small">{first} has paused new bookings.</p>
                  ) : days.length ? (
                    <>
                      <span className="mn-label">Pick a time</span>
                      <div className="mp-days">
                        {days.map((slots) => (
                          <div key={slots[0]} className="mp-day">
                            <small>{dayLabel(slots[0]!)}</small>
                            <div>{slots.map((s) => <button key={s} type="button" className="mp-slot" onClick={() => onBook(m, s)} data-testid="profile-slot" title={fmtWhen(s)}>{timeLabel(s)}</button>)}</div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : <p className="mn-muted mn-small">No open slots right now. Check back soon.</p>}
                  <button type="button" className="btn btn--primary btn--wide" disabled={!canBook} onClick={() => onBook(m)} data-testid="profile-book">
                    {m.isMe ? 'This is you' : canBook ? `Book ${first}` : 'No open slots'}
                  </button>
                </div>
              </aside>
            </div>
          </>
        )}
      </article>
    </div>,
    document.body,
  );
}
