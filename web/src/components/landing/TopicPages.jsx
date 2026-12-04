// Public topic pages (/cv-builder, /ats-checker, /experts, /mock-interviews, /jobs,
// /community): one layout, content below. Rendered by Landing.jsx and prerendered to
// static HTML at build time (titles, descriptions and keywords live in routes.js).
// Claims stay honest: mentors and mock interviews are "coming soon" with a waitlist.
import { useEffect, useMemo, useState } from 'react';
import { createApi } from '@vca/shared';
import { API_BASE } from '../../config';

/** Waitlist and studio links: signed-out visitors sign in first, then land there. */
const WAITLIST = '/career/expert';

export const TOPIC_PAGES = {
  'cv-builder': {
    badge: 'AI CV builder',
    h1: 'Free AI resume & CV builder with ATS-ready templates',
    intro:
      'Write a recruiter-ready CV in minutes. Chat with the AI CV builder or upload the CV you already have, pick an ATS-friendly template, tailor it to each job and export a clean PDF, all free.',
    cta: [{ label: 'Build my CV free', href: '/register', primary: true }, { label: 'Check my ATS score', route: 'ats-checker' }],
    featuresTitle: 'Everything you need to write a CV that gets read',
    features: [
      ['Write it with AI', 'Answer a few questions in a chat and the AI CV builder drafts your summary, experience bullets and skills for your profession.'],
      ['Start from your old CV', 'Upload a PDF, DOCX or TXT in any language. We read it and fill every section without overwriting what you typed yourself.'],
      ['ATS-friendly templates', 'Clean one- and two-column layouts that applicant tracking systems can read, with a live preview as you type.'],
      ['Tailor to each job', 'Paste a job description to see the keywords you are missing, then make a tailored copy of your CV for that role.'],
      ['Export anywhere', 'Download a pixel-accurate PDF, Word (.docx), Markdown or plain text, or share a public link to your CV.'],
      ['Cover letters too', 'Write a cover letter linked to the resume, and track every application from saved to offer.'],
    ],
    steps: ['Upload your CV or start blank', 'Write and polish it with AI', 'Check it against a real job', 'Download the PDF or share your link'],
    faq: [
      ['Is the AI CV builder free?', 'Yes. huddlex is free to use today, including the AI CV builder, templates and PDF export.'],
      ['Will my CV pass ATS filters?', 'The templates use real text, standard headings and a simple reading order, which applicant tracking systems parse reliably. The ATS checker shows what a job still needs.'],
      ['Can I keep several CVs?', 'Yes. Keep a main CV that syncs to your profile and job applications, plus tailored copies for different roles.'],
    ],
  },
  'ats-checker': {
    badge: 'ATS resume checker',
    h1: 'Free ATS resume checker: score your CV against any job',
    intro:
      'Paste a job description and see how your CV scores out of 100, which keywords are missing and what to fix first, before you apply. Works with CVs and job descriptions in any language.',
    cta: [{ label: 'Check my CV free', href: '/career', primary: true }, { label: 'Build a new CV', route: 'cv-builder' }],
    featuresTitle: 'What the ATS checker tells you',
    features: [
      ['A score out of 100', 'One number for how well your CV fits the job, split into keywords, summary, skills depth, measurable impact and structure.'],
      ['Missing keywords', 'Required and nice-to-have keywords from the job description that your CV does not mention. Tap one to add it.'],
      ['Experience check', 'Reads "5+ years" (in any language) from the job description and compares it with your experience.'],
      ['Reads real files', 'PDF, DOCX and TXT, including designed and LaTeX PDFs. Unreadable files are reported, never filled with junk text.'],
      ['Ready-to-apply gate', 'See when your profile reaches 70% complete, the level huddlex asks for before you apply.'],
      ['Fix it in place', 'Jump straight into the CV builder to rewrite a section, then re-check the score.'],
    ],
    steps: ['Upload or paste your CV', 'Paste the job description', 'See your score and missing keywords', 'Fix the gaps and apply'],
    faq: [
      ['What is an ATS score?', 'An applicant tracking system filters CVs by keywords and structure. The score estimates how well your CV matches a specific job description.'],
      ['Is the ATS checker free?', 'Yes, free with a huddlex account.'],
      ['Does it work in Hindi and other languages?', 'Yes. It reads CVs and job descriptions in any script, including Hindi and other Indian languages.'],
    ],
  },
  experts: {
    soon: true,
    badge: 'Experts & mentors · coming soon',
    h1: 'Expert CV reviews and 1:1 career mentors, coming soon',
    intro:
      'We are inviting hiring managers, senior engineers and professional CV writers to review CVs and mentor job seekers one to one. Join the waitlist and we will tell you first when booking opens.',
    cta: [{ label: 'Join the waitlist', href: WAITLIST, primary: true }, { label: 'Check my ATS score', route: 'ats-checker' }],
    featuresTitle: 'What is planned',
    features: [
      ['30-minute CV review', 'A domain expert reviews your CV with you and suggests a personalised rewrite.'],
      ['1:1 career mentoring', 'Sessions with senior engineers and hiring managers about interviews, switching roles and growth.'],
      ['In your browser', 'Sessions run on huddlex video rooms, no downloads or meeting links to copy.'],
    ],
    todayTitle: 'You can use today',
    today: [['ATS resume checker', 'ats-checker'], ['AI CV builder', 'cv-builder'], ['Jobs with direct talent partner contact', 'jobs']],
    faq: [
      ['When will mentor sessions open?', 'We will open booking once enough reviewers are on board. People on the waitlist hear first.'],
      ['Will it cost money?', 'Pricing is not decided yet. Everything on huddlex today is free.'],
    ],
  },
  'mock-interviews': {
    soon: true,
    badge: 'Mock interviews · coming soon',
    h1: 'Live mock interviews in your browser, coming soon',
    intro:
      'Practise technical and behavioural interviews with an interviewer in a browser video room, no downloads. Mock interviews are coming soon; join the waitlist, and meet talent partners on huddlex video today.',
    cta: [{ label: 'Join the waitlist', href: WAITLIST, primary: true }, { label: 'See open jobs', route: 'jobs' }],
    featuresTitle: 'What is planned',
    features: [
      ['Technical and behavioural rounds', 'Front-end, back-end and system design practice, plus HR and behavioural questions.'],
      ['Browser video rooms', 'The same WebRTC video rooms huddlex members already use with talent partners, with a camera check before you join.'],
      ['Feedback you can act on', 'Notes on what went well and what to work on before the real interview.'],
    ],
    todayTitle: 'You can use today',
    today: [['Video calls with talent partners', 'recruiters'], ['ATS resume checker', 'ats-checker'], ['AI CV builder', 'cv-builder']],
    faq: [
      ['Do I need to install anything?', 'No. Calls run in Chrome, Edge, Firefox or Safari on desktop and phone.'],
      ['When can I book a mock interview?', 'When interviewers are on board. Join the waitlist to hear first.'],
    ],
  },
  jobs: {
    badge: 'Jobs',
    h1: 'Jobs where you can talk to the hiring team',
    intro:
      'Apply with a CV that scores itself against every job, see where your application stands, and go from a quick message to a live video screening call with the talent partner, in one place.',
    cta: [{ label: 'Create a free account', href: '/register', primary: true }, { label: 'For talent partners: post a job', route: 'recruiters' }],
    liveJobs: true,
    featuresTitle: 'Why apply on huddlex',
    features: [
      ['Your match, up front', 'Every job shows how well your skills match before you apply, and what is missing.'],
      ['One-click apply', 'Apply with your main CV and profile. No retyping the same details on every form.'],
      ['Know where you stand', 'Get an alert when a talent partner shortlists you, invites you to interview, makes an offer or hires.'],
      ['Talk face to face', 'Talent Partners can message you and start a video screening call in the browser.'],
    ],
    faq: [
      ['Are these jobs free to apply to?', 'Yes. Applying is free for job seekers.'],
      ['Who posts the jobs?', 'Talent Partners whose accounts are reviewed and approved by the huddlex team.'],
    ],
  },
  community: {
    badge: 'Community',
    h1: 'A career community where people actually talk',
    intro:
      'Job seekers, learners and talent partners share interview experiences, CV tips and real hiring insights, then take the conversation to a message or a video call.',
    cta: [{ label: 'Join the community', href: '/register', primary: true }, { label: 'See open jobs', route: 'jobs' }],
    featuresTitle: 'What happens in the community',
    features: [
      ['Share your journey', 'Post project wins, interview experiences and learning milestones to your network.'],
      ['Hiring & referrals', 'A dedicated feed for open roles and referral requests from people you know.'],
      ['Connect with people', 'Follow job seekers, learners and talent partners in your field and grow your network.'],
      ['Message and call', 'Direct messages and in-browser video calls, without switching tabs.'],
    ],
    faq: [
      ['Who can join?', 'Anyone 18 or older: job seekers, students, career switchers and talent partners.'],
      ['Is my CV public in the community?', 'No. Your CV is only shared when you apply or publish a public CV link, and your phone and email stay hidden by default.'],
    ],
  },
};

