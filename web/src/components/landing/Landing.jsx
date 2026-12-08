// Huddle public landing site (/, /for-job-seekers, /for-recruiters, /public-cv-link).
// Content and design come from the marketing prototype; wired into the app:
//   • each page is a real URL (crawlable links, back/forward work, per-page SEO meta)
//   • "Sign in" → /login, sign-up CTAs and the Get started form → /register (prefilled)
//   • prerendered to static HTML at build time (see vite.config.ts) for search engines
// Styling: Tailwind utilities scoped to this file (landing.css), root class "hl".
import { useState, useEffect } from 'react';
import { applyRouteMeta, pathForRoute, routeFromPath } from './routes';
import { HuddleLogo } from '../Brand';
import { TOPIC_PAGES, TopicPage } from './TopicPages';
import { EcosystemHome, FAQ_ITEMS, scrollToId } from './EcosystemHome';
import { SiteHeader } from './SiteHeader';
import { setMode, useMode } from '../../theme';
import './landing.css';

// ============================================================================
// SELF-CONTAINED SVG ICON FACTORY (Zero external dependency friction)
// ============================================================================
const createIcon = (paths, viewBox = '0 0 24 24') => {
  return function IconComponent({ className = 'w-4 h-4', ...props }) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={viewBox}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
        {...props}
      >
        {paths}
      </svg>
    );
  };
};

const Radar = createIcon(
  <>
    <path d="M19.07 4.93A10 10 0 0 0 6.99 3.34" />
    <path d="M4 6h.01" />
    <path d="M2.29 9.62A10 10 0 1 0 21.31 8.35" />
    <path d="M16.24 7.76A6 6 0 1 0 8.23 16.67" />
    <path d="M12 18h.01" />
    <path d="M17.99 11.66A6 6 0 0 1 15.77 16.67" />
    <circle cx="12" cy="12" r="2" />
    <path d="m13.41 10.59 5.66-5.66" />
  </>
);
const CheckCircle2 = createIcon(
  <>
    <circle cx="12" cy="12" r="10" />
    <path d="m9 12 2 2 4-4" />
  </>
);
const UploadCloud = createIcon(
  <>
    <path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" />
    <path d="M12 12v9" />
    <path d="m16 16-4-4-4 4" />
  </>
);
const ArrowUpRight = createIcon(
  <>
    <path d="M7 17 17 7" />
    <path d="M7 7h10v10" />
  </>
);
const ArrowRight = createIcon(
  <>
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </>
);
const Video = createIcon(
  <>
    <path d="m22 8-6 4 6 4V8Z" />
    <rect width="14" height="12" x="2" y="6" rx="2" ry="2" />
  </>
);
const Mic = createIcon(
  <>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </>
);
const MicOff = createIcon(
  <>
    <line x1="2" x2="22" y1="2" y2="22" />
    <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
    <path d="M5 10v2a7 7 0 0 0 12 5" />
    <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
    <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
    <line x1="12" x2="12" y1="19" y2="22" />
  </>
);
const PhoneCall = createIcon(
  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
);

// ============================================================================
// CONSTANTS & FACTUAL PRODUCT DATA (Strictly grounded in Huddle spec)
// ============================================================================
const APP_URL = '/login';
const RECRUITER_LOGIN_URL = '/login?as=recruiter';

const JOB_SEEKER_STEPS = [
  {
    num: '01',
    title: 'Upload or build with AI',
    desc: 'Drop a PDF, DOC, DOCX, or TXT, or answer 3 quick questions in chat. Huddle fills your profile automatically and never overwrites anything you typed yourself.',
    icon: UploadCloud,
  },
  {
    num: '02',
    title: 'See your ATS score and fix gaps',
    desc: 'Watch your 0–100 ATS score update live as you tap missing keyword chips. No guesswork before you apply.',
    icon: Radar,
  },
  {
    num: '03',
    title: 'Apply with a ready profile',
    desc: 'Once your profile reaches 70% readiness with a CV attached, apply in one click. Talent Partners receive a clean, structured profile.',
    icon: CheckCircle2,
  },
  {
    num: '04',
    title: 'Get a video call from the talent partner',
    desc: 'Talk face to face inside Huddle right in your browser, no downloads, no external meeting links to copy, works on phones.',
    icon: Video,
  },
];

