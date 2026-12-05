// Public topic pages (/cv-builder, /ats-checker, /experts, /mock-interviews, /jobs,
// /community): one layout, content below. Rendered by Landing.jsx and prerendered to
// static HTML at build time (titles, descriptions and keywords live in routes.js).
// Claims stay honest: only features members can use today are described.
import { LiveJobsSection } from './LiveJobs';

/** Mentors directory: signed-out visitors sign in first, then land there. */
const MENTORS = '/mentors';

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
    badge: 'Experts & mentors',
    h1: 'Expert CV reviews and 1:1 career mentors',
    intro:
      'Book a 1:1 with an experienced mentor for a CV review, AI coaching, or frontend and backend guidance. Pick an open slot, share your goal, and meet in a private browser video room.',
    cta: [{ label: 'Find a mentor', href: MENTORS, primary: true }, { label: 'Become a mentor', href: '/register' }],
    featuresTitle: 'How mentoring works on huddlex',
    features: [
      ['Four tracks', 'CV Builder, AI Coach, Frontend and Backend: pick the mentor who fits what you want to improve.'],
      ['Book an open slot', 'See each mentor’s available times in your time zone and send a request with your goal.'],
      ['Mentor sees your CV first', 'Your mentor gets your profile, CV and ATS score before the session, so the time goes on what matters.'],
      ['In your browser', 'Sessions run in a private huddlex video room, with no downloads or meeting links to copy.'],
      ['Reminders and ratings', 'Both of you get email reminders, and rate the session afterwards.'],
      ['Mentors are paid', 'Huddlex pays mentors for their sessions, with rates based on their experience.'],
    ],
    steps: ['Choose a track and mentor', 'Pick an open time slot', 'Mentor accepts your request', 'Meet on video and get feedback'],
    todayTitle: 'Get ready before your session',
    today: [['ATS resume checker', 'ats-checker'], ['AI CV builder', 'cv-builder'], ['Open jobs', 'jobs']],
    faq: [
      ['How long is a session?', 'Each 1:1 is 30 minutes, in a private browser video room.'],
      ['How do I become a mentor?', 'Create an account, choose the mentor option and set your tracks and time slots in Mentor Studio. Huddlex pays mentors for sessions, with rates based on experience.'],
    ],
  },
  'mock-interviews': {
    badge: 'Mock interviews',
    h1: 'Live mock interviews in your browser',
    intro:
      'Practise technical and behavioural interviews with an experienced mentor in a private browser video room, no downloads. Book a 1:1 in the frontend, backend or AI track and get feedback before the real interview.',
    cta: [{ label: 'Book a mock interview', href: MENTORS, primary: true }, { label: 'See open jobs', route: 'jobs' }],
    featuresTitle: 'What you get',
    features: [
      ['Technical and behavioural rounds', 'Frontend, backend and system design practice, plus HR and behavioural questions.'],
      ['Browser video rooms', 'The same video rooms huddlex members use with talent partners, with a camera check before you join.'],
      ['Feedback you can act on', 'Notes on what went well and what to work on before the real interview.'],
    ],
    steps: ['Pick the frontend, backend or AI track', 'Book an open slot with a mentor', 'Share the role you are preparing for', 'Practise on video and get feedback'],
    todayTitle: 'Also on huddlex',
    today: [['Video calls with talent partners', 'recruiters'], ['ATS resume checker', 'ats-checker'], ['AI CV builder', 'cv-builder']],
    faq: [
      ['Do I need to install anything?', 'No. Calls run in Chrome, Edge, Firefox or Safari on desktop and phone.'],
      ['How do I book a mock interview?', 'Sign in, open Mentors, choose the track for your role and book an open slot. Each session is 30 minutes.'],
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

/** Open jobs for /jobs: the same Live Jobs board (Quick Apply, 20 a page) as the home page. */
function LiveJobs({ cardSurface }) {
  return (
    <div className={`border rounded-2xl p-4 sm:p-6 ${cardSurface}`}>
      <h2 id="open-jobs" className="text-lg font-extrabold">Open jobs</h2>
      <LiveJobsSection id="open-jobs-list" heading={false} />
    </div>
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

      {p.liveJobs && <LiveJobs cardSurface={cardSurface} />}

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
