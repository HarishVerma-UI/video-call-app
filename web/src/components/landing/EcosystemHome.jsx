// Home page (/): "The Professional Growth & Hiring Ecosystem".
//   Hero + 4-participant workspace card → Ecosystem & value matrix → Live Jobs (Quick
//   Apply) → 5-stage / 10-step hiring timeline → Recruitment services → FAQ →
//   Request Talent form (POST /api/public/enquiries → admin Talent Requests).
// Copy describes only what the product does today (no invented metrics or logos).
import { useEffect, useMemo, useRef, useState } from 'react';
import { createApi } from '@vca/shared';
import { API_BASE } from '../../config';
import { NewestJobs } from './LiveJobs';

const Ico = ({ d, className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {[].concat(d).map((p) => <path key={p} d={p} />)}
  </svg>
);
const ARROW = ['M5 12h14', 'm12 5 7 7-7 7'];
const CHECK = ['M20 6 9 17l-5-5'];
const PLUS = ['M12 5v14', 'M5 12h14'];

/** Scroll to a section on this page and keep the URL hash in step. */
export function scrollToId(id) {
  const el = typeof document !== 'undefined' ? document.getElementById(id) : null;
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (window.location.hash !== `#${id}`) window.history.replaceState(null, '', `/#${id}`);
}

/* ---------------- content ---------------- */
export const SERVICES = [
  { id: 'it-recruitment', title: 'IT & Technology Recruitment', text: 'Engineers, data, cloud, QA and product roles, screened on the skills in your job description, not just keywords.', points: ['Skill-based shortlists', 'ATS-scored CVs', 'Video screening in the browser'] },
  { id: 'permanent', title: 'Permanent Recruitment', text: 'Full-time hires from first brief to accepted offer, with one pipeline you can follow at every stage.', points: ['Role brief and sourcing', 'Interview coordination', 'Offer and hire tracking'] },
  { id: 'contract', title: 'Contract & Project Hiring', text: 'Specialists for a fixed project or period, found fast and ready to start.', points: ['Short-notice sourcing', 'Availability checked', 'Clear start dates'] },
  { id: 'sourcing', title: 'Talent Sourcing & Screening', text: 'Keep hiring in-house: we find and pre-screen candidates and hand you a ready shortlist.', points: ['Searches by skill and experience', 'Pre-screen calls', 'Shortlist with CVs'] },
  { id: 'partnership', title: 'Recruitment Partnerships', text: 'Agencies and independent recruiters can work open roles with us and use the Talent Partner console.', points: ['Shared job requirements', 'Candidate pipeline tools', 'Partner onboarding'] },
];

export const FAQ_ITEMS = [
  { who: 'Companies', q: 'How does Request Talent work?', a: 'Send the form at the bottom of this page with the roles you need. Our team reads every request, replies by email to understand the role, and then sources and screens candidates for you. You interview the shortlist on video in your browser.' },
  { who: 'Companies', q: 'What does it cost to send a request?', a: 'Sending a talent request is free. Once we understand the roles, we agree the scope and terms with you before any search starts.' },
  { who: 'Recruiters', q: 'How do I become a talent partner on huddlex?', a: 'Create an account and choose the talent partner option. The huddlex team reviews each request. Once approved you can post jobs, see applicants with their CVs and ATS scores, move them through interview to offer, and call them on video.' },
  { who: 'Mentors', q: 'How do mentor sessions work?', a: 'Mentors choose their tracks (CV, AI coach, frontend or backend) and open time slots. Members book a 30-minute 1:1, which runs in a private browser video room. Both sides get reminders and can rate the session afterwards.' },
  { who: 'Mentors', q: 'Are mentors paid?', a: 'Yes. Huddlex pays mentors for their sessions, and the rate is based on their experience. Tell us about your background when you join and we will confirm your rate before your first session.' },
  { who: 'Job seekers', q: 'Do I need an account to apply for a job?', a: 'No. Use Quick Apply on any job in the Live Jobs section: upload your CV (PDF, DOC or DOCX, up to 5 MB), add your name and email, and send it. An application takes under a minute. An account lets you track applications and tailor your CV for each job.' },
  { who: 'Job seekers', q: 'Is the AI CV builder and ATS checker free?', a: 'Yes. Upload your CV once or write it with AI, see your ATS score and missing keywords against a job description, and tailor it before you apply.' },
  { who: 'Job seekers', q: 'Who can see my CV?', a: 'Only the hiring teams of the jobs you apply to. Your CV is never published unless you turn on a public CV link yourself, and your phone and email stay hidden there unless you choose to show them.' },
  { who: 'Everyone', q: 'Can I delete my data?', a: 'Yes. Members can export or delete their account and all its data from settings at any time. If you applied without an account, email us from the same address and we will remove your application.' },
];

const ROLES = [
  {
    id: 'mentor', label: 'Mentor', tone: 'violet', title: 'Mentor Studio', sub: 'Get paid for 1:1 sessions, based on your experience',
    steps: ['Pick your tracks: CV, AI coach, frontend or backend', 'Open weekly time slots that suit you', 'Accept 1:1 requests and see the mentee’s CV first', 'Meet in a browser video room and get paid for the session'],
    cta: { label: 'Join as a mentor', href: '/register' },
  },
  {
    id: 'recruiter', label: 'Recruiter', tone: 'blue', title: 'Talent Partner console', sub: 'Source, screen and move candidates',
    steps: ['Post a job, or import several at once', 'See applicants with CVs and ATS scores', 'Move them: applied → interview → offer → hired', 'Call candidates on video without leaving the page'],
    cta: { label: 'Become a talent partner', href: '/register?role=recruiter' },
  },
  {
    id: 'seeker', label: 'Job Seeker', tone: 'emerald', title: 'Career studio', sub: 'Build skills, sharpen your CV, apply',
    steps: ['Upload your CV once, or write it with AI', 'Check the ATS match and missing keywords for each job', 'Tailor your CV and apply in one step', 'Book a mentor to practise before the interview'],
    cta: { label: 'Explore live jobs', href: '/jobs' },
  },
  {
    id: 'company', label: 'Company', tone: 'slate', title: 'Hiring request', sub: 'Better-matched, interview-ready talent',
    steps: ['Tell us the roles you need: one short form', 'Our team sources and screens candidates by skill', 'Interview a prepared shortlist on video', 'Make the offer and track it to hired'],
    cta: { label: 'Request Talent', anchor: 'contact' },
  },
];
const TONE = {
  violet: { chip: 'bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300', dot: 'bg-violet-500', ring: 'border-violet-200 dark:border-violet-900' },
  blue: { chip: 'bg-blue-50 text-[#1E6BFF] dark:bg-blue-950 dark:text-blue-300', dot: 'bg-[#1E6BFF]', ring: 'border-blue-200 dark:border-blue-900' },
  emerald: { chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300', dot: 'bg-emerald-500', ring: 'border-emerald-200 dark:border-emerald-900' },
  slate: { chip: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200', dot: 'bg-slate-800 dark:bg-slate-200', ring: 'border-slate-300 dark:border-slate-700' },
};

const ECOSYSTEM = [
  { role: 'Mentor', tag: 'Expertise & readiness', tone: 'violet', line: 'Guides, teaches and helps people grow.', text: 'Experienced practitioners review CVs, coach on skills and run technical mock interviews in 1:1 browser video sessions, and are paid based on their experience.', provides: 'Mentor Studio: tracks, time slots, bookings, mentee CV preview, reminders, ratings and paid sessions', value: 'Earns from their expertise: Huddlex pays mentors per session, with rates based on experience.', cta: { label: 'Join as a mentor', href: '/register' } },
  { role: 'Recruiter', tag: 'Discovery & matching', tone: 'blue', line: 'Connects companies with suitable talent.', text: 'In-house recruiters and independent talent partners post jobs, find skill-aligned candidates and run the shortlist to offer.', provides: 'Job posting, a talent directory, applicants with CVs and ATS scores, pipeline stages and video calls', value: 'Fills roles faster with candidates who have already checked their fit for the job.', cta: { label: 'Become a talent partner', href: '/register?role=recruiter' } },
  { role: 'Job Seeker', tag: 'Growth & opportunity', tone: 'emerald', line: 'Learns, improves and finds opportunities.', text: 'Candidates build a structured CV, check it against real job descriptions, practise with mentors and apply to open roles.', provides: 'Live jobs, a professional profile, AI CV builder, ATS checker, mentor sessions and a community', value: 'Closes skill gaps, sends a CV that fits each job and applies with confidence.', cta: { label: 'Build my CV free', href: '/register' } },
  { role: 'Company', tag: 'Better hiring', tone: 'slate', line: 'Hires better-prepared candidates.', text: 'Hiring teams get candidates who were sourced on skills, improved their CV for the role and practised the interview.', provides: 'Request Talent, recruitment services, shortlists with CVs and browser video interviews', value: 'Spends interview time on prepared candidates and makes stronger hiring decisions.', cta: { label: 'Request Talent', anchor: 'contact' } },
];

const STAGES = [
  { who: 'Company', title: 'Company posts a job', sub: 'Defines the role and requirements', tone: 'slate', steps: [['Define the role', 'Title, skills, experience, salary range and work mode go into one job post or Request Talent brief.'], ['Go live', 'The job appears in Live Jobs and the talent team starts working on it.']] },
  { who: 'Recruiter', title: 'Recruiter finds candidates', sub: 'Shortlists by skills and fit', tone: 'blue', steps: [['Search by skill', 'Recruiters search applicants and the talent directory by skills, experience and profile readiness.'], ['Shortlist', 'Strong matches move to the shortlist, with their CV and ATS score one click away.']] },
  { who: 'Job Seeker', title: 'Job seeker improves', sub: 'AI CV tools and ATS matching', tone: 'emerald', steps: [['Build the CV', 'Candidates upload or write their CV with the AI CV builder.'], ['Match the job', 'The ATS checker shows missing keywords for this job, and the CV is tailored before applying.']] },
  { who: 'Mentor', title: 'Mentor helps prepare', sub: 'Guidance and mock interviews', tone: 'violet', steps: [['Book a mentor', 'Candidates book a 1:1 in the CV, AI coach, frontend or backend track.'], ['Practise', 'A technical mock interview or CV review runs in a private browser video room, with feedback.']] },
  { who: 'Company', title: 'Company interviews & hires', sub: 'A better-prepared final decision', tone: 'slate', steps: [['Interview', 'The hiring team meets prepared candidates on video in the browser, with no installs.'], ['Hire', 'The offer is made and the candidate moves to hired, so everyone sees the outcome.']] },
];

/* ---------------- page ---------------- */
export function EcosystemHome({ openJobs = () => { location.href = '/jobs'; } }) {
  const [prefill, setPrefill] = useState(null); // { service, message } for the contact form
  const goContact = (service, message = '') => { setPrefill({ service, message, at: Date.now() }); scrollToId('contact'); };

  // Arriving at /#jobs, /#services… scroll there once the page has rendered.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 80);
  }, []);

  return (
    <main id="top" data-testid="ecosystem-home">
      <Hero onRequest={() => goContact('it-recruitment')} openJobs={openJobs} />
      <Ecosystem onRequest={() => goContact('it-recruitment')} />
      <div className="border-t border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-950">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <NewestJobs openJobs={openJobs} />
        </div>
      </div>
      <Journey />
      <Services onPick={(id) => goContact(id)} />
      <Faq />
      <Contact prefill={prefill} />
    </main>
  );
}

function SectionHead({ eyebrow, title, text = "", id }) {
  return (
    <div className="mx-auto max-w-3xl text-center">
      <p className="text-xs font-bold uppercase tracking-widest text-[#1E6BFF] dark:text-blue-400">{eyebrow}</p>
      <h2 id={id} className="mt-3 text-3xl sm:text-4xl font-extrabold tracking-tight">{title}</h2>
      {text && <p className="mt-4 text-base leading-7 text-slate-600 dark:text-slate-300">{text}</p>}
    </div>
  );
}

function Anchor({ cta, className, children }) {
  if (cta.anchor) return <a href={`/#${cta.anchor}`} onClick={(e) => { e.preventDefault(); scrollToId(cta.anchor); }} className={className}>{children}</a>;
  return <a href={cta.href} className={className}>{children}</a>;
}

/* ---------- 1. hero ---------- */
function Hero({ onRequest, openJobs }) {
  return (
    <section className="hl-hero relative overflow-hidden border-b border-slate-200/70 dark:border-slate-800" aria-labelledby="hero-title">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_85%_18%,rgba(30,107,255,0.13),transparent_32%),radial-gradient(circle_at_12%_82%,rgba(124,58,237,0.09),transparent_34%)] dark:bg-[radial-gradient(circle_at_85%_18%,rgba(30,107,255,0.22),transparent_34%),radial-gradient(circle_at_12%_82%,rgba(124,58,237,0.16),transparent_34%)]" />
      <div className="hl-hero__in relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20 hl-grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-6">
          <p className="inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white px-4 py-2 text-[11px] font-bold tracking-widest text-[#1E6BFF] shadow-sm dark:border-blue-900/60 dark:bg-slate-900 dark:text-blue-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />THE PROFESSIONAL GROWTH &amp; HIRING ECOSYSTEM
          </p>
          <h1 id="hero-title" className="mt-6 text-4xl sm:text-5xl lg:text-[3.3rem] font-extrabold leading-[1.1] tracking-tight">
            Three people.{' '}
            <span className="bg-gradient-to-r from-[#1E6BFF] to-violet-600 bg-clip-text text-transparent dark:from-blue-400 dark:to-violet-400">One connected ecosystem.</span>{' '}
            Better hiring.
          </h1>
          <p className="hl-hero__lead mt-6 max-w-xl text-lg leading-8 text-slate-600 dark:text-slate-300">
            Huddlex connects mentors, recruiters, and job seekers so companies hire better-prepared talent, backed by AI CV tools, live mock interviews, and connected recruitment workflows.
          </p>
          <div className="hl-hero__ctas mt-8 flex flex-col sm:flex-row gap-3">
            <a href="/#contact" onClick={(e) => { e.preventDefault(); onRequest(); }} data-testid="hero-request-talent"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] px-7 py-4 text-sm font-bold text-white shadow-lg shadow-blue-200/70 dark:shadow-none transition hover:-translate-y-0.5">
              Request Talent <Ico d={ARROW} />
            </a>
            <a href="/jobs" onClick={(e) => { e.preventDefault(); openJobs(); }} data-testid="hero-explore-jobs"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-7 py-4 text-sm font-bold hover:border-[#1E6BFF] hover:text-[#1E6BFF] dark:border-slate-700 dark:bg-slate-900">
              Explore Live Jobs
            </a>
          </div>
          <ul className="hl-hero__pills mt-9 hl-grid grid-cols-2 sm:grid-cols-4 gap-3 border-t border-slate-200/70 pt-6 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-400">
            {[['bg-violet-500', 'Mentors earn'], ['bg-[#1E6BFF]', 'Recruiters place'], ['bg-emerald-500', 'Seekers grow'], ['bg-slate-800 dark:bg-slate-200', 'Companies hire']].map(([c, t]) => (
              <li key={t} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${c}`} />{t}</li>
            ))}
          </ul>
        </div>
        <div className="lg:col-span-6"><Workspace /></div>
      </div>
    </section>
  );
}

/** Interactive 4-participant workspace card (tabs with arrow-key support). */
function Workspace() {
  const [active, setActive] = useState('seeker');
  const tabs = useRef({});
  const role = ROLES.find((r) => r.id === active);
  const t = TONE[role.tone];
  const onKey = (e) => {
    const i = ROLES.findIndex((r) => r.id === active);
    const n = e.key === 'ArrowRight' ? (i + 1) % ROLES.length : e.key === 'ArrowLeft' ? (i - 1 + ROLES.length) % ROLES.length : e.key === 'Home' ? 0 : e.key === 'End' ? ROLES.length - 1 : -1;
    if (n < 0) return;
    e.preventDefault();
    setActive(ROLES[n].id);
    tabs.current[ROLES[n].id]?.focus();
  };
  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-blue-200/50 via-violet-200/40 to-emerald-200/40 blur-2xl dark:from-blue-900/30 dark:via-violet-900/20 dark:to-emerald-900/20" />
      <div className="hl-ws relative rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-7 shadow-[0_15px_50px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900" data-testid="workspace-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <p className="text-sm font-bold">One workspace, four views</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">Pick a participant to see how they work on Huddlex</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />4-way connected
          </span>
        </div>
        <div role="tablist" aria-label="Ecosystem participants" onKeyDown={onKey} className="mt-4 hl-grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-2xl bg-slate-100/80 p-1.5 dark:bg-slate-950">
          {ROLES.map((r) => (
            <button key={r.id} ref={(el) => { tabs.current[r.id] = el; }} type="button" role="tab" id={`tab-${r.id}`} aria-controls={`panel-${r.id}`}
              aria-selected={active === r.id} tabIndex={active === r.id ? 0 : -1} onClick={() => setActive(r.id)}
              className={`rounded-xl px-3 py-2 text-xs font-bold transition ${active === r.id ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'}`}>
              {r.label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`panel-${role.id}`} aria-labelledby={`tab-${role.id}`} className="mt-5" data-testid="workspace-panel">
          <div className="flex items-center gap-3">
            <span className={`inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold ${t.chip}`}>{role.label}</span>
            <div>
              <p className="text-base font-extrabold">{role.title}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{role.sub}</p>
            </div>
          </div>
          <ol className="mt-4 space-y-2">
            {role.steps.map((s, i) => (
              <li key={s} className={`flex items-start gap-3 rounded-xl border bg-slate-50/70 dark:bg-slate-950/60 px-3 py-2.5 text-sm ${t.ring}`}>
                <span className={`mt-0.5 w-5 h-5 shrink-0 rounded-full text-white text-[11px] font-bold flex items-center justify-center ${t.dot} ${role.tone === 'slate' ? 'dark:text-slate-900' : ''}`}>{i + 1}</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">{s}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#0B1430] px-5 py-4 text-white dark:border dark:border-slate-800 dark:bg-slate-950">
          <div>
            <p className="text-xs font-semibold text-blue-300">People. Opportunities. Possibilities.</p>
            <p className="mt-0.5 text-xs text-slate-300">Connected profiles, ATS readiness and browser video rooms.</p>
          </div>
          <Anchor cta={role.cta} className="rounded-lg bg-[#1E6BFF] hover:bg-[#3B82F6] px-3.5 py-2 text-xs font-bold text-white">{role.cta.label} →</Anchor>
        </div>
      </div>
    </div>
  );
}

/* ---------- 2. ecosystem & value matrix ---------- */
function Ecosystem({ onRequest }) {
  return (
    <section id="ecosystem" aria-labelledby="ecosystem-title" className="scroll-mt-20 bg-white dark:bg-slate-950 py-16 sm:py-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHead id="ecosystem-title" eyebrow="The Huddlex ecosystem" title="Four participants. Value that flows both ways."
          text="Every hire depends on the same people: someone who knows the work, someone who finds the talent, someone ready to grow, and a company that needs them. Huddlex connects them in one place." />
        <div className="mt-12 hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {ECOSYSTEM.map((e) => {
            const t = TONE[e.tone];
            return (
              <article key={e.role} className="flex flex-col rounded-3xl border border-slate-200/80 bg-slate-50/70 p-6 transition hover:-translate-y-1 hover:bg-white hover:shadow-[0_15px_50px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900/70 dark:hover:bg-slate-900">
                <span className={`self-start inline-flex px-3 py-1 rounded-full text-[11px] font-bold ${t.chip}`}>{e.tag}</span>
                <h3 className="mt-3 text-xl font-extrabold">{e.role}</h3>
                <p className="mt-1 text-sm font-semibold text-slate-700 dark:text-slate-200">{e.line}</p>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600 dark:text-slate-400">{e.text}</p>
                <Anchor cta={e.cta} className="mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 text-sm font-bold text-[#1E6BFF] dark:text-blue-400 hover:underline">{e.cta.label} →</Anchor>
              </article>
            );
          })}
        </div>

        <div className="mt-10 rounded-3xl bg-[#0B1430] p-7 sm:p-10 text-white dark:border dark:border-slate-800 dark:bg-slate-900 hl-grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-8">
            <p className="inline-flex rounded-full bg-white/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-300">Huddlex brings them together</p>
            <h3 className="mt-4 text-2xl sm:text-3xl font-extrabold">For companies: better-matched, better-prepared candidates.</h3>
            <p className="mt-3 max-w-2xl text-sm sm:text-base leading-7 text-blue-100">Recruiter screening on skills, candidates who tailored their CV for your role, and mentor practice before the interview: a more effective hiring process from brief to offer.</p>
          </div>
          <div className="lg:col-span-4 lg:text-right">
            <a href="/#contact" onClick={(ev) => { ev.preventDefault(); onRequest(); }} className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-[#0B1430] hover:bg-blue-50">Request Talent <Ico d={ARROW} /></a>
          </div>
        </div>

        <div className="mt-14">
          <h3 className="text-center text-2xl sm:text-3xl font-extrabold">How each participant creates value</h3>
          <div className="mt-6 overflow-x-auto rounded-3xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm" data-testid="value-matrix">
              <caption className="sr-only">What Huddlex gives each participant and the value they create</caption>
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/90 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
                  <th scope="col" className="px-5 py-3.5">Participant</th>
                  <th scope="col" className="px-5 py-3.5">What Huddlex provides</th>
                  <th scope="col" className="px-5 py-3.5">Value they create</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {ECOSYSTEM.map((e) => (
                  <tr key={e.role}>
                    <th scope="row" className="px-5 py-4 font-bold whitespace-nowrap"><span className={`inline-block w-2 h-2 rounded-full mr-2 ${TONE[e.tone].dot}`} />{e.role}</th>
                    <td className="px-5 py-4 text-slate-700 dark:text-slate-200">{e.provides}</td>
                    <td className="px-5 py-4 text-slate-600 dark:text-slate-300">{e.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 4. 5-stage / 10-step timeline ---------- */
function Journey() {
  const [stage, setStage] = useState(0);
  const s = STAGES[stage];
  return (
    <section id="journey" aria-labelledby="journey-title" className="scroll-mt-20 border-t border-slate-200/70 bg-slate-50 py-16 sm:py-20 dark:border-slate-800 dark:bg-slate-900/40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHead id="journey-title" eyebrow="The hiring advantage" title="5 stages. 10 steps. One connected hire."
          text="Pick a stage to see who does what, and which part of Huddlex supports them." />
        <ol className="mt-10 hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3" data-testid="journey-stages">
          {STAGES.map((st, i) => (
            <li key={st.title}>
              <button type="button" onClick={() => setStage(i)} aria-pressed={stage === i} aria-controls="journey-panel"
                className={`relative w-full h-full rounded-2xl border p-4 text-left transition ${stage === i ? 'border-[#1E6BFF] bg-white shadow-md dark:bg-slate-900' : 'border-slate-200 bg-white/60 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900/50'}`}>
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1E6BFF] dark:text-blue-400">Stage {i + 1} · Steps {i * 2 + 1}–{i * 2 + 2}</span>
                <span className="mt-1 block text-sm font-bold">{st.title}</span>
                <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{st.sub}</span>
                {i < STAGES.length - 1 && <span aria-hidden="true" className="hidden lg:block absolute top-1/2 -right-2.5 w-2 h-px bg-slate-300 dark:bg-slate-700" />}
              </button>
            </li>
          ))}
        </ol>
        <div id="journey-panel" aria-live="polite" className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex px-3 py-1 rounded-full text-[11px] font-bold ${TONE[s.tone].chip}`}>{s.who}</span>
            <h3 className="text-xl font-extrabold">Stage {stage + 1}: {s.title}</h3>
          </div>
          <ol className="mt-5 hl-grid grid-cols-1 md:grid-cols-2 gap-4" start={stage * 2 + 1}>
            {s.steps.map(([title, text], i) => (
              <li key={title} className="flex gap-3 rounded-2xl bg-slate-50 dark:bg-slate-950/60 p-4">
                <span className="w-8 h-8 shrink-0 rounded-full bg-[#1E6BFF] text-white text-sm font-extrabold flex items-center justify-center">{stage * 2 + i + 1}</span>
                <div><p className="font-bold">{title}</p><p className="mt-1 text-sm leading-6 text-slate-600 dark:text-slate-300">{text}</p></div>
              </li>
            ))}
          </ol>
          <div className="mt-5 flex justify-between text-sm font-bold">
            <button type="button" onClick={() => setStage((x) => Math.max(0, x - 1))} disabled={stage === 0} className="text-[#1E6BFF] disabled:text-slate-300 dark:disabled:text-slate-700">← Previous stage</button>
            <button type="button" onClick={() => setStage((x) => Math.min(STAGES.length - 1, x + 1))} disabled={stage === STAGES.length - 1} className="text-[#1E6BFF] disabled:text-slate-300 dark:disabled:text-slate-700">Next stage →</button>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------- 5. services ---------- */
function Services({ onPick }) {
  return (
    <section id="services" aria-labelledby="services-title" className="scroll-mt-20 border-t border-slate-200/70 bg-white py-16 sm:py-20 dark:border-slate-800 dark:bg-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHead id="services-title" eyebrow="Recruitment services" title="Hiring support that fits how you hire"
          text="Use the Huddlex platform yourself, or let our talent team source and screen for you." />
        <div className="mt-12 hl-grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {SERVICES.map((s) => (
            <article key={s.id} id={`service-${s.id}`} className="scroll-mt-24 flex flex-col rounded-3xl border border-slate-200/80 bg-slate-50/60 p-6 dark:border-slate-800 dark:bg-slate-900/60" data-testid="service-card">
              <h3 className="text-lg font-extrabold">{s.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{s.text}</p>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                {s.points.map((p) => <li key={p} className="flex items-center gap-2"><span className="text-emerald-600"><Ico d={CHECK} /></span>{p}</li>)}
              </ul>
              <button type="button" onClick={() => onPick(s.id)} className="mt-5 self-start inline-flex items-center gap-1.5 text-sm font-bold text-[#1E6BFF] dark:text-blue-400 hover:underline" data-testid={`service-request-${s.id}`}>
                Request this service <Ico d={ARROW} />
              </button>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- 6. FAQ ---------- */
function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 border-t border-slate-200/70 bg-slate-50/70 py-16 sm:py-20 dark:border-slate-800 dark:bg-slate-900/30">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHead id="faq-title" eyebrow="FAQ" title="Questions from companies, recruiters, mentors and candidates" />
        <div className="mt-10 space-y-3">
          {FAQ_ITEMS.map((f, i) => {
            const on = open === i;
            return (
              <div key={f.q} className="rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900">
                <h3>
                  <button type="button" onClick={() => setOpen(on ? -1 : i)} aria-expanded={on} aria-controls={`faq-a-${i}`} id={`faq-q-${i}`}
                    className="w-full flex items-center gap-3 px-5 py-4 text-left">
                    <span className="hidden sm:inline-flex shrink-0 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{f.who}</span>
                    <span className="flex-1 text-sm sm:text-base font-bold">{f.q}</span>
                    <span className={`shrink-0 transition-transform ${on ? 'rotate-45' : ''}`}><Ico d={PLUS} /></span>
                  </button>
                </h3>
                <div id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} hidden={!on} className="px-5 pb-5 text-sm leading-7 text-slate-600 dark:text-slate-300">{f.a}</div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ---------- 7. Request Talent ---------- */
function Contact({ prefill }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const empty = { name: '', email: '', company: '', phone: '', service: 'it-recruitment', roles: '', message: '', website: '' };
  const [f, setF] = useState(empty);
  const [consent, setConsent] = useState(false);
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [formErr, setFormErr] = useState('');
  useEffect(() => {
    if (!prefill) return;
    setSent(false);
    setF((cur) => ({ ...cur, service: prefill.service || cur.service, message: prefill.message || cur.message }));
  }, [prefill]);
  const set = (k) => (e) => { setF((cur) => ({ ...cur, [k]: e.target.value })); setErrs((x) => ({ ...x, [k]: undefined })); };

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (f.name.trim().length < 2) next.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) next.email = 'Enter a valid work email.';
    if (f.company.trim().length < 2) next.company = 'Enter your company name.';
    if (f.phone.trim() && !/^[+()\d\s.-]{6,40}$/.test(f.phone.trim())) next.phone = 'Enter a valid phone number.';
    if (f.message.trim().length < 10) next.message = 'Tell us a little about the roles you need (10+ characters).';
    if (!consent) next.consent = 'Please agree so we can contact you about this request.';
    setErrs(next); setFormErr('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api.submitEnquiry({ ...f, consent });
      setSent(true); setF(empty); setConsent(false);
    } catch (err) {
      if (err?.fields) setErrs(err.fields);
      setFormErr(err?.message || 'Your request could not be sent. Try again.');
    } finally { setBusy(false); }
  };

  const input = (k) => `w-full px-3 py-2.5 rounded-xl border bg-white dark:bg-slate-950 text-sm ${errs[k] ? 'border-rose-400' : 'border-slate-200 dark:border-slate-700'}`;
  const Err = ({ k }) => (errs[k] ? <span className="mt-1 block text-xs text-rose-600">{errs[k]}</span> : null);

  return (
    <section id="contact" aria-labelledby="contact-title" className="scroll-mt-20 border-t border-slate-200/70 bg-white py-16 sm:py-20 dark:border-slate-800 dark:bg-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 hl-grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-5">
          <p className="text-xs font-bold uppercase tracking-widest text-[#1E6BFF] dark:text-blue-400">Contact us · Request Talent</p>
          <h2 id="contact-title" className="mt-3 text-3xl sm:text-4xl font-extrabold tracking-tight">Tell us who you need to hire</h2>
          <p className="mt-4 text-base leading-7 text-slate-600 dark:text-slate-300">Share the roles and we will come back to you by email. Recruiters and mentors who want to partner with us can use this form too.</p>
          <p className="mt-4 text-sm text-slate-600 dark:text-slate-300" data-testid="sales-email">
            Prefer email? Write to <a href="mailto:sales@huddlex.io" className="font-bold text-[#1E6BFF] dark:text-blue-400 hover:underline">sales@huddlex.io</a>
          </p>
          <ol className="mt-8 space-y-4">
            {[['Send your request', 'Roles, skills, location and timing: whatever you know so far.'], ['We reply by email', 'Our team reads every request and follows up to understand the role.'], ['Meet your shortlist', 'Interview screened, prepared candidates on video in your browser.']].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="w-8 h-8 shrink-0 rounded-full bg-blue-50 dark:bg-blue-950 text-[#1E6BFF] dark:text-blue-300 text-sm font-extrabold flex items-center justify-center">{i + 1}</span>
                <div><p className="font-bold">{t}</p><p className="text-sm text-slate-600 dark:text-slate-400">{d}</p></div>
              </li>
            ))}
          </ol>
        </div>
        <div className="lg:col-span-7">
          {sent ? (
            <div role="status" className="rounded-3xl border border-emerald-200 bg-emerald-50 p-8 text-emerald-900 dark:bg-emerald-950/50 dark:border-emerald-800 dark:text-emerald-200" data-testid="contact-sent">
              <span className="w-10 h-10 rounded-full bg-emerald-600 text-white flex items-center justify-center"><Ico d={CHECK} className="w-5 h-5" /></span>
              <h3 className="mt-4 text-xl font-extrabold">Thanks, your request is in.</h3>
              <p className="mt-2 text-sm leading-6">We’ll reply by email. If anything changes in the meantime, send another request with the details.</p>
              <button type="button" onClick={() => setSent(false)} className="mt-5 text-sm font-bold text-emerald-800 dark:text-emerald-300 underline">Send another request</button>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="rounded-3xl border border-slate-200/80 bg-slate-50/60 p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900/60 hl-grid grid-cols-1 sm:grid-cols-2 gap-4" data-testid="contact-form" aria-describedby={formErr ? 'contact-error' : undefined}>
              <label className="block"><span className="block text-xs font-bold mb-1">Your name</span><input value={f.name} onChange={set('name')} autoComplete="name" aria-invalid={!!errs.name} className={input('name')} data-testid="contact-name" /><Err k="name" /></label>
              <label className="block"><span className="block text-xs font-bold mb-1">Work email</span><input type="email" value={f.email} onChange={set('email')} autoComplete="email" aria-invalid={!!errs.email} className={input('email')} data-testid="contact-email" /><Err k="email" /></label>
              <label className="block"><span className="block text-xs font-bold mb-1">Company</span><input value={f.company} onChange={set('company')} autoComplete="organization" aria-invalid={!!errs.company} className={input('company')} data-testid="contact-company" /><Err k="company" /></label>
              <label className="block"><span className="block text-xs font-bold mb-1">Phone <span className="font-normal text-slate-500">(optional)</span></span><input type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel" aria-invalid={!!errs.phone} className={input('phone')} data-testid="contact-phone" /><Err k="phone" /></label>
              <label className="block"><span className="block text-xs font-bold mb-1">Service</span>
                <select value={f.service} onChange={set('service')} className={input('service')} data-testid="contact-service">
                  {SERVICES.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
                  <option value="other">Something else</option>
                </select>
              </label>
              <label className="block"><span className="block text-xs font-bold mb-1">Roles <span className="font-normal text-slate-500">(optional)</span></span><input value={f.roles} onChange={set('roles')} placeholder="e.g. 2 React developers, 1 QA lead" className={input('roles')} data-testid="contact-roles" /></label>
              <label className="block sm:col-span-2"><span className="block text-xs font-bold mb-1">What do you need?</span>
                <textarea rows={4} value={f.message} onChange={set('message')} aria-invalid={!!errs.message} placeholder="Skills, experience, location or remote, timing…" className={input('message')} data-testid="contact-message" /><Err k="message" />
              </label>
              {/* Honeypot: hidden from people, filled in by bots. */}
              <label className="hidden" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label>
              <label className="sm:col-span-2 flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={consent} onChange={(e) => { setConsent(e.target.checked); setErrs((x) => ({ ...x, consent: undefined })); }} className="mt-0.5 w-4 h-4 accent-[#1E6BFF]" data-testid="contact-consent" />
                <span>I agree that Huddlex may contact me about this request, as described in the <a href="/privacy" className="text-[#1E6BFF] underline">privacy policy</a>.</span>
              </label>
              {errs.consent && <span className="sm:col-span-2 -mt-2 text-xs text-rose-600">{errs.consent}</span>}
              {formErr && <p id="contact-error" role="alert" className="sm:col-span-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-300">{formErr}</p>}
              <div className="sm:col-span-2">
                <button type="submit" disabled={busy} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] disabled:opacity-60 text-white text-sm font-bold" data-testid="contact-submit">
                  {busy ? 'Sending…' : <>Request Talent <Ico d={ARROW} /></>}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
