// Mentor Studio (mentors only): incoming 1:1 requests with the mentee's Smart CV,
// confirmed schedule with Join Meet, past sessions to rate, open slots and tracks.
import { MENTOR_CATEGORIES, MENTOR_CATEGORY_IDS, type MenteeDetail, type MentorCategory, type MentorGoogleStatus, type MentorSession, type MentorStudio as Studio } from '@vca/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useCalling } from '../../calling';
import { usePresence } from '../../presence';
import { CAT_ICON, catLabel, errText, fmtWhen, initials, Modal, StatusPill, Toast, useToast } from './shared';
import { confirmDialog } from '../ConfirmDialog';
import { joinSession } from './MentorDirectory';

const DAY_TIMES = ['09:00', '10:00', '11:30', '14:00', '16:30', '18:00', '19:30', '21:00'];
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atLocal = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`).toISOString();

export function MentorStudio({ onRate, acceptId, refresh = 0 }: { onRate: (s: MentorSession) => void; acceptId: string | null; refresh?: number }) {
  const { api, user } = useAuth();
  const { joinRoom } = useCalling();
  const { subscribe } = usePresence();
  const [data, setData] = useState<Studio | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<MentorCategory | 'all'>('all');
  const [cvFor, setCvFor] = useState<MentorSession | null>(null);
  const [toast, setToast] = useToast();
  const [busyId, setBusyId] = useState('');
  const [day, setDay] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); return dayKey(d); });
  const [custom, setCustom] = useState('20:00');

  const [google, setGoogle] = useState<MentorGoogleStatus | null>(null);
  const loadGoogle = useCallback(() => { api.mentorGoogle().then(setGoogle).catch(() => setGoogle(null)); }, [api]);
  useEffect(() => loadGoogle(), [loadGoogle]);
  // Back from Google's consent page: /mentor/studio?google=connected|cancelled|…
  useEffect(() => {
    const url = new URL(location.href);
    const g = url.searchParams.get('google');
    if (!g) return;
    url.searchParams.delete('google');
    history.replaceState(history.state, '', url.pathname + url.search);
    setToast(g === 'connected' ? '✓ Google Calendar connected. Accepted sessions now get a Google Meet link.'
      : g === 'cancelled' ? 'Google Calendar was not connected.'
      : g === 'no-calendar' ? 'Please allow calendar access to connect Google Calendar.'
      : 'Couldn’t connect Google Calendar. Try again.');
  }, [setToast]);
  const connectGoogle = async () => {
    try { const { url } = await api.mentorGoogleConnect(); location.href = url; } catch (e) { setToast(errText(e, 'Couldn’t start Google sign-in.')); }
  };
  const disconnectGoogle = async () => {
    if (!(await confirmDialog({ title: 'Disconnect Google Calendar?', message: 'New sessions will use the huddlex video room and an emailed calendar invite. Sessions already in your calendar stay there.', confirmLabel: 'Disconnect', danger: true }))) return;
    try { await api.mentorGoogleDisconnect(); setToast('Google Calendar disconnected.'); loadGoogle(); } catch (e) { setToast(errText(e, 'Couldn’t disconnect.')); }
  };

  const load = useCallback(() => {
    api.mentorStudio().then(setData).catch((e) => setError(errText(e, 'Could not load your studio.')));
  }, [api]);
  useEffect(() => load(), [load, refresh]);
  // A new booking (or a change by the mentee) refreshes the studio live.
  useEffect(() => subscribe('mentor-session', () => load()), [subscribe, load]);

  const act = useCallback(async (s: MentorSession, action: 'accept' | 'decline' | 'cancel' | 'complete', done: string) => {
    setBusyId(s.id);
    try { await api.mentorSessionAction(s.id, action); setToast(done); load(); } catch (e) { setToast(errText(e, 'That didn’t work. Try again.')); } finally { setBusyId(''); }
  }, [api, load, setToast]);

  // "Accept request" link from the email: accept once the studio has loaded.
  const [acceptedFromLink, setAcceptedFromLink] = useState(false);
  useEffect(() => {
    if (!acceptId || !data || acceptedFromLink) return;
    setAcceptedFromLink(true);
    const s = data.sessions.find((x) => x.id === acceptId);
    if (s?.status === 'pending') void act(s, 'accept', `✓ Accepted 1:1 with ${s.menteeName}. We emailed you both.`);
    else if (s) setToast(`This request is already ${s.status === 'confirmed' ? 'accepted' : s.status}.`);
  }, [acceptId, data, acceptedFromLink, act, setToast]);

  const save = async (patch: Parameters<typeof api.saveMentorSettings>[0], msg: string) => {
    // Show the change at once; the server's answer (or a reload on error) settles it.
    setData((d) => (d ? { ...d, settings: { ...d.settings, ...patch } } : d));
    try {
      const r = await api.saveMentorSettings({ ...patch, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
      setData((d) => (d ? { ...d, settings: r.settings, openSlots: r.openSlots } : d));
      setToast(msg);
    } catch (e) { setToast(errText(e, 'Could not save.')); load(); }
  };

  const now = Date.now();
  const sessions = data?.sessions ?? [];
  const requests = sessions.filter((s) => s.status === 'pending').sort((a, b) => a.startAt.localeCompare(b.startAt));
  const shownRequests = filter === 'all' ? requests : requests.filter((s) => s.category === filter);
  const schedule = sessions.filter((s) => s.status === 'confirmed').sort((a, b) => a.startAt.localeCompare(b.startAt));
  const past = sessions.filter((s) => s.status === 'completed').slice(0, 8);
  const next = schedule.find((s) => new Date(s.startAt).getTime() + s.durationMin * 60_000 > now) ?? null;
  const booked = useMemo(() => new Set(sessions.filter((s) => s.status === 'pending' || s.status === 'confirmed').map((s) => new Date(s.startAt).toISOString())), [sessions]);

  if (error && !data) return <p className="mn-error" role="alert">{error}</p>;
  if (!data) return <div className="mn-card mn-skel mn-skel--tall" aria-busy="true" />;
  const st = data.settings;
  const slotSet = new Set(st.slots);
  const daySlots = [...new Set([...DAY_TIMES.map((t) => atLocal(day, t)), ...st.slots.filter((s) => dayKey(new Date(s)) === day)])].sort();
  const toggleSlot = (iso: string) => {
    const on = slotSet.has(iso);
    void save({ slots: on ? st.slots.filter((s) => s !== iso) : [...st.slots, iso] }, `${fmtWhen(iso)} ${on ? 'closed' : 'open for booking'}`);
  };
  const minsToStart = next ? Math.round((new Date(next.startAt).getTime() - now) / 60_000) : 0;

  return (
    <div className="mn-stack" data-testid="mentor-studio">
      <section className="mn-card">
        <div className="mn-welcome">
          <div>
            <div className="mn-chips">{st.tracks.length ? st.tracks.map((c) => <span key={c} className="mn-badge">{catLabel(c)}</span>) : <span className="mn-badge mn-badge--warn">Pick your tracks below so mentees can find you</span>}</div>
            <h1 className="mn-h1">Welcome back, {user?.name.split(' ')[0]}</h1>
            <p className="mn-muted">You have <strong>{schedule.length} confirmed session{schedule.length === 1 ? '' : 's'}</strong> and <strong className="mn-accent" data-testid="studio-pending-count">{requests.length} new request{requests.length === 1 ? '' : 's'}</strong> waiting.</p>
          </div>
          <div className="mn-welcome__side">
            <button type="button" className={`mn-live${st.accepting ? ' is-on' : ''}`} onClick={() => void save({ accepting: !st.accepting }, st.accepting ? 'New bookings paused' : 'You are live in the Mentors directory')} aria-pressed={st.accepting} data-testid="studio-accepting">
              <i aria-hidden="true" /> {st.accepting ? 'Accepting 1:1s' : 'Paused'}
            </button>
            {next ? (
              <div className="mn-next" data-testid="studio-next">
                <div>
                  <span className="mn-next__tag">Up next · {minsToStart > 0 ? `starts in ${minsToStart >= 120 ? `${Math.round(minsToStart / 60)}h` : `${minsToStart}m`}` : 'now'}</span>
                  <div className="mn-next__name">{next.menteeName}</div>
                  <div className="mn-next__sub">{catLabel(next.category)} · {fmtWhen(next.startAt)}{next.ats != null && <> · Smart CV <b>{next.ats}/100</b></>}</div>
                </div>
                <div className="mn-next__actions">
                  <button type="button" className="btn btn--secondary btn--small" onClick={() => setCvFor(next)}>Inspect CV</button>
                  <button type="button" className="btn btn--primary btn--small" onClick={() => joinSession(next, joinRoom)}>{next.meetUrl ? 'Join Google Meet ↗' : 'Join Meet →'}</button>
                </div>
              </div>
            ) : (
              <div className="mn-next mn-next--empty">No confirmed sessions coming up. Open some slots below.</div>
            )}
          </div>
        </div>
        <div className="mn-kpis">
          <div className="mn-kpi"><span>Completed 1:1 sessions</span><strong>{data.stats.completed}</strong></div>
          <div className="mn-kpi"><span>Pending requests</span><strong className="mn-accent">{data.stats.pending}</strong></div>
          <div className="mn-kpi"><span>Avg mentee ATS</span><strong className="mn-good">{data.stats.avgAts ?? '–'}</strong></div>
          <div className="mn-kpi"><span>Mentor rating</span><strong>{data.stats.rating.avg != null ? `${data.stats.rating.avg} ★` : '–'}</strong><small>{data.stats.rating.count} review{data.stats.rating.count === 1 ? '' : 's'}</small></div>
          <div className="mn-kpi" data-testid="studio-price"><span>Your session price</span><strong>{data.price ? (data.price.amount ? data.price.label.replace(' / session', '') : 'Free') : '–'}</strong><small>{data.price ? 'Set by the huddlex team' : 'The huddlex team sets it'}</small></div>
        </div>
      </section>

      {google?.configured && (
        <section className="mn-card mn-gcal" data-testid="studio-google">
          <div className="mn-gcal__who">
            <span className="mn-gcal__icon" aria-hidden="true">📅</span>
            <div>
              <h2 className="mn-h3">Google Calendar &amp; Meet</h2>
              <p className="mn-muted mn-small">{google.connected
                ? <>Connected{google.email ? <> as <strong>{google.email}</strong></> : ''}. Each session you accept goes into your Google Calendar with a Google Meet link, and Google invites the mentee.</>
                : 'Connect your Google account so each session you accept gets a Google Meet link and goes into your Google Calendar. Mentees get the Google invite.'}</p>
            </div>
          </div>
          {google.connected
            ? <button type="button" className="btn btn--secondary btn--small" onClick={() => void disconnectGoogle()} data-testid="google-disconnect">Disconnect</button>
            : <button type="button" className="btn btn--primary btn--small" onClick={() => void connectGoogle()} data-testid="google-connect">Connect Google Calendar</button>}
        </section>
      )}

      <div className="mn-studio-grid">
        <div className="mn-stack">
          <section className="mn-card" aria-labelledby="req-title">
            <div className="mn-card__head">
              <div>
                <h2 id="req-title" className="mn-h3">Incoming 1:1 requests</h2>
                <p className="mn-muted mn-small">Review the mentee’s Smart CV and accept into your schedule.</p>
              </div>
              <div className="mn-pills mn-pills--tight" role="group" aria-label="Filter requests">
                <button type="button" className={`mn-pill${filter === 'all' ? ' is-on' : ''}`} onClick={() => setFilter('all')}>All</button>
                {MENTOR_CATEGORY_IDS.map((c) => <button key={c} type="button" className={`mn-pill${filter === c ? ' is-on' : ''}`} onClick={() => setFilter(c)}>{MENTOR_CATEGORIES[c]}</button>)}
              </div>
            </div>
            {shownRequests.length === 0 ? <p className="mn-empty-row">No pending requests{filter !== 'all' ? ' in this track' : ''}.</p> : (
              <ul className="mn-list">
                {shownRequests.map((s) => (
                  <li key={s.id} className={`mn-row${s.id === acceptId ? ' is-highlight' : ''}`} data-testid="studio-request">
                    <div className="mn-row__main">
                      <span className="mn-avatar mn-avatar--sm">{initials(s.menteeName)}</span>
                      <div>
                        <div className="mn-row__title"><strong>{s.menteeName}</strong> <span className="mn-badge">{catLabel(s.category)}</span>{s.ats != null && <span className="mn-ats">ATS {s.ats}/100</span>}</div>
                        <div className="mn-muted mn-small">{s.menteeHeadline || 'Member'} · <strong className="mn-accent">{fmtWhen(s.startAt)}</strong></div>
                        {s.goal && <p className="mn-goal">“{s.goal}”</p>}
                      </div>
                    </div>
                    <div className="mn-row__actions">
                      <button type="button" className="btn btn--secondary btn--small" onClick={() => setCvFor(s)} data-testid="studio-view-cv">View CV</button>
                      <button type="button" className="btn btn--primary btn--small" disabled={busyId === s.id} onClick={() => void act(s, 'accept', `✓ Accepted 1:1 with ${s.menteeName}. We emailed you both.`)} data-testid="studio-accept">Accept</button>
                      <button type="button" className="btn btn--secondary btn--small mn-decline" disabled={busyId === s.id} onClick={() => void act(s, 'decline', `Declined request from ${s.menteeName}`)} title="Decline" aria-label={`Decline ${s.menteeName}`} data-testid="studio-decline">✕</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="mn-card" aria-labelledby="sched-title">
            <div className="mn-card__head">
              <h2 id="sched-title" className="mn-h3">Confirmed 1:1 schedule</h2>
              <span className="mn-badge">{schedule.length} session{schedule.length === 1 ? '' : 's'}</span>
            </div>
            {schedule.length === 0 ? <p className="mn-empty-row">Nothing scheduled yet.</p> : (
              <ul className="mn-list">
                {schedule.map((s) => {
                  const started = new Date(s.startAt).getTime() <= now;
                  return (
                    <li key={s.id} className="mn-row" data-testid="studio-confirmed">
                      <div>
                        <div className="mn-row__title"><span className="mn-accent mn-strong">{fmtWhen(s.startAt)}</span> · <span>{catLabel(s.category)}</span> <StatusPill status={s.status} /></div>
                        <div className="mn-strong">{s.menteeName} <span className="mn-muted mn-small">({s.menteeHeadline || 'Member'})</span></div>
                      </div>
                      <div className="mn-row__actions">
                        <button type="button" className="btn btn--secondary btn--small" onClick={() => setCvFor(s)}>Smart CV</button>
                        <button type="button" className="btn btn--primary btn--small" onClick={() => joinSession(s, joinRoom)} title={s.joinUrl} data-testid="studio-join">{s.meetUrl ? 'Join Google Meet ↗' : 'Join Meet →'}</button>
                        {started
                          ? <button type="button" className="btn btn--secondary btn--small" disabled={busyId === s.id} onClick={() => void act(s, 'complete', 'Marked done. We asked you both for a rating.')} data-testid="studio-complete">Mark done</button>
                          : <button type="button" className="btn btn--secondary btn--small" disabled={busyId === s.id} onClick={() => { void confirmDialog({ title: 'Cancel this session?', message: `The 1:1 with ${s.menteeName} will be cancelled and they will be told.`, confirmLabel: 'Cancel session', cancelLabel: 'Keep it', danger: true }).then((ok) => { if (ok) void act(s, 'cancel', 'Session cancelled. We told the mentee.'); }); }}>Cancel</button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {past.length > 0 && (
            <section className="mn-card" aria-labelledby="past-title">
              <div className="mn-card__head"><h2 id="past-title" className="mn-h3">Past sessions</h2></div>
              <ul className="mn-list">
                {past.map((s) => (
                  <li key={s.id} className="mn-row" data-testid="studio-past">
                    <div>
                      <div className="mn-row__title"><strong>{s.menteeName}</strong> <span className="mn-badge">{catLabel(s.category)}</span></div>
                      <div className="mn-muted mn-small">{fmtWhen(s.startAt)} · {s.ratings.mentor ? <>They rated you <b>{'★'.repeat(s.ratings.mentor.stars)}</b>{s.ratings.mentor.comment && ` “${s.ratings.mentor.comment}”`}</> : 'Waiting for their rating'}</div>
                    </div>
                    <div className="mn-row__actions">
                      {s.ratings.mentee
                        ? <span className="mn-small mn-muted">You rated {'★'.repeat(s.ratings.mentee.stars)}</span>
                        : <button type="button" className="btn btn--primary btn--small" onClick={() => onRate(s)} data-testid="studio-rate">Rate mentee ★</button>}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <div className="mn-stack">
          <section className="mn-card" aria-labelledby="slots-title">
            <div className="mn-card__head">
              <div>
                <h2 id="slots-title" className="mn-h3">Availability slots</h2>
                <p className="mn-muted mn-small">Tap a time to open or close a 30-min slot.</p>
              </div>
              <input type="date" className="mn-input mn-input--date" value={day} min={dayKey(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" data-testid="slot-day" />
            </div>
            <div className="mn-slotgrid">
              {daySlots.map((iso) => {
                const isBooked = booked.has(iso);
                const past = new Date(iso).getTime() < now;
                const open = slotSet.has(iso);
                return (
                  <button key={iso} type="button" disabled={isBooked || past} onClick={() => toggleSlot(iso)} aria-pressed={open}
                    className={`mn-tslot${open ? ' is-open' : ''}${isBooked ? ' is-booked' : ''}`} data-testid="slot-toggle">
                    <span>{fmtWhen(iso, { day: false })}</span>
                    <small>{isBooked ? 'Booked' : past ? 'Past' : open ? 'Open' : 'Off'}</small>
                  </button>
                );
              })}
            </div>
            <div className="mn-addslot">
              <input type="time" className="mn-input" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom time" step={900} />
              <button type="button" className="btn btn--secondary btn--small" onClick={() => { const iso = atLocal(day, custom); if (new Date(iso).getTime() <= now) { setToast('Pick a time in the future.'); return; } if (!slotSet.has(iso)) toggleSlot(iso); }} data-testid="slot-add">+ Add slot</button>
            </div>
            <p className="mn-muted mn-small" data-testid="open-slot-count">{data.openSlots.length} open slot{data.openSlots.length === 1 ? '' : 's'} bookable{data.openSlots[0] ? ` · next ${fmtWhen(data.openSlots[0])}` : ''}</p>
          </section>

          <section className="mn-card" aria-labelledby="tracks-title">
            <h2 id="tracks-title" className="mn-h3">Active mentorship tracks</h2>
            <p className="mn-muted mn-small">Mentees filter the directory by these.</p>
            <div className="mn-tracks">
              {MENTOR_CATEGORY_IDS.map((c) => {
                const on = st.tracks.includes(c);
                return (
                  <label key={c} className="mn-track">
                    <span>{CAT_ICON[c]} {MENTOR_CATEGORIES[c]}</span>
                    <input type="checkbox" checked={on} onChange={() => void save({ tracks: on ? st.tracks.filter((x) => x !== c) : [...st.tracks, c] }, `${on ? 'Removed' : 'Added'} ${MENTOR_CATEGORIES[c]} track`)} data-testid={`track-${c}`} />
                  </label>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {cvFor && <CvModal session={cvFor} onClose={() => setCvFor(null)} />}
      <Toast msg={toast} />
    </div>
  );
}

function CvModal({ session, onClose }: { session: MentorSession; onClose: () => void }) {
  const { api } = useAuth();
  const [m, setM] = useState<MenteeDetail | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.mentorMentee(session.id).then(({ mentee }) => setM(mentee)).catch((e) => setError(errText(e, 'Could not load the CV.'))); }, [api, session.id]);
  const ats = m?.ats ?? session.ats;
  return (
    <Modal title="Mentee Smart CV" onClose={onClose} wide testId="cv-modal">
      <span className="mn-badge mn-badge--good">Mentee Smart CV</span>
      <div className="mn-cvhead">
        <div>
          <h3 className="mn-modal__title">{session.menteeName}</h3>
          <p className="mn-muted mn-small">{m?.headline || session.menteeHeadline || 'Member'}{m?.location ? ` · ${m.location}` : ''}</p>
        </div>
        <div className={`mn-atsbox${ats == null ? ' is-none' : ''}`}><strong>{ats != null ? `${ats} / 100` : '–'}</strong><small>ATS score</small></div>
      </div>
      <span className="mn-eyebrow">Session goal</span>
      <p className="mn-goalbox">{session.goal || 'No focus given.'}</p>
      <span className="mn-eyebrow">Skills</span>
      <div className="mn-chips">{(m?.skills ?? session.menteeSkills).map((s) => <span key={s} className="mn-chip mn-chip--accent">{s}</span>)}{!(m?.skills ?? session.menteeSkills).length && <span className="mn-muted mn-small">No skills listed.</span>}</div>
      {m?.experience?.length ? (
        <>
          <span className="mn-eyebrow">Experience</span>
          <ul className="mn-exp">{m.experience.map((e, i) => <li key={i}><strong>{e.title}</strong>{e.company ? ` · ${e.company}` : ''}{e.start ? <span className="mn-muted"> ({e.start}{e.end ? ` – ${e.end}` : ''})</span> : null}</li>)}</ul>
        </>
      ) : null}
      {error && <p className="mn-error">{error}</p>}
      <div className="mn-modal__foot">
        <button type="button" className="btn btn--secondary btn--small" onClick={onClose}>Close</button>
        {m?.cvUrl && <a className="btn btn--primary btn--small" href={m.cvUrl} target="_blank" rel="noreferrer">Open CV file{m.cvName ? ` (${m.cvName})` : ''}</a>}
      </div>
    </Modal>
  );
}