/** Open jobs for /jobs (fetched in the browser; the static HTML shows the page around it). */
function LiveJobs({ cardSurface, subtleSurface, mutedText }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const [jobs, setJobs] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api.publicJobs(q.trim()).then((r) => live && setJobs(r.jobs)).catch(() => live && setJobs([])), q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [api, q]);
  return (
    <section className={`border rounded-2xl p-6 space-y-4 ${cardSurface}`} aria-labelledby="open-jobs" data-testid="public-jobs">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 id="open-jobs" className="text-lg font-extrabold">Open jobs</h2>
        <input
          type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, company or skill"
          aria-label="Search open jobs" className={`w-full sm:w-72 px-3 py-2 rounded-xl border text-sm ${subtleSurface}`}
        />
      </div>
      {jobs === null ? (
        <p className={`text-sm ${mutedText}`}>Loading open jobs…</p>
      ) : jobs.length === 0 ? (
        <p className={`text-sm ${mutedText}`}>{q ? 'No open jobs match your search.' : 'No open jobs right now. Create an account to hear when new roles are posted.'}</p>
      ) : (
        <ul className="hl-grid grid-cols-1 md:grid-cols-2 gap-3">
          {jobs.map((j) => (
            <li key={j.id}>
              <a href={`/jobs/${encodeURIComponent(j.id)}`} className={`block p-4 rounded-xl border hover:border-[#1E6BFF] transition-colors ${subtleSurface}`}>
                <span className="block text-sm font-bold">{j.title}</span>
                <span className={`block text-xs mt-0.5 ${mutedText}`}>
                  {[j.company, j.remote ? 'Remote' : j.country, j.type.replace('-', ' ')].filter(Boolean).join(' · ')}
                </span>
                {j.skills.length > 0 && <span className={`block text-xs mt-2 ${mutedText}`}>{j.skills.slice(0, 5).join(', ')}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function TopicPage({ id, cardSurface, subtleSurface, mutedText, navigateTo, pathForRoute }) {
  const p = TOPIC_PAGES[id];
  if (!p) return null;
  const link = (c) => (c.route
    ? { href: pathForRoute(c.route), onClick: (e) => { e.preventDefault(); navigateTo(c.route); } }
    : { href: c.href });
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8" data-testid={`topic-${id}`}>
      <div className={`border rounded-2xl p-6 sm:p-10 space-y-5 ${cardSurface}`}>
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${p.soon ? 'bg-[#FFF1EE] text-[#C2412D]' : 'bg-[#EFF6FF] text-[#1E6BFF]'}`}>
          {p.badge}
        </span>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{p.h1}</h1>
        <p className={`text-sm sm:text-base max-w-3xl leading-relaxed ${mutedText}`}>{p.intro}</p>
        <div className="flex flex-wrap gap-3">
          {p.cta.map((c) => (
            <a key={c.label} {...link(c)}
              className={c.primary
                ? 'inline-flex items-center gap-2 px-5 py-3 rounded-2xl bg-[#1E6BFF] hover:bg-[#1557D6] text-white text-xs sm:text-sm font-bold cursor-pointer'
                : `inline-flex items-center gap-1.5 px-5 py-3 rounded-2xl border text-xs sm:text-sm font-bold cursor-pointer ${cardSurface}`}>
              {c.label}
            </a>
          ))}
        </div>
      </div>

      {p.liveJobs && <LiveJobs cardSurface={cardSurface} subtleSurface={subtleSurface} mutedText={mutedText} />}

      <section className="space-y-4" aria-labelledby={`${id}-features`}>
        <h2 id={`${id}-features`} className="text-xl font-extrabold">{p.featuresTitle}</h2>
        <div className="hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {p.features.map(([title, desc]) => (
            <div key={title} className={`border rounded-2xl p-5 space-y-2 ${cardSurface}`}>
              <h3 className="text-sm font-bold">{title}</h3>
              <p className={`text-xs leading-relaxed ${mutedText}`}>{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {p.steps && (
        <section className={`border rounded-2xl p-6 space-y-4 ${cardSurface}`} aria-labelledby={`${id}-steps`}>
          <h2 id={`${id}-steps`} className="text-lg font-extrabold">How it works</h2>
          <ol className="hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {p.steps.map((s, i) => (
              <li key={s} className={`p-4 rounded-xl border text-sm flex items-start gap-3 ${subtleSurface}`}>
                <span className="w-6 h-6 shrink-0 rounded-full bg-[#1E6BFF] text-white text-xs font-bold flex items-center justify-center">{i + 1}</span>
                <span className="font-semibold">{s}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {p.today && (
        <section className={`border rounded-2xl p-6 space-y-3 ${cardSurface}`} aria-labelledby={`${id}-today`}>
          <h2 id={`${id}-today`} className="text-lg font-extrabold">{p.todayTitle}</h2>
          <ul className="flex flex-wrap gap-2">
            {p.today.map(([label, route]) => (
              <li key={label}>
                <a {...link({ route })} className={`inline-flex px-4 py-2 rounded-xl border text-sm font-semibold hover:border-[#1E6BFF] cursor-pointer ${subtleSurface}`}>{label}</a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3" aria-labelledby={`${id}-faq`}>
        <h2 id={`${id}-faq`} className="text-lg font-extrabold">Questions</h2>
        {p.faq.map(([q, a]) => (
          <details key={q} className={`border rounded-xl p-4 ${cardSurface}`}>
            <summary className="text-sm font-bold cursor-pointer">{q}</summary>
            <p className={`mt-2 text-sm leading-relaxed ${mutedText}`}>{a}</p>
          </details>
        ))}
      </section>
    </main>
  );
}
