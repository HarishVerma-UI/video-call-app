import { generateRoomId, isRecruiter, isSuperAdmin } from '@vca/shared';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from './auth/AuthContext';
import { CallingContext, IncomingCallModal } from './calling';
import { appWhenSignedIn, isLandingPath } from './components/landing/routes.js';
import { ProfileProvider } from './profile/ProfileContext';
import { BrandMark, Wordmark } from './components/Brand';
import { confirmDialog } from './components/ConfirmDialog';
import { Shell, useRoute, type Route } from './components/Shell';
import { lazyPage, PageLoading } from './lazyPage';
import { isLegalPath, publicCvSlug, publicJobId } from './pageRoutes';
import { useLocalMedia } from './hooks/useLocalMedia';
import { PresenceProvider, usePresence, type PresenceMessage } from './presence';
import { useSiteSettings } from './siteSettings';

// Each big screen is its own file, downloaded the first time it is shown, so a
// visitor to the home page doesn't download the admin area or the CV builder.
export const Landing = lazyPage(() => import('./components/landing/Landing.jsx').then((m) => m.default));
export const PublicCvPage = lazyPage(() => import('./components/career/PublicCvPage').then((m) => m.PublicCvPage));
export const LegalPage = lazyPage(() => import('./components/LegalPage').then((m) => m.LegalPage));
export const PublicJobPage = lazyPage(() => import('./components/jobs/PublicJobPage').then((m) => m.PublicJobPage));
export const AuthPage = lazyPage(() => import('./components/AuthPage').then((m) => m.AuthPage));
const ResetPasswordPage = lazyPage(() => import('./components/ResetPasswordPage').then((m) => m.ResetPasswordPage));
const AdminApp = lazyPage(() => import('./components/admin/AdminApp').then((m) => m.AdminApp));
const RecruiterApp = lazyPage(() => import('./components/admin/RecruiterApp').then((m) => m.RecruiterApp));
const CareerApp = lazyPage(() => import('./components/career/CareerApp').then((m) => m.CareerApp));
const CallRoom = lazyPage(() => import('./components/CallRoom').then((m) => m.CallRoom));

/** The screen for a page that anyone can open, signed in or not (null for the app itself). */
export function publicScreen(pathname: string, signedOut: boolean) {
  if (publicCvSlug(pathname)) return PublicCvPage;
  if (isLegalPath(pathname)) return LegalPage;
  if (pathname.replace(/\/+$/, '') === '/reset-password') return ResetPasswordPage;
  const path = pathname.replace(/\/+$/, '') || '/';
  if (isLandingPath(path) && (!appWhenSignedIn(path) || signedOut)) return Landing;
  if (signedOut) return publicJobId(path) ? PublicJobPage : AuthPage;
  return null;
}

const VIEW_TITLES: Record<Route['view'], string> = {
  feed: 'Home', network: 'My network', messages: 'Messages', person: 'Profile', meet: 'Meet', chat: 'Chat',
  jobs: 'Jobs', calls: 'Calls', profile: 'My profile', career: 'Resume', mentors: 'Mentors', admin: 'Admin',
  recruiter: 'Talent Center', logs: 'Logs', 'not-found': 'Page not found',
};

export function App() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AppRoutes />
    </Suspense>
  );
}

function AppRoutes() {
  const { status } = useAuth();
  // Public CV links (<app>/<mobile number>) are open to everyone, signed in or not.
  const cvSlug = publicCvSlug(location.pathname);
  if (cvSlug) return <PublicCvPage slug={cvSlug} />;
  // Privacy Policy and Terms: for everyone, signed in or not.
  if (isLegalPath(location.pathname)) return <LegalPage path={location.pathname} />;
  // Password reset is reachable by anyone with the emailed link, signed in or not.
  if (location.pathname.replace(/\/+$/, '') === '/reset-password') return <ResetPasswordPage />;
  // Public website: the home page for visitors (signed-in members at "/" get the app),
  // and the marketing pages (/for-job-seekers, /for-recruiters, …) for everyone.
  const path = location.pathname.replace(/\/+$/, '') || '/';
  // Signed-in members at / and /jobs get the app; everyone else gets the public page.
  if (isLandingPath(path) && (!appWhenSignedIn(path) || status === 'signed-out')) return <Landing initialPath={path} />;
  if (status === 'checking') {
    return (
      <div className="splash" role="status" aria-busy="true" aria-label="Loading huddlex">
        <div className="splash__orb">
          <i className="splash__ring" />
          <i className="splash__ring splash__ring--dash" />
          <BrandMark className="splash__mark" />
        </div>
        <Wordmark className="splash__word" />
        <span className="splash__bar"><i /></span>
      </div>
    );
  }
  // A shared job link opens for signed-out visitors as a public posting; applying
  // sends them to sign in / sign up. (Signed-in users fall through to the app.)
  if (status === 'signed-out') {
    const jobId = publicJobId(path);
    if (jobId) return <PublicJobPage jobId={jobId} />;
    return <AuthPage />;
  }
  return (
    <PresenceProvider>
      <SignedInApp />
    </PresenceProvider>
  );
}