const CV_TEMPLATES_10 = [
  '1. Clean Modern ATS',
  '2. Executive One-Page',
  '3. Technical Stack Grid',
  '4. Fresher & Graduate',
  '5. Clinical & Healthcare',
  '6. Hospitality & Service',
  '7. Sales & Operations',
  '8. Compact Two-Column',
  '9. Classic Serif Formal',
  '10. Minimalist Crisp',
];

// ============================================================================
// MAIN HUDDLE MARKETING & INTERACTIVE PRODUCT WEBSITE
// ============================================================================
export default function HuddleLandingPage({ initialPath = '/' }) {
  // Multi-page / view navigation: 'home' | 'job-seekers' | 'recruiters' | 'public-cv-link'
  // Each view has its own URL (see ./routes.js) so it can be shared, bookmarked and indexed.
  const [activeRoute, setActiveRoute] = useState(() => routeFromPath(initialPath) ?? 'home');
  // Back / forward between landing pages.
  useEffect(() => {
    const onPop = () => setActiveRoute(routeFromPath(window.location.pathname) ?? 'home');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Title, description, canonical and Open Graph follow the visible page.
  useEffect(() => { applyRouteMeta(activeRoute); }, [activeRoute]);
  // One light/dark setting for the whole site (same as the app's toggle).
  const darkMode = useMode() === 'dark';
  const setDarkMode = (on) => setMode(on ? 'dark' : 'light');
  // CV template picker on /public-cv-link.
  const [selectedTemplateIdx, setSelectedTemplateIdx] = useState(0);
  const globalAutoPlay = true;

  // 5. Talent Partner Console Interactive State (/recruiters)
  const [recruiterApplicants, setRecruiterApplicants] = useState([
    {
      id: 'cand-1',
      name: 'Harish Kumar Verma',
      role: 'UI / Front-End Developer & Module Lead',
      ats: 88,
      readiness: 92,
      skills: ['Angular', 'React', 'TypeScript', 'Micro-Frontends'],
      status: 'Shortlisted',
    },
    {
      id: 'cand-2',
      name: 'Priya Nair',
      role: 'Customer Support & BPO Specialist',
      ats: 84,
      readiness: 86,
      skills: ['CSAT', 'First-call resolution', 'CRM tools'],
      status: 'Applicant',
    },
    {
      id: 'cand-3',
      name: 'Rohan Kulkarni',
      role: 'Full-Stack Software Engineer',
      ats: 81,
      readiness: 80,
      skills: ['React', 'Node.js', 'REST APIs'],
      status: 'Applicant',
    },
  ]);
  const [activeCallCandidate, setActiveCallCandidate] = useState(null);
  const [callMuted, setCallMuted] = useState(false);

  const updateCandidateStatus = (id, status) => {
    setRecruiterApplicants((prev) =>
      prev.map((c) => (c.id === id ? { ...c, status } : c))
    );
  };

  // Navigation helper
  const navigateTo = (route, anchorId = null) => {
    const path = pathForRoute(route) + (anchorId ? `#${anchorId}` : '');
    if (typeof window !== 'undefined' && window.location.pathname + window.location.hash !== path) {
      window.history.pushState(null, '', path);
    }
    setActiveRoute(route);
    if (anchorId) {
      setTimeout(() => {
        const el = document.getElementById(anchorId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Shared Theme Surface Classes
  const pageSurface = darkMode
    ? 'bg-slate-950 text-slate-100'
    : 'bg-[#F8FAFC] text-slate-900';
  const cardSurface = darkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-[#E2E8F0] text-slate-900';
  const subtleSurface = darkMode
    ? 'bg-slate-800/70 border-slate-700 text-slate-200'
    : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-700';
  const mutedText = darkMode ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className={`hl ${darkMode ? 'dark' : ''} min-h-screen font-sans antialiased transition-colors ${pageSurface}`}>
      {/* Custom Optical Laser & Auto-Motion Keyframes (Respects prefers-reduced-motion) */}
      <style>{`
        @keyframes huddleLaserScan {
          0% {
            top: 4%;
            opacity: 0;
          }
          15% {
            opacity: 1;
          }
          85% {
            opacity: 1;
          }
          100% {
            top: 92%;
            opacity: 0;
          }
        }
        @keyframes huddlePulseBeam {
          0% {
            transform: translateX(-100%);
            opacity: 0.2;
          }
          50% {
            opacity: 1;
          }
          100% {
            transform: translateX(250%);
            opacity: 0.2;
          }
        }
        @keyframes huddleFloatCard {
          0%, 100% {
            transform: translateY(0px);
          }
          50% {
            transform: translateY(-4px);
          }
        }
        @keyframes huddleOrbitRing {
          0% {
            transform: scale(0.96);
            opacity: 0.55;
          }
          50% {
            transform: scale(1.03);
            opacity: 1;
          }
          100% {
            transform: scale(0.96);
            opacity: 0.55;
          }
        }
        .huddle-laser-beam {
          animation: huddleLaserScan 2.3s cubic-bezier(0.4, 0, 0.2, 1) infinite;
        }
        .huddle-pulse-beam {
          animation: huddlePulseBeam 2.6s linear infinite;
        }
        .huddle-float-subtle {
          animation: huddleFloatCard 3.2s ease-in-out infinite;
        }
        .huddle-orbit-pulse {
          animation: huddleOrbitRing 2.8s ease-in-out infinite;
        }
        .huddle-paused .huddle-laser-beam,
        .huddle-paused .huddle-pulse-beam,
        .huddle-paused .huddle-float-subtle,
        .huddle-paused .huddle-orbit-pulse {
          animation-play-state: paused !important;
        }
        @media (prefers-reduced-motion: reduce) {
          .huddle-laser-beam,
          .huddle-pulse-beam,
          .huddle-float-subtle,
          .huddle-orbit-pulse {
            animation: none !important;
            transform: none !important;
          }
          .huddle-laser-beam {
            top: 48% !important;
            opacity: 0.85 !important;
          }
        }
      `}</style>

      <div className={!globalAutoPlay ? 'huddle-paused' : ''}>
      {/* ======================================================================
          STICKY GLASS HEADER NAVIGATION
         ====================================================================== */}
      <SiteHeader activeRoute={activeRoute} darkMode={darkMode} setDarkMode={setDarkMode}
        goHome={(anchor) => {
          if (anchor === 'jobs') { navigateTo('jobs'); return; }
          if (activeRoute === 'home' && anchor) { scrollToId(anchor); return; }
          navigateTo('home', anchor || null);
        }} />

      {/* HOME (/): the professional growth & hiring ecosystem — see EcosystemHome.jsx */}
      {activeRoute === 'home' && <EcosystemHome openJobs={() => navigateTo('jobs')} />}

      {/* ======================================================================
          ROUTE 2: /job-seekers (EXPANDED JOB SEEKER FEATURES & 10 TEMPLATES)
         ====================================================================== */}
      {activeRoute === 'job-seekers' && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
          <div className={`border rounded-2xl p-6 sm:p-10 space-y-5 ${cardSurface}`}>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF6FF] text-[#1E6BFF] text-xs font-bold">
              For Job Seekers
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Upload once. Build a stronger CV. Apply with confidence.
            </h1>
            <p className={`text-sm sm:text-base max-w-3xl leading-relaxed ${mutedText}`}>
              Huddle reads your PDF, DOC, DOCX, or TXT resume, fills your profile without overwriting anything you typed yourself, scores every job against your skills, and connects you directly with talent partners on browser video calls.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
 href="/register"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <span>Build my CV free</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href={APP_URL}
                className={`inline-flex items-center gap-1.5 px-5 py-3 rounded-2xl border text-xs sm:text-sm font-bold ${cardSurface}`}
              >
                <span>Sign in</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* 10 Templates & PDF/CSV Export Preview */}
          <div className={`border rounded-2xl p-6 space-y-4 ${cardSurface}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold">
                  CV Generator: 10 ATS-Readable Templates
                </h2>
                <p className={`text-xs ${mutedText}`}>
                  Edit any section with live preview, then download as a pixel-accurate ATS PDF or CSV.
                </p>
              </div>
              <span className="text-xs font-bold text-[#1E6BFF]">
                Selected: {CV_TEMPLATES_10[selectedTemplateIdx]}
              </span>
            </div>

            <div className="hl-grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {CV_TEMPLATES_10.map((tpl, i) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setSelectedTemplateIdx(i)}
                  className={`p-3 rounded-xl border text-left text-xs font-bold transition-all cursor-pointer ${
                    selectedTemplateIdx === i
                      ? 'bg-[#1E6BFF] text-white border-[#1E6BFF]'
                      : `${subtleSurface} hover:border-[#1E6BFF]`
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>
          </div>

          {/* Job Seeker 4 Steps */}
          <div className="hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {JOB_SEEKER_STEPS.map((st) => {
              const IconComp = st.icon;
              return (
                <div
                  key={st.num}
                  className={`border rounded-2xl p-5 space-y-3 ${cardSurface}`}
                >
                  <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] text-[#1E6BFF] flex items-center justify-center">
                    <IconComp className="w-5 h-5" />
                  </div>
                  <h3 className="text-sm font-bold">{st.title}</h3>
                  <p className={`text-xs leading-relaxed ${mutedText}`}>{st.desc}</p>
                </div>
              );
            })}
          </div>
        </main>
      )}

      {/* ======================================================================
          ROUTE 3: /recruiters (RECRUITER CONSOLE FUNNEL + 1-CLICK VIDEO CALL)
         ====================================================================== */}
      {activeRoute === 'recruiters' && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
          <div className={`border rounded-2xl p-6 sm:p-10 space-y-5 ${cardSurface}`}>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF6FF] text-[#1E6BFF] text-xs font-bold">
              For Talent Partners &amp; Companies
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              Complete, ATS-scored candidates and instant video calls in one screen.
            </h1>
            <p className={`text-sm sm:text-base max-w-3xl leading-relaxed ${mutedText}`}>
              Post roles in minutes or bulk import via JSON with automatic duplicate filtering. Every candidate clears 70% readiness with a CV attached, and you can talk face to face in the browser without scheduling links.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
 href="/register?role=recruiter"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <span>Start hiring</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href={RECRUITER_LOGIN_URL}
                className={`inline-flex items-center gap-1.5 px-5 py-3 rounded-2xl border text-xs sm:text-sm font-bold ${cardSurface}`}
              >
                <span>Open Talent Partner Console</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Interactive Talent Partner Console & "Talk to candidates in one click" Video Mock-up */}
          <div className="hl-grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hiring Funnel & Shortlist Console (7 Cols) */}
            <div className={`lg:col-span-7 border rounded-2xl p-6 space-y-5 ${cardSurface}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold">
                  Interactive Talent Partner Console Funnel
                </h2>
                <span className="text-xs font-semibold text-[#1E6BFF]">
                  Bulk JSON import ready
                </span>
              </div>

              {/* 4-Stage Hiring Funnel */}
              <div className="hl-grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                <div className={`p-3 rounded-xl border ${subtleSurface}`}>
                  <div className="text-lg font-extrabold">4</div>
                  <div className={`text-[10px] font-bold uppercase ${mutedText}`}>
                    Jobs posted
                  </div>
                </div>
                <div className={`p-3 rounded-xl border ${subtleSurface}`}>
                  <div className="text-lg font-extrabold">
                    {recruiterApplicants.length}
                  </div>
                  <div className={`text-[10px] font-bold uppercase ${mutedText}`}>
                    Applicants
                  </div>
                </div>
                <div className={`p-3 rounded-xl border ${subtleSurface}`}>
                  <div className="text-lg font-extrabold text-[#00A383]">
                    {
                      recruiterApplicants.filter((c) => c.status === 'Shortlisted')
                        .length
                    }
                  </div>
                  <div className={`text-[10px] font-bold uppercase ${mutedText}`}>
                    Shortlisted
                  </div>
                </div>
                <div className={`p-3 rounded-xl border ${subtleSurface}`}>
                  <div className="text-lg font-extrabold text-slate-400">
                    {
                      recruiterApplicants.filter((c) => c.status === 'Not selected')
                        .length
                    }
                  </div>
                  <div className={`text-[10px] font-bold uppercase ${mutedText}`}>
                    Not selected
                  </div>
                </div>
              </div>

              {/* Candidate List with 1-Click Shortlist & Video Call */}
              <div className="space-y-3">
                {recruiterApplicants.map((cand) => (
                  <div
                    key={cand.id}
                    className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${subtleSurface}`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-extrabold">{cand.name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1E6BFF] text-[10px] font-bold">
                          ATS {cand.ats}/100
                        </span>
                        <span className="text-[10px] font-bold text-[#00A383]">
                          {cand.readiness}% profile
                        </span>
                      </div>
                      <div className={`text-xs ${mutedText}`}>
                        {cand.role} • {cand.skills.join(', ')}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCandidateStatus(cand.id, 'Shortlisted')}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                          cand.status === 'Shortlisted'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700'
                        }`}
                      >
                        {cand.status === 'Shortlisted' ? 'Shortlisted' : 'Shortlist'}
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveCallCandidate(cand)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>Video call</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 5 Cols: "Talk to candidates in one click" In-Browser Video Tile */}
            <div className="lg:col-span-5 bg-slate-950 text-white rounded-2xl p-6 space-y-4 border border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-blue-300">
                  Talk to candidates in one click
                </span>
                <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold">
                  In-browser • No downloads
                </span>
              </div>

              <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-extrabold">
                      {activeCallCandidate
                        ? activeCallCandidate.name
                        : 'Harish Kumar Verma'}
                    </div>
                    <div className="text-xs text-slate-400">
                      {activeCallCandidate
                        ? `${activeCallCandidate.role} • ATS ${activeCallCandidate.ats}/100`
                        : 'UI / Front-End Developer • ATS 88/100'}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                    <PhoneCall className="w-3 h-3" />
                    Connected live
                  </span>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">
                  Review the candidate&apos;s synced CV alongside your live video tile. No third-party meeting links to copy, and works on phones too.
                </p>

                <div className="flex items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setCallMuted(!callMuted)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      callMuted ? 'bg-rose-600 text-white' : 'bg-slate-800 text-white'
                    }`}
                  >
                    {callMuted ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    <span>{callMuted ? 'Unmute' : 'Mic active'}</span>
                  </button>
                  <span className="text-[11px] text-slate-400">
                    Click &ldquo;Video call&rdquo; on any candidate card to switch
                  </span>
                </div>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* Topic pages: /cv-builder, /ats-checker, /experts, /mock-interviews, /jobs, /community */}
      {TOPIC_PAGES[activeRoute] && (
        <TopicPage id={activeRoute} cardSurface={cardSurface} subtleSurface={subtleSurface} mutedText={mutedText}
          navigateTo={navigateTo} pathForRoute={pathForRoute} />
      )}

      {/* ======================================================================
          ROUTE 4: /public-cv-link (FULL STEP-BY-STEP PERMANENT LINK GUIDE)
         ====================================================================== */}
      {activeRoute === 'public-cv-link' && (
        <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
          <div className={`border rounded-2xl p-6 sm:p-10 space-y-5 ${cardSurface}`}>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFF6FF] text-[#1E6BFF] text-xs font-bold">
              Permanent Public CV Link
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">
              One link for your CV. Share it anywhere.
            </h1>
            <p className={`text-sm sm:text-base leading-relaxed ${mutedText}`}>
              Stop attaching files. Share a link that always shows your latest CV, on WhatsApp, LinkedIn, email or a visiting card.
            </p>
            <div className="flex flex-wrap gap-3">
              <a
 href="/register"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-xs sm:text-sm font-bold cursor-pointer"
              >
                <span>Create my public CV link</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          </div>

          <div className={`border rounded-2xl p-6 sm:p-8 space-y-5 ${cardSurface}`}>
            <h2 className="text-lg font-extrabold">Step-by-step setup &amp; privacy controls</h2>
            <div className="hl-grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className={`p-4 rounded-2xl border space-y-1.5 ${subtleSurface}`}>
                <div className="font-extrabold text-[#1E6BFF]">Step 1 • Pick a template</div>
                <p className={mutedText}>
                  Choose from 10 ATS-readable templates after uploading your CV, chatting with the AI CV Builder, or typing your details.
                </p>
              </div>
              <div className={`p-4 rounded-2xl border space-y-1.5 ${subtleSurface}`}>
                <div className="font-extrabold text-[#1E6BFF]">Step 2 • Choose your handle</div>
                <p className={mutedText}>
                  Your handle becomes your link: huddlex.io/cv/priya-sharma. Each handle belongs to one member, and contact details stay hidden by default.
                </p>
              </div>
              <div className={`p-4 rounded-2xl border space-y-1.5 ${subtleSurface}`}>
                <div className="font-extrabold text-[#1E6BFF]">Step 3 • Publish &amp; share</div>
                <p className={mutedText}>
                  Click &ldquo;Public link&rdquo; → &ldquo;Publish my CV&rdquo;. Visitors view your CV and download a PDF with zero sign-in required.
                </p>
              </div>
              <div className={`p-4 rounded-2xl border space-y-1.5 ${subtleSurface}`}>
                <div className="font-extrabold text-[#1E6BFF]">Step 4 • Stay in control</div>
                <p className={mutedText}>
                  Edits stay private until you press &ldquo;Update public CV&rdquo;. Turn off the link any time, and rest assured it is never indexed by Google.
                </p>
              </div>
            </div>
          </div>
        </main>
      )}

      {/* ======================================================================
          SECTION 13: FOOTER (Product, For Job Seekers, For Talent Partners, Privacy, Contact, Sign in)
         ====================================================================== */}
      <footer
        className={`border-t py-12 ${
          darkMode
            ? 'border-slate-800 bg-slate-950 text-slate-400'
            : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-600'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
          <div className="hl-grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-6 text-xs">
            <div className="col-span-2 sm:col-span-3 lg:col-span-2 space-y-2">
              <div className={`hl-brandmark hl-brandmark--small ${darkMode ? 'text-white' : 'text-slate-900'}`}>
                <HuddleLogo />
              </div>
              <p className="leading-relaxed max-w-xs">
                Upload once. Get matched. Talk face to face.
              </p>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">Product</div>
              <ul className="space-y-1.5">
                {[['cv-builder', 'AI CV builder'], ['ats-checker', 'ATS resume checker'], ['jobs', 'Jobs'], ['community', 'Community'], ['experts', 'Experts & mentors'], ['mock-interviews', 'Mock interviews']].map(([r, label]) => (
                  <li key={r}>
                    <a href={pathForRoute(r)} onClick={(e) => { e.preventDefault(); navigateTo(r); }} className="hover:text-[#1E6BFF] cursor-pointer">{label}</a>
                  </li>
                ))}
                <li>
                  <a
 href={pathForRoute('community')}
 onClick={(e) => { e.preventDefault(); navigateTo('community'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Community &amp; Feed
                  </a>
                </li>
                <li>
                  <a
 href={pathForRoute('home') + '#journey'}
 onClick={(e) => { e.preventDefault(); navigateTo('home', 'journey'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    How it works
                  </a>
                </li>
                <li>
                  <a
 href={pathForRoute('public-cv-link')}
 onClick={(e) => { e.preventDefault(); navigateTo('public-cv-link'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Public CV link
                  </a>
                </li>
                <li>
                  <a
 href={pathForRoute('home') + '#faq'}
 onClick={(e) => { e.preventDefault(); navigateTo('home', 'faq'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    FAQ
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">
                For Job Seekers
              </div>
              <ul className="space-y-1.5">
                <li>
                  <a
 href={pathForRoute('job-seekers')}
 onClick={(e) => { e.preventDefault(); navigateTo('job-seekers'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    AI CV Builder &amp; ATS
                  </a>
                </li>
                <li>
                  <a
 href="/register"
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Build my CV free
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">
                For Talent Partners
              </div>
              <ul className="space-y-1.5">
                <li>
                  <a
 href={pathForRoute('recruiters')}
 onClick={(e) => { e.preventDefault(); navigateTo('recruiters'); }}
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Talent Partner Console
                  </a>
                </li>
                <li>
                  <a
 href="/register?role=recruiter"
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Start hiring
                  </a>
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="font-bold text-slate-900 dark:text-white">
                Trust &amp; Access
              </div>
              <ul className="space-y-1.5">
                <li>
                  <a
 href="/privacy"
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Privacy
                  </a>
                </li>
                <li>
                  <a
                    href="/terms"
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    Terms
                  </a>
                </li>
                <li>
                  <a
 href="/about"
                    className="hover:text-[#1E6BFF] cursor-pointer"
                  >
                    About Huddle
                  </a>
                </li>
                <li>
                  <a href="mailto:sales@huddlex.io" className="hover:text-[#1E6BFF] cursor-pointer" data-testid="footer-sales-email">
                    sales@huddlex.io
                  </a>
                </li>
                <li>
                  <a
                    href={APP_URL}
                    className="font-bold text-[#1E6BFF] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Sign in</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200/60 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px]">
            <span>© 2026 Huddle</span>
            <span>
              App sign-in:{' '}
              <a
                href={APP_URL}
                className="font-semibold text-[#1E6BFF] hover:underline"
              >
                Sign in to Huddle
              </a>
            </span>
          </div>
        </div>
      </footer>
      </div>
    </div>
  );
}
// For the build-time prerender (FAQ structured data: the home page FAQ).
export { FAQ_ITEMS };
