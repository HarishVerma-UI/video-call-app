import { isStaff, isSuperAdmin, normalizeRoomId, type AuthUser } from '@vca/shared';
import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/AuthContext';
import type { LocalMedia } from '../hooks/useLocalMedia';
import { HuddleLogo } from './Brand';
import { BriefcaseIcon, ChatIcon, LogsIcon, SearchIcon, ShieldIcon, SignOutIcon, SparkIcon, TalentIcon, UserIcon, VideoIcon } from './Icons';
import { ModeToggle } from './ModeToggle';
import { ProfileAvatar } from './social/common';
import { NotificationBell } from './NotificationBell';
import { useProfile } from '../profile/ProfileContext';
import { useSiteSettings } from '../siteSettings';
import { lazyPage, PageLoading } from '../lazyPage';

// Each screen downloads the first time it is opened.
const AdminView = lazyPage(() => import('./AdminView').then((m) => m.AdminView));
const RecruiterDashboard = lazyPage(() => import('./RecruiterDashboard').then((m) => m.RecruiterDashboard));
const CallsView = lazyPage(() => import('./CallsView').then((m) => m.CallsView));
const ChatView = lazyPage(() => import('./ChatView').then((m) => m.ChatView));
const JobsView = lazyPage(() => import('./JobsView').then((m) => m.JobsView));
const LogsView = lazyPage(() => import('./LogsView').then((m) => m.LogsView));
const MeetView = lazyPage(() => import('./MeetView').then((m) => m.MeetView));
const ProfileView = lazyPage(() => import('./ProfileView').then((m) => m.ProfileView));
const FeedView = lazyPage(() => import('./social/FeedView').then((m) => m.FeedView));
const MessagesView = lazyPage(() => import('./social/MessagesView').then((m) => m.MessagesView));
const NetworkView = lazyPage(() => import('./social/NetworkView').then((m) => m.NetworkView));
const PersonView = lazyPage(() => import('./social/PersonView').then((m) => m.PersonView));
const MentorsView = lazyPage(() => import('./mentors/MentorsView').then((m) => m.MentorsView));

const SEARCH_PAGES = ['feed', 'jobs', 'network', 'mentors', 'messages'] as const;
type SearchPage = typeof SEARCH_PAGES[number];

export type Route =
  | { view: 'feed' }
  | { view: 'network' }
  | { view: 'messages'; user: string }
  | { view: 'person'; id: string }
  | { view: 'meet'; room: string }
  | { view: 'chat'; room: string }
  | { view: 'jobs'; job?: string }
  | { view: 'calls' }
  | { view: 'profile'; section?: 'basics' | 'privacy' }
  | { view: 'career'; section?: 'expert' | 'builder'; query?: string }
  | { view: 'mentors'; studio?: boolean }
  | { view: 'admin' }
  | { view: 'recruiter' }
  | { view: 'logs' }
  | { view: 'not-found' };

export function parseRoute(path = location.pathname): Route {
  const seg = path.split('/').filter(Boolean).map(decodeURIComponent);
  if (seg[0] === 'r') return { view: 'meet', room: normalizeRoomId(seg[1] ?? '') ?? '' };
  if (seg[0] === 'meet') return { view: 'meet', room: '' };
  if (seg[0] === 'chat') return { view: 'chat', room: normalizeRoomId(seg[1] ?? '') ?? '' };
  if (seg[0] === 'jobs') return seg[1] ? { view: 'jobs', job: seg[1] } : { view: 'jobs' };
  if (seg[0] === 'calls') return { view: 'calls' };
  if (seg[0] === 'profile') return seg[1] === 'basics' || seg[1] === 'privacy' ? { view: 'profile', section: seg[1] } : { view: 'profile' };
  if (seg[0] === 'career') return { view: 'career' };
  if (seg[0] === 'mentors') return { view: 'mentors' };
  if (seg[0] === 'mentor') return { view: 'mentors', studio: true }; // /mentor/studio
  if (seg[0] === 'admin') return { view: 'admin' };
  if (seg[0] === 'recruiter') return { view: 'recruiter' };
  if (seg[0] === 'logs') return { view: 'logs' };
  if (seg[0] === 'network') return { view: 'network' };
  if (seg[0] === 'messages') return { view: 'messages', user: seg[1] ?? '' };
  if (seg[0] === 'u') return { view: 'person', id: seg[1] ?? '' };
  if (seg.length === 0) return { view: 'feed' };
  return { view: 'not-found' };
}