/** Camera is only requested after sign-in. */
function SignedInApp() {
  const { user, token, logout, api } = useAuth();
  const presence = usePresence();
  const [route, go] = useRoute();
  const site = useSiteSettings();
  // Resume section turned off by an admin: /career links land on Jobs instead.
  useEffect(() => { if (route.view === 'career' && !site.resume) go({ view: 'jobs' }, true); }, [route.view, site.resume, go]);
  // invited: who we rang for this call (the room says "Calling …" while it waits).
  const [call, setCall] = useState<{ roomId: string; invited?: string } | null>(null);
  // Only request camera/mic on the Meet or call screens — never on sign-in or the feed.
  const media = useLocalMedia(route.view === 'meet' || call !== null);
  const [notice, setNotice] = useState<string | null>(null);
  const [incoming, setIncoming] = useState<{ from: string; fromName: string; roomId: string; joined?: boolean } | null>(null);
  const callRef = useRef(call);
  callRef.current = call;
  const [callToast, setCallToast] = useState<string | null>(null);

  const flash = useCallback((msg: string) => {
    setCallToast(msg);
    window.setTimeout(() => setCallToast((m) => (m === msg ? null : m)), 4000);
  }, []);

  useEffect(() => {
    if (location.pathname === '/login' || location.pathname === '/register') go({ view: 'feed' }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Browser Back during a call leaves it.
  useEffect(() => {
    const onPop = () => setCall(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Browser tab title for every signed-in screen (a job page sets its own).
  useEffect(() => {
    if (route.view === 'jobs' && route.job && !call) return; // JobsView titles the job
    document.title = `${call ? 'In a call' : VIEW_TITLES[route.view]} | huddlex`;
  }, [route, call]);

  const join = useCallback((roomId: string, invited?: string) => {
    go({ view: 'meet', room: roomId });
    setNotice(null);
    setCall({ roomId, invited });
  }, [go]);

  // Who rang us recently (userId → their room), so calling them back joins
  // their room instead of opening a second one.
  const recentInvites = useRef(new Map<string, { roomId: string; at: number }>());
  const INVITE_FRESH_MS = 60_000;

  // Start a 1:1 call: confirm first, ring the person (live), drop a call message
  // + notification in case they missed the ring, then enter the room to wait.
  const callUser = useCallback(async (userId: string, name: string) => {
    const who = name || 'this member';
    const theirs = recentInvites.current.get(userId);
    if (theirs && Date.now() - theirs.at < INVITE_FRESH_MS) {
      // They are already calling us: join their room.
      recentInvites.current.delete(userId);
      setIncoming((cur) => (cur && cur.from === userId ? null : cur));
      join(theirs.roomId);
      return;
    }
    const ok = await confirmDialog({
      title: `Video call ${who}?`,
      message: `We'll ring ${who} and open a call room for you both. They also get a message in case they miss the ring.`,
      confirmLabel: 'Start call',
    });
    if (!ok) return;
    const roomId = generateRoomId();
    presence.send({ type: 'invite', to: userId, roomId });
    void api.startCall(userId, roomId).catch(() => {});
    flash(`Calling ${name || 'them'}…`);
    join(roomId, name || 'them');
  }, [presence, api, join, flash]);

  // Live call signalling over the presence channel.
  useEffect(() => {
    const subs = [
      presence.subscribe('incoming-call', (m: PresenceMessage) => {
        if (callRef.current?.roomId === m.roomId) return; // already in that call
        recentInvites.current.set(String(m.from), { roomId: String(m.roomId), at: Date.now() });
        // joined: they walked into a call you're part of (a mentor session, or one you were rung into).
        setIncoming({ from: String(m.from), fromName: String(m.fromName ?? ''), roomId: String(m.roomId), joined: m.joined === true });
      }),
      presence.subscribe('call-cancelled', (m: PresenceMessage) => {
        for (const [from, inv] of recentInvites.current) if (inv.roomId === m.roomId) recentInvites.current.delete(from);
        setIncoming((cur) => (cur && cur.roomId === m.roomId ? null : cur));
      }),
      presence.subscribe('call-declined', (m: PresenceMessage) => flash(`${String(m.fromName || 'They')} declined the call`)),
      presence.subscribe('invite-status', (m: PresenceMessage) => {
        if (m.delivered === false) flash('They are offline right now.');
      }),
    ];
    return () => subs.forEach((u) => u());
  }, [presence, flash]);

  // Ring tone + auto-dismiss while a call is incoming.
  useEffect(() => {
    if (!incoming) return;
    const AC = window.AudioContext;
    let ctx: AudioContext | null = null;
    let beeper: number | undefined;
    if (AC) {
      try {
        ctx = new AC();
        const beep = () => {
          if (!ctx) return;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 480;
          osc.connect(gain);
          gain.connect(ctx.destination);
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.05);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.6);
          osc.start();
          osc.stop(ctx.currentTime + 0.6);
        };
        beep();
        beeper = window.setInterval(beep, 2500);
      } catch {
        /* audio blocked until a user gesture — show the prompt silently */
      }
    }
    const missed = window.setTimeout(() => setIncoming(null), 35000);
    return () => {
      if (beeper) clearInterval(beeper);
      clearTimeout(missed);
      if (ctx) ctx.close().catch(() => {});
    };
  }, [incoming]);

  const acceptIncoming = useCallback(() => {
    setIncoming((cur) => {
      if (cur) join(cur.roomId);
      return null;
    });
  }, [join]);
  const declineIncoming = useCallback(() => {
    setIncoming((cur) => {
      if (cur) {
        recentInvites.current.delete(cur.from);
        presence.send({ type: 'invite-decline', to: cur.from, roomId: cur.roomId });
      }
      return null;
    });
  }, [presence]);

  const leave = useCallback(
    (reason?: string, code?: string) => {
      setCall(null);
      if (code === 'unauthorized') logout('Your session expired. Please sign in again.');
      else setNotice(reason ?? 'You left the meeting.');
    },
    [logout],
  );

  if (!user || !token) return null;
  const screen = call ? (
    media.ready ? (
      <CallRoom roomId={call.roomId} invited={call.invited} auth={{ token, name: user.name, userId: user.id }} media={media} onLeave={leave} />
    ) : (
      <div className="call-preparing" role="status">
        <div className="call-preparing__spinner" aria-hidden="true" />
        <p>Setting up your camera and mic…</p>
        <small>Allow access when your browser asks.</small>
      </div>
    )
  ) : route.view === 'admin' && isSuperAdmin(user.role) ? (
    <AdminApp exit={() => go({ view: 'feed' })} />
  ) : route.view === 'recruiter' && isRecruiter(user.role) ? (
    <RecruiterApp exit={() => go({ view: 'feed' })} />
  ) : route.view === 'career' && site.resume ? (
    <CareerApp exit={() => go({ view: 'feed' })} openProfile={() => go({ view: 'profile' })} openMentors={() => go({ view: 'mentors' })} />
  ) : (
    <Shell user={user} media={media} route={route} go={go} notice={notice} onJoin={join} />
  );
  const content = <Suspense fallback={<PageLoading />}>{screen}</Suspense>;
  return (
    <CallingContext.Provider value={{ callUser, joinRoom: join }}>
      {/* One shared profile for every signed-in screen (Profile, Jobs, Resume, Feed…). */}
      <ProfileProvider>{content}</ProfileProvider>
      {callToast && <div className="call-toast" role="status">{callToast}</div>}
      {incoming && <IncomingCallModal fromName={incoming.fromName} fromId={incoming.from} joined={incoming.joined} onAccept={acceptIncoming} onDecline={declineIncoming} />}
    </CallingContext.Provider>
  );
}
