// Public marketing pages: their URLs and SEO metadata. Shared by the landing page
// (client-side title/meta updates) and the build-time prerender (static HTML that
// search engines and link previews read without running JavaScript).

export const SITE_NAME = 'huddlex';

/** route id (used inside the landing page) → URL + SEO.
 *  appWhenSignedIn: signed-in members at this URL get the app instead (/ and /jobs). */
export const LANDING_ROUTES = {
  home: {
    path: '/',
    appWhenSignedIn: true,
    title: 'huddlex | The Professional Growth & Hiring Ecosystem',
    description:
      'Huddlex connects mentors, recruiters, job seekers and companies in one hiring ecosystem. Apply to live jobs with one CV, build an ATS-ready CV with AI, practise with mentors, or request talent.',
    keywords: [
      'hiring ecosystem', 'request talent', 'IT recruitment', 'recruitment services', 'quick apply jobs', 'mock interviews',
      'free AI CV builder', 'ATS resume checker', 'smart resume builder', 'live video interview app', 'tech jobs India',
      'resume score', 'job portal', 'fresher jobs', 'remote jobs', 'CV templates', 'career network', 'public CV link',
    ],
    crumb: 'Home',
  },
  'cv-builder': {
    path: '/cv-builder',
    title: 'Free AI Resume & CV Builder: ATS-Optimized Templates | huddlex',
    description:
      'Create a recruiter-ready resume in minutes with the huddlex AI CV builder. Tailor bullet points to each job, export clean PDFs and get past ATS filters.',
    keywords: ['AI resume builder free', 'ATS friendly CV maker', 'software engineer resume template', 'automated CV generator', 'PDF resume creator', 'cover letter builder'],
    crumb: 'AI CV builder',
  },
  'ats-checker': {
    path: '/ats-checker',
    title: 'Free ATS Resume Checker & Instant CV Score Analyzer | huddlex',
    description:
      'Scan your resume against real job descriptions. Get an instant ATS compatibility score, missing keyword insights and actionable fixes to land more interviews.',
    keywords: ['ATS resume scanner free', 'check CV score online', 'resume keyword optimizer', 'ATS compatibility test', 'resume audit tool', 'job description match'],
    crumb: 'ATS resume checker',
  },
  experts: {
    path: '/experts',
    title: '1:1 CV Review & Career Mentors | huddlex',
    description:
      'Book a 30-minute 1:1 with an experienced mentor: CV review, AI coaching, frontend or backend guidance, in a private browser video room. Mentors are paid based on experience.',
    keywords: ['1 on 1 tech mentorship', 'professional CV writer India', 'career coach for developers', 'resume review service', 'career mentorship platform'],
    crumb: 'Experts & mentors',
  },
  'mock-interviews': {
    path: '/mock-interviews',
    title: 'Live Mock Interviews in Your Browser | huddlex',
    description:
      'Practise technical and behavioural interviews with an experienced mentor in a browser video room, no downloads. Book a 30-minute 1:1 and get feedback before the real interview.',
    keywords: ['online mock interview platform', 'live coding interview practice', 'frontend mock interview', 'system design mock interview', 'WebRTC video interview'],
    crumb: 'Mock interviews',
  },
  jobs: {
    path: '/jobs',
    appWhenSignedIn: true,
    title: 'Tech Jobs & Direct Recruiter Video Connect | huddlex',
    description:
      'Apply with your smart self-scoring CV and connect directly with hiring teams. Go from a quick message to a live video screening call in one place.',
    keywords: ['direct recruiter hiring platform', 'full stack developer jobs', 'remote tech jobs', 'instant video interview jobs', 'jobs in India', 'fresher jobs'],
    crumb: 'Jobs',
  },
  community: {
    path: '/community',
    title: 'Career Community, CV Tips & Peer Q&A | huddlex',
    description:
      'Join job seekers, learners and recruiters sharing interview experiences, CV tips and real hiring insights in one career community.',
    keywords: ['tech career community', 'software engineer interview experiences', 'job seeker network', 'peer career advice', 'professional networking India'],
    crumb: 'Community',
  },
  'job-seekers': {
    path: '/for-job-seekers',
    title: 'Free AI Resume Builder & ATS CV Checker for Job Seekers | huddlex',
    description:
      'Upload your CV once or write one with AI. See your ATS score and missing keywords for each job, tailor your resume, apply in one click and talk to recruiters on video. Free.',
    keywords: [
      'AI resume builder', 'ATS CV checker', 'resume keyword checker', 'tailor CV to job description', 'CV for freshers',
      'ATS friendly resume templates', 'resume score checker', 'one click apply', 'job search India', 'Hindi CV',
    ],
    crumb: 'For job seekers',
  },
  recruiters: {
    path: '/for-recruiters',
    title: 'Post Jobs Free, Get ATS-Scored Candidates & Video Interviews | huddlex',
    description:
      'Post a job in minutes and receive candidates with complete, ATS-scored profiles and CVs. Shortlist, move them through interview to offer and talk face to face in the browser.',
    keywords: [
      'post jobs free', 'hire candidates India', 'applicant tracking', 'candidate screening', 'ATS scored candidates',
      'video interview software', 'recruitment platform', 'talent pool', 'hiring pipeline',
    ],
    crumb: 'For talent partners',
  },
  'public-cv-link': {
    path: '/public-cv-link',
    title: 'Online CV Link: Share Your Resume With One URL | huddlex',
    description:
      'Publish your CV at your own link, like huddlex.io/cv/your-name. Anyone can view and download it without signing in; phone and email stay hidden unless you show them.',
    keywords: ['online CV link', 'share resume link', 'resume website', 'digital CV', 'CV URL', 'resume PDF download'],
    crumb: 'Public CV link',
  },
};

const BY_PATH = Object.fromEntries(Object.entries(LANDING_ROUTES).map(([id, r]) => [r.path, id]));

/** "/for-recruiters/" → "recruiters"; unknown → null */
export function routeFromPath(pathname) {
  const p = (pathname || '/').replace(/\/+$/, '') || '/';
  return BY_PATH[p] ?? null;
}
export const isLandingPath = (pathname) => routeFromPath(pathname) !== null;
/** Pages where a signed-in member gets the app instead of the public page (/ and /jobs). */
export const appWhenSignedIn = (pathname) => !!LANDING_ROUTES[routeFromPath(pathname)]?.appWhenSignedIn;
export const pathForRoute = (id) => (LANDING_ROUTES[id] ?? LANDING_ROUTES.home).path;

function setMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.setAttribute('content', content);
}

/** Keep title / description / canonical / Open Graph in step with client-side navigation. */
export function applyRouteMeta(id) {
  if (typeof document === 'undefined') return;
  const r = LANDING_ROUTES[id] ?? LANDING_ROUTES.home;
  const url = `${location.origin}${r.path}`;
  document.title = r.title;
  setMeta('name', 'description', r.description);
  setMeta('name', 'keywords', r.keywords.join(', '));
  setMeta('name', 'robots', 'index, follow');
  setMeta('property', 'og:title', r.title);
  setMeta('property', 'og:description', r.description);
  setMeta('name', 'twitter:title', r.title);
  setMeta('name', 'twitter:description', r.description);
  setMeta('property', 'og:url', url);
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link); }
  link.href = url;
}