export function routePath(r: Route): string {
  if (r.view === 'feed') return '/';
  if (r.view === 'meet') return r.room ? `/r/${encodeURIComponent(r.room)}` : '/meet';
  if (r.view === 'chat') return r.room ? `/chat/${encodeURIComponent(r.room)}` : '/chat';
  if (r.view === 'messages') return r.user ? `/messages/${encodeURIComponent(r.user)}` : '/messages';
  if (r.view === 'person') return `/u/${encodeURIComponent(r.id)}`;
  if (r.view === 'jobs') return r.job ? `/jobs/${encodeURIComponent(r.job)}` : '/jobs';
  if (r.view === 'career') return (r.section ? `/career/${r.section}` : '/career') + (r.query ? `?${r.query}` : '');
  if (r.view === 'profile') return r.section ? `/profile/${r.section}` : '/profile';
  if (r.view === 'mentors') return r.studio ? '/mentor/studio' : '/mentors';
  if (r.view === 'not-found') return location.pathname;
  return `/${r.view}`;
}

function readRoute(): Route {
  const path = location.pathname.replace(/\/+$/, '') || '/';
  if (path === '/people') {
    history.replaceState(null, '', '/');
    return { view: 'feed' };
  }
  // Career keeps its sub-path (/career/expert…): the Resume page reads its section from it.
  if (/^\/(admin|recruiter)\//.test(path)) {
    const root = path.startsWith('/admin/') ? '/admin' : '/recruiter';
    history.replaceState(null, '', root);
    return root === '/admin' ? { view: 'admin' } : { view: 'recruiter' };
  }
  return parseRoute();
}

/** Tiny router: the URL is the source of truth, Back/Forward work. */
export function useRoute(): [Route, (r: Route, replace?: boolean) => void] {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (r: Route, replace = false) => {
    const path = routePath(r);
    if (path !== location.pathname) history[replace ? 'replaceState' : 'pushState'](null, '', path);
    setRoute(r);
  };
  return [route, go];
}

// People + Feed are merged into the Home feed. Network and Messages live in the
// top bar (with the request badge), so they aren't repeated in the rail.
const RAIL: { view: Route['view']; label: 'home' | 'jobs' | 'career' | 'mentors' | 'meet'; icon: ReactNode; testId: string }[] = [
  { view: 'feed', label: 'home', icon: <SparkIcon />, testId: 'rail-feed' },
  { view: 'jobs', label: 'jobs', icon: <BriefcaseIcon />, testId: 'rail-jobs' },
  { view: 'career', label: 'career', icon: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M9 13h6M9 17h4" /></svg>
  ), testId: 'rail-career' },
  { view: 'mentors', label: 'mentors', icon: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10 12 5 2 10l10 5 10-5Z" /><path d="M6 12v5c3 2 9 2 12 0v-5" /><path d="M22 10v6" /></svg>
  ), testId: 'rail-mentors' },
  { view: 'meet', label: 'meet', icon: <VideoIcon />, testId: 'rail-meet' },
];

interface Props {
  user: AuthUser;
  media: LocalMedia;
  route: Route;
  go: (r: Route, replace?: boolean) => void;
  notice: string | null;
  onJoin: (roomId: string) => void;
}

