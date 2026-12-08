// The Mentors section (left rail). Everyone gets the Mentors directory and their
// booked sessions; mentors also get the Mentor Studio (/mentor/studio), which is
// guarded here and on the server (403 for non-mentors).
//
// Email links land here too: /mentors?rate=<id> opens the rating, and
// /mentor/studio?accept=<id> accepts a request.
import type { MentorSession } from '@vca/shared';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { usePresence } from '../../presence';
import { useProfile } from '../../profile/ProfileContext';
import { MentorDirectory } from './MentorDirectory';
import { MentorStudio } from './MentorStudio';
import { RatingModal } from './shared';
import './mentors.css';

const readParam = (name: string) => new URL(location.href).searchParams.get(name);
/** Drop ?rate= / ?accept= from the address bar once read (a reload won't repeat them). */
function stripParams() {
  const url = new URL(location.href);
  if (!url.searchParams.has('rate') && !url.searchParams.has('accept')) return;
  url.searchParams.delete('rate');
  url.searchParams.delete('accept');
  history.replaceState(history.state, '', url.pathname + url.search);
}

export function MentorsView({ studio, openStudio, openDirectory, openProfile, query, onQueryChange }: {
  query?: string;
  onQueryChange?: (q: string) => void;
  studio: boolean;
  openStudio: () => void;
  openDirectory: (replace?: boolean) => void;
  openProfile: () => void;
}) {
  const { api } = useAuth();
  const { profile } = useProfile();
  const { subscribe } = usePresence();
  const isMentor = !!profile?.mentor;
  const [sessions, setSessions] = useState<MentorSession[] | null>(null);
  const [rating, setRating] = useState<MentorSession | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [rateId] = useState(() => readParam('rate'));
  const [acceptId] = useState(() => readParam('accept'));
  // /mentors?mentor=<id> opens that mentor's profile; Back closes it.
  const [mentorId, setMentorIdState] = useState<string | null>(() => readParam('mentor'));
  const setMentorId = useCallback((id: string | null) => {
    const url = new URL(location.href);
    if (id) url.searchParams.set('mentor', id); else url.searchParams.delete('mentor');
    if (id) history.pushState(history.state, '', url.pathname + url.search);
    else history.replaceState(history.state, '', url.pathname + url.search);
    setMentorIdState(id);
  }, []);
  useEffect(() => {
    const onPop = () => setMentorIdState(readParam('mentor'));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => stripParams(), []);

  // Route guard: the studio is for mentors only.
  useEffect(() => {
    if (studio && profile && !isMentor) openDirectory(true);
  }, [studio, profile, isMentor, openDirectory]);

  const loadSessions = useCallback(() => {
    api.myMentorSessions().then(({ sessions: s }) => setSessions(s)).catch(() => setSessions([]));
  }, [api]);
  useEffect(() => loadSessions(), [loadSessions]);
  useEffect(() => subscribe('mentor-session', () => loadSessions()), [subscribe, loadSessions]);

  // Rating link from the "session done" email.
  useEffect(() => {
    if (!rateId || !sessions) return;
    const s = sessions.find((x) => x.id === rateId);
    if (s && s.status === 'completed' && !(s.as === 'mentee' ? s.ratings.mentor : s.ratings.mentee)) setRating(s);
  }, [rateId, sessions]);

  const showStudio = studio && isMentor;
  return (
    <section className="page mn" aria-label="Mentors">
      <header className="mn-top">
        <div>
          <span className="mn-eyebrow">{showStudio ? 'Mentor Studio' : 'Mentors'}</span>
          <h1 className="mn-title">{showStudio ? 'Your mentorship workspace' : 'Learn from people who’ve done it'}</h1>
          <p className="mn-muted">{showStudio ? 'Manage 1:1 requests, inspect mentee Smart CVs and join video calls.' : '30-minute 1:1 video sessions on your CV, AI, frontend or backend career.'}</p>
        </div>
        {isMentor && (
          <div className="mn-switch" role="tablist" aria-label="Mentors views">
            <button type="button" role="tab" aria-selected={showStudio} className={showStudio ? 'is-on' : ''} onClick={openStudio} data-testid="mentors-tab-studio">Mentor Studio</button>
            <button type="button" role="tab" aria-selected={!showStudio} className={!showStudio ? 'is-on' : ''} onClick={() => openDirectory()} data-testid="mentors-tab-directory">Find mentors</button>
          </div>
        )}
      </header>

      {showStudio
        ? <MentorStudio onRate={setRating} acceptId={acceptId} refresh={refresh} />
        : <MentorDirectory sessions={sessions} reloadSessions={loadSessions} onRate={setRating} openProfile={openProfile} query={query} onQueryChange={onQueryChange} mentorId={mentorId} onMentorChange={setMentorId} />}

      {rating && (
        <RatingModal
          session={rating}
          onClose={() => setRating(null)}
          onRate={async (stars, comment) => {
            await api.rateMentorSession(rating.id, { stars, comment });
            setRating(null);
            setRefresh((n) => n + 1);
            loadSessions();
          }}
        />
      )}
    </section>
  );
}