export function Shell({ user, media, route, go, notice, onJoin }: Props) {
  const { api, photoUrl, logout } = useAuth();
  const { profile } = useProfile();
  const site = useSiteSettings();
  const { t } = useTranslation();
  // The top search bar searches the page you are on; each page keeps its own text.
  const [searches, setSearches] = useState<Partial<Record<SearchPage, string>>>({});
  const [pendingReqs, setPendingReqs] = useState(0);
  const [composeRoleSignal, setComposeRoleSignal] = useState(0);
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(() => new Set());
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) setAccountMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (route.view === 'admin' && !isSuperAdmin(user.role)) {
      go(isStaff(user.role) ? { view: 'recruiter' } : { view: 'feed' }, true);
    } else if (route.view === 'recruiter') {
      if (isSuperAdmin(user.role)) go({ view: 'admin' }, true);
      else if (!isStaff(user.role)) go({ view: 'feed' }, true);
    }
  }, [route.view, user.role, go]);

  const loadRequests = useCallback(() => {
    api.listRequests().then(({ requests }) => setPendingReqs(requests.length)).catch(() => {});
  }, [api]);
  useEffect(() => {
    loadRequests();
    const t = setInterval(loadRequests, 30000);
    // Network page accepted or declined a request: update the badge now.
    window.addEventListener('huddle:requests-changed', loadRequests);
    return () => { clearInterval(t); window.removeEventListener('huddle:requests-changed', loadRequests); };
  }, [loadRequests]);
  // Refresh the badge whenever the user visits the network page (where requests are actioned).
  useEffect(() => {
    if (route.view === 'network') loadRequests();
  }, [route.view, loadRequests]);

  const searchPage: SearchPage | null =
    route.view === 'mentors' ? (route.studio ? null : 'mentors')
    : (SEARCH_PAGES as readonly string[]).includes(route.view) ? route.view as SearchPage : null;
  const search = searchPage ? searches[searchPage] ?? '' : '';
  const setSearchFor = useCallback((page: SearchPage) => (v: string) => setSearches((cur) => (cur[page] === v ? cur : { ...cur, [page]: v })), []);
  const onSearch = (v: string) => { if (searchPage) setSearchFor(searchPage)(v); };
  const searchHint = searchPage === 'jobs' ? t('top.searchJobs') : searchPage === 'network' ? t('top.searchNetwork')
    : searchPage === 'mentors' ? t('top.searchMentors') : searchPage === 'messages' ? t('top.searchMessages') : t('top.searchPlaceholder');

  const open = (view: Route['view']) => {
    if (view === 'meet') go({ view: 'meet', room: '' });
    else if (view === 'chat') go({ view: 'chat', room: '' });
    else if (view === 'messages') go({ view: 'messages', user: '' });
    else if (view === 'person') return;
    // Mentors land in their Mentor Studio; everyone else in the directory.
    else if (view === 'mentors') go({ view: 'mentors', studio: !!profile?.mentor });
    else go({ view });
  };

  const startRolePost = () => {
    if (route.view !== 'feed') go({ view: 'feed' });
    setComposeRoleSignal((signal) => signal + 1);
  };

  const toggleSavedPost = useCallback((id: string) => {
    setSavedPostIds((saved) => {
      const next = new Set(saved);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  return (
    <div className="app" data-view={route.view}>
      <header className="titlebar">
        <a
          className="titlebar__logo"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            open('feed');
          }}
        >
          <HuddleLogo />
          {route.view === 'feed' && <span className="titlebar__home-tag">Home</span>}
        </a>
        {searchPage ? <form className="titlebar__search" onSubmit={(e) => e.preventDefault()} role="search" data-page={searchPage}>
          <SearchIcon width={16} height={16} />
          <input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={searchHint}
            aria-label={searchHint}
            spellCheck={false}
            data-testid="global-search"
          />
          {search && (
            <button type="button" className="titlebar__search-clear" onClick={() => onSearch('')} aria-label={t('top.clearSearch')}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          )}
        </form> : <div className="titlebar__search-spacer" aria-hidden />}
        <div className="titlebar__end">
          {route.view === 'feed' && isStaff(user.role) && (
            // Posting roles is for recruiters; job seekers never see it.
            <button className="titlebar__action titlebar__action--primary" onClick={startRolePost} aria-label={t('top.postRole')} data-testid="top-post-role">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              <span>{t('top.postRole')}</span>
            </button>
          )}
          <NotificationBell onOpenPost={() => go({ view: 'feed' })} onJoinCall={onJoin} onOpenApplications={() => go({ view: 'jobs' })} onOpenMentors={() => go({ view: 'mentors', studio: !!profile?.mentor })} />
          <button className="titlebar__icon" onClick={() => go({ view: 'messages', user: '' })} aria-label={t('top.messages')} title={t('top.messages')} data-testid="top-messages">
            <ChatIcon width={20} height={20} />
          </button>
          <button className="titlebar__icon" onClick={() => go({ view: 'network' })} aria-label={pendingReqs > 0 ? t('top.requestsPending', { count: pendingReqs }) : t('top.requests')} title={t('top.requests')} data-testid="top-requests">
            <UserIcon width={20} height={20} />
            {pendingReqs > 0 && <span className="titlebar__badge">{pendingReqs > 9 ? '9+' : pendingReqs}</span>}
          </button>
          <ModeToggle />
          <div className="titlebar__account" ref={accountMenuRef}>
            <button className="titlebar__me" type="button" onClick={() => setAccountMenuOpen((open) => !open)} data-testid="open-profile" aria-label={t('top.accountMenu')} aria-haspopup="menu" aria-expanded={accountMenuOpen} title={user.name}>
              <ProfileAvatar profile={{ userId: user.id, name: user.name, photoUrl }} size={32} />
              <i className="presence" />
            </button>
            {accountMenuOpen && (
              <div className="titlebar__account-menu" role="menu" aria-label="Account options">
                <div className="titlebar__account-identity">
                  <strong>{user.name}</strong>
                  <span>{user.email}</span>
                </div>
                <button type="button" role="menuitem" onClick={() => { setAccountMenuOpen(false); go({ view: 'profile' }); }}>
                  <UserIcon width={17} height={17} />
                  {t('top.profileSettings')}
                </button>
                <button type="button" role="menuitem" onClick={() => logout()} data-testid="account-sign-out">
                  <SignOutIcon width={17} height={17} />
                  {t('top.signOut')}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <nav className="rail" aria-label={t('nav.sections')}>
        {RAIL.filter((item) => item.view !== 'career' || site.resume).map((item) => (
          <button
            key={item.view}
            className={`rail__item${route.view === item.view ? ' is-on' : ''}`}
            onClick={() => open(item.view)}
            aria-current={route.view === item.view ? 'page' : undefined}
            data-testid={item.testId}
          >
            {item.icon}
            <span>{t(`nav.${item.label}`)}</span>
          </button>
        ))}
        {isStaff(user.role) && (
          <button
            className={`rail__item${route.view === 'admin' || route.view === 'recruiter' ? ' is-on' : ''}`}
            onClick={() => isSuperAdmin(user.role) ? go({ view: 'admin' }) : go({ view: 'recruiter' })}
            aria-current={route.view === 'admin' || route.view === 'recruiter' ? 'page' : undefined}
            data-testid="rail-admin"
          >
            {isSuperAdmin(user.role) ? <ShieldIcon /> : <TalentIcon />}
            <span>{isSuperAdmin(user.role) ? t('nav.admin') : t('nav.recruiter')}</span>
          </button>
        )}
        {isSuperAdmin(user.role) && (
          <button
            className={`rail__item${route.view === 'logs' ? ' is-on' : ''}`}
            onClick={() => go({ view: 'logs' })}
            aria-current={route.view === 'logs' ? 'page' : undefined}
            data-testid="rail-logs"
          >
            <LogsIcon />
            <span>{t('nav.logs')}</span>
          </button>
        )}
        <button
          className={`rail__item rail__item--me${route.view === 'profile' ? ' is-on' : ''}`}
          onClick={() => go({ view: 'profile' })}
          aria-current={route.view === 'profile' ? 'page' : undefined}
          data-testid="rail-profile"
        >
          <ProfileAvatar profile={{ userId: user.id, name: user.name, photoUrl }} size={26} />
          <span>{t('nav.profile')}</span>
        </button>
      </nav>

      <div className="workspace">
        <Suspense fallback={<PageLoading />}>
          {route.view === 'meet' && (
            <MeetView
              user={user}
              media={media}
              room={route.room}
              setRoom={(room) => go({ view: 'meet', room }, true)}
              notice={notice}
              onJoin={onJoin}
              openChat={(room) => go({ view: 'chat', room })}
            />
          )}
          {route.view === 'chat' && <ChatView user={user} room={route.room} openRoom={(room) => go({ view: 'chat', room })} onJoin={onJoin} />}
          {route.view === 'calls' && <CallsView onJoin={onJoin} openChat={(room) => go({ view: 'chat', room })} />}
          {route.view === 'profile' && <ProfileView key={route.section ?? 'account'} initialTab={route.section} onPreviewPublicProfile={() => go({ view: 'person', id: user.id })} onOpenCareerStudio={site.resume ? () => go({ view: 'career' }) : undefined} onEditCv={site.resume ? () => go({ view: 'career', section: 'builder', query: 'from=master' }) : undefined} />}
          {route.view === 'admin' && isSuperAdmin(user.role) && <AdminView />}
          {route.view === 'recruiter' && isStaff(user.role) && !isSuperAdmin(user.role) && <RecruiterDashboard />}
          {route.view === 'logs' && <LogsView />}
          {route.view === 'mentors' && (
            <MentorsView
              studio={!!route.studio}
              openStudio={() => go({ view: 'mentors', studio: true })}
              openDirectory={(replace) => go({ view: 'mentors' }, replace)}
              openProfile={() => go({ view: 'profile', section: 'basics' })}
              query={searches.mentors ?? ''}
              onQueryChange={setSearchFor('mentors')}
            />
          )}
          {route.view === 'jobs' && (
            <JobsView
              jobId={route.job}
              onJobChange={(id) => go(id ? { view: 'jobs', job: id } : { view: 'jobs' })}
              openUser={(id) => go({ view: 'person', id })}
              openCvExperts={() => go({ view: 'mentors' })}
              openTailor={(jobId) => go({ view: 'career', section: 'builder', query: `tailor=${encodeURIComponent(jobId)}` })}
              openProfile={() => go({ view: 'profile', section: 'basics' })}
              query={searches.jobs ?? ''}
              onQueryChange={setSearchFor('jobs')}
            />
          )}
          {route.view === 'feed' && <FeedView openUser={(id) => go({ view: 'person', id })} openMeet={() => go({ view: 'meet', room: '' })} openJobs={() => go({ view: 'jobs' })} openCareer={site.resume ? () => go({ view: 'career' }) : () => go({ view: 'profile' })} resumeOn={site.resume} openExpert={() => go({ view: 'mentors' })} openProfile={() => go({ view: 'profile' })} openNetwork={() => go({ view: 'network' })} composeRoleSignal={composeRoleSignal} savedPostIds={savedPostIds} onToggleSavedPost={toggleSavedPost} query={searches.feed ?? ''} onQueryChange={setSearchFor('feed')} />}
          {route.view === 'network' && <NetworkView openUser={(id) => go({ view: 'person', id })} openMessages={(id) => go({ view: 'messages', user: id })} query={searches.network ?? ''} onQueryChange={setSearchFor('network')} />}
          {route.view === 'messages' && <MessagesView key={route.user} initialUser={route.user || undefined} query={searches.messages ?? ''} onQueryChange={setSearchFor('messages')} />}
          {route.view === 'person' && (
            <PersonView
              key={route.id}
              userId={route.id}
              openMessages={(id) => go({ view: 'messages', user: id })}
              back={() => go({ view: 'feed' })}
            />
          )}
          {route.view === 'not-found' && (
            <section className="page" aria-label="Page not found" style={{ textAlign: 'center', paddingTop: '4rem' }}>
              <h1 style={{ fontSize: '3rem', marginBottom: '0.5rem' }}>404</h1>
              <p style={{ marginBottom: '1.5rem', color: 'var(--muted)' }}>Page not found. The page you are looking for does not exist.</p>
              <button className="btn btn--primary" onClick={() => go({ view: 'feed' })}>Back to Feed</button>
            </section>
          )}
        </Suspense>
      </div>
    </div>
  );
}
