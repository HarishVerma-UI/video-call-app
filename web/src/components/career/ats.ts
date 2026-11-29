// Real-time ATS score (0–100) for the master CV — pure and instant, so every
// screen (status bar, dashboard analyzer, generator, AI builder, booking modal)
// shows the same number the moment a skill or bullet changes.
//
//   Role keywords   35  share of the target role's keywords found (full at ~85%)
//   Skills depth    15  number of distinct skills (8+ = full)
//   Summary         15  a real 2–4 line professional summary
//   Impact          20  experience bullets with real numbers (%, ₹, counts, time)
//   Structure       10  contact details, experience and education present
//   CV file          5  a CV file uploaded and attached to the profile
import type { CvData } from './CvPaper';

export interface RoleProfile {
  id: string; label: string; match: RegExp;
  /** Required terms (full weight). */
  keywords: string[];
  /** Nice-to-have terms (half weight); e.g. from a job description's "Preferred" lines. */
  preferred?: string[];
}

/**
 * A professional domain every CV falls into, not just developers — the keyword
 * set is what an ATS for that field actually screens for. Order matters: the
 * first profile whose `match` hits the headline wins, so specific titles sit
 * before broad ones. `generic` is the catch-all when nothing else matches, so a
 * chef or a civil engineer is never scored against "JavaScript".
 */
export const GENERIC_ROLE: RoleProfile = {
  id: 'generic', label: 'General Professional', match: /$^/,
  keywords: ['Communication', 'Teamwork', 'Leadership', 'Problem Solving', 'Time Management', 'MS Office', 'Reporting', 'Planning', 'Attention to Detail', 'Adaptability'],
};

/** Target roles and the keywords recruiters' ATS filters look for. */
export const ROLES: RoleProfile[] = [
  { id: 'fullstack', label: 'Full-Stack Developer', match: /full.?stack|mern|mean/i, keywords: ['JavaScript', 'TypeScript', 'React', 'Node.js', 'REST APIs', 'SQL', 'MongoDB', 'Git', 'Docker', 'CI/CD', 'AWS', 'Testing'] },
  { id: 'frontend', label: 'Frontend Developer', match: /front.?end|ui (developer|engineer)|angular developer|react developer|web developer/i, keywords: ['JavaScript', 'TypeScript', 'React', 'Angular', 'HTML5', 'CSS3', 'Responsive Design', 'Accessibility', 'Performance', 'Git', 'Testing', 'REST APIs'] },
  { id: 'java', label: 'Java Backend Developer', match: /java|spring|back.?end/i, keywords: ['Java', 'Spring Boot', 'Microservices', 'REST APIs', 'SQL', 'Hibernate', 'Kafka', 'Docker', 'Kubernetes', 'JUnit', 'AWS', 'System Design'] },
  { id: 'data', label: 'Data Analyst', match: /data (analyst|scien)|analytics|\bbi\b/i, keywords: ['SQL', 'Excel', 'Python', 'Power BI', 'Tableau', 'Statistics', 'Data Visualization', 'Dashboards', 'A/B Testing', 'Data Cleaning'] },
  { id: 'qa', label: 'QA / Test Engineer', match: /\bqa\b|quality assurance|\bsdet\b|test (?:engineer|analyst|lead|automation)|automation test|manual test|tester/i, keywords: ['Manual Testing', 'Test Automation', 'Selenium', 'TestNG', 'JUnit', 'API Testing', 'Postman', 'JIRA', 'Regression Testing', 'Test Cases', 'Bug Tracking', 'Agile'] },
  { id: 'pm', label: 'Product Manager', match: /product (manager|owner)|\bpm\b|program manager|project manager|scrum master/i, keywords: ['Product Strategy', 'Roadmaps', 'User Research', 'Agile', 'Stakeholder Management', 'Analytics', 'A/B Testing', 'PRDs', 'Prioritization', 'Go-to-Market'] },
  { id: 'designer', label: 'UI/UX / Graphic Designer', match: /\b(ux|ui)\b|product designer|graphic designer|visual designer|\bdesigner\b|interaction design/i, keywords: ['Figma', 'UI Design', 'UX Design', 'Wireframing', 'Prototyping', 'User Research', 'Design Systems', 'Adobe XD', 'Usability Testing', 'Typography'] },
  { id: 'marketing', label: 'Marketing', match: /marketing|\bseo\b|\bsem\b|growth|brand|content (?:writer|strategist|marketer)|social media/i, keywords: ['SEO', 'SEM', 'Google Ads', 'Content Marketing', 'Social Media', 'Email Marketing', 'Google Analytics', 'Campaign Management', 'Copywriting', 'Marketing Automation'] },
  { id: 'sales', label: 'Sales Executive', match: /sales|business development|account (manager|executive)/i, keywords: ['Lead Generation', 'Negotiation', 'CRM', 'Pipeline Management', 'Target Achievement', 'Client Relationship', 'Cold Calling', 'Upselling', 'Market Research', 'Presentations'] },
  { id: 'support', label: 'Customer Support / Call Center', match: /support|call cent|bpo|customer (service|care|success)|telecaller/i, keywords: ['Customer Service', 'CSAT', 'First Call Resolution', 'CRM', 'Zendesk', 'Salesforce', 'Active Listening', 'Escalation Handling', 'Multilingual', 'Ticketing', 'AHT', 'Empathy'] },
  { id: 'hr', label: 'HR / Talent Acquisition', match: /\bhr\b|human resources|recruit|talent acquisition|\bhrbp\b/i, keywords: ['Recruitment', 'Onboarding', 'HRMS', 'Payroll', 'Employee Engagement', 'Compliance', 'Sourcing', 'Interviewing', 'Performance Management', 'Policy'] },
  { id: 'accountant', label: 'Accounting / Finance', match: /account(?:ant|ing)|\bca\b|finance|financial analyst|auditor|book.?keep|\btax\b/i, keywords: ['Accounting', 'Financial Reporting', 'GAAP', 'Reconciliation', 'Accounts Payable', 'Accounts Receivable', 'Taxation', 'Auditing', 'Budgeting', 'Excel', 'Tally', 'QuickBooks'] },
  { id: 'civil', label: 'Civil Engineer', match: /civil engineer|structural engineer|construction|site engineer|surveying|quantity surveyor/i, keywords: ['AutoCAD', 'Structural Analysis', 'Project Planning', 'Site Supervision', 'Quantity Surveying', 'Estimation', 'Construction Management', 'STAAD Pro', 'Concrete Technology', 'Safety Compliance'] },
  { id: 'electronics', label: 'Electronics / Electrical Engineer', match: /electronics|electrical engineer|\bvlsi\b|embedded|circuit|\bpcb\b|power systems|telecommunication/i, keywords: ['Circuit Design', 'PCB Design', 'Embedded Systems', 'Microcontrollers', 'VLSI', 'MATLAB', 'Signal Processing', 'PLC', 'Power Systems', 'Troubleshooting'] },
  { id: 'mechanical', label: 'Mechanical Engineer', match: /mechanical|solidworks|\bhvac\b|manufacturing|thermal|automobile|\bcnc\b/i, keywords: ['SolidWorks', 'AutoCAD', 'CAD/CAM', 'Manufacturing', 'Thermodynamics', 'GD&T', 'CNC', 'Product Design', 'Quality Control', 'HVAC'] },
  { id: 'teacher', label: 'Teacher / Educator', match: /teacher|lecturer|professor|tutor|faculty|educator|teaching/i, keywords: ['Lesson Planning', 'Classroom Management', 'Curriculum Development', 'Student Assessment', 'Subject Expertise', 'Communication', 'E-Learning', 'Mentoring', 'Parent Communication', 'Educational Technology'] },
  { id: 'health', label: 'Nurse / Healthcare', match: /nurse|doctor|medical|clinic|health|physician/i, keywords: ['Patient Care', 'Clinical Assessment', 'Infection Control', 'EMR', 'Medication Administration', 'BLS', 'Documentation', 'Patient Safety', 'Triage', 'Compassion'] },
  { id: 'chef', label: 'Chef / Hospitality', match: /chef|cook|kitchen|hospitality|hotel|restaurant/i, keywords: ['Food Safety', 'HACCP', 'Menu Planning', 'Inventory', 'Kitchen Management', 'Food Costing', 'Team Leadership', 'Guest Service', 'Hygiene', 'Plating'] },
  GENERIC_ROLE,
];

export const roleById = (id: string) => ROLES.find((r) => r.id === id) ?? GENERIC_ROLE;
/**
 * Best-guess target role. Checks the headline first (most reliable), then the
 * summary, then the skills list — returning the first ROLES entry that matches in
 * each. Falls back to the generic professional profile, never to a dev role, so
 * non-tech CVs aren't scored on developer keywords.
 */
export function detectRole(cv: Pick<CvData, 'title' | 'summary' | 'skills'>): RoleProfile {
  const sources = [cv.title, cv.summary, (cv.skills ?? []).join(' ')];
  for (const src of sources) {
    const hit = ROLES.find((r) => r.id !== 'generic' && r.match.test(src || ''));
    if (hit) return hit;
  }
  return GENERIC_ROLE;
}

// Unicode-aware: letters (\p{L}) + combining marks (\p{M}, e.g. Hindi matras) + digits, in ANY
// language, so "gestión", "ग्राहक संतुष्टि" or "Управление" match the same as "Angular".
const NON_WORD = /[^\p{L}\p{M}\p{N}+#]/gu;
const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(NON_WORD, '');
/** Same-meaning spellings: "NodeJS" = "Node.js", "Customer support" ≈ "Customer Service"… */
const ALIASES: Record<string, string[]> = {
  nodejs: ['node'], reactjs: ['react'], restapis: ['rest', 'restapi', 'restfulapis', 'apis'],
  cicd: ['ci', 'continuousintegration'], customerservice: ['customersupport', 'customercare'],
  firstcallresolution: ['fcr'], aws: ['amazonwebservices'], html5: ['html'], css3: ['css'],
  springboot: ['spring'], crm: ['salesforce', 'zendesk', 'freshdesk', 'hubspot'],
};
/** Lower-case words separated by single spaces, padded — for whole-word phrase search. */
const words = (s: string) => ` ${s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}+#]+/gu, ' ').trim()} `;
function keywordFound(keyword: string, skills: Set<string>, text: string): boolean {
  const k = norm(keyword);
  if ([k, ...(ALIASES[k] ?? [])].some((f) => skills.has(f))) return true;
  // In free text, match whole words only ("JavaScript" must not count as "Java").
  const phrases = [words(keyword), ...(ALIASES[k] ?? []).filter((a) => a.length > 2).map((a) => ` ${a} `)];
  return phrases.some((ph) => ph.trim() && text.includes(ph));
}

/** A real metric — not an AI [placeholder]. */
const METRIC = /(\d+(\.\d+)?\s?(%|x|\+|k|l|lakh|crore|cr|m|mn|million|hrs?|hours|days|weeks|months|users|customers|calls|clients|tickets|patients|covers|people|members|engineers)\b)|([₹$€£]\s?\d)|(\b\d{2,}\b)/i;
const stripPlaceholders = (s: string) => s.replace(/\[[^\]]*\]/g, '');

export interface AtsPart { id: string; label: string; got: number; max: number; tip: string }
export interface AtsResult { score: number; parts: AtsPart[]; role: RoleProfile; matched: string[]; missing: string[] }

export function atsScore(cv: CvData, opts: { hasUploadedCV: boolean; role?: RoleProfile }): AtsResult {
  const role = opts.role ?? detectRole(cv);
  const skillSet = new Set(cv.skills.map(norm).filter(Boolean));
  const text = words([cv.title, cv.summary, ...cv.experience.flatMap((e) => [e.title, e.description ?? ''])].join(' '));
  const preferred = (role.preferred ?? []).filter((k) => !role.keywords.includes(k));
  const all = [...role.keywords, ...preferred];
  const matched = all.filter((k) => keywordFound(k, skillSet, text));
  const missing = all.filter((k) => !matched.includes(k));

  // Required terms count 1, nice-to-haves 0.5. Full marks at ~85% of the weighted total,
  // so every extra matched keyword visibly moves the score.
  const weight = (k: string) => (role.keywords.includes(k) ? 1 : 0.5);
  const total = all.reduce((a, k) => a + weight(k), 0);
  const got = matched.reduce((a, k) => a + weight(k), 0);
  const keywordPts = total ? Math.round(35 * Math.min(1, got / Math.max(1, total * 0.85))) : 0;
  const skillPts = Math.round(15 * Math.min(1, skillSet.size / 8));
  const sumLen = cv.summary.trim().length;
  const summaryPts = sumLen >= 150 ? 15 : sumLen >= 80 ? 10 : sumLen >= 30 ? 5 : 0;
  const bullets = cv.experience.flatMap((e) => (e.description ?? '').split('\n').map((b) => b.replace(/^[•\-*]\s*/, '').trim()).filter(Boolean));
  const quantified = bullets.filter((b) => METRIC.test(stripPlaceholders(b))).length;
  const impactPts = !bullets.length ? 0 : Math.round(20 * Math.min(1, quantified / Math.min(4, Math.max(2, Math.ceil(bullets.length / 2)))));
  const structurePts = (cv.name && (cv.email || cv.phone) ? 3 : 0) + (cv.experience.some((e) => e.title || e.company) ? 4 : 0) + (cv.education.some((e) => e.degree || e.school) ? 3 : 0);
  const filePts = opts.hasUploadedCV ? 5 : 0;

  const parts: AtsPart[] = [
    { id: 'keywords', label: `${role.label} keywords`, got: keywordPts, max: 35, tip: missing.length ? `Add: ${missing.slice(0, 3).join(', ')}` : 'All key terms covered' },
    { id: 'skills', label: 'Skills depth', got: skillPts, max: 15, tip: skillSet.size >= 8 ? `${skillSet.size} skills` : `${skillSet.size} skills, aim for 8+` },
    { id: 'summary', label: 'Professional summary', got: summaryPts, max: 15, tip: summaryPts === 15 ? 'Strong summary' : 'Write 2–3 lines on role, years and strengths' },
    { id: 'impact', label: 'Quantified impact', got: impactPts, max: 20, tip: bullets.length ? `${quantified} of ${bullets.length} bullets have real numbers` : 'Add experience bullets with results' },
    { id: 'structure', label: 'Structure & contact', got: structurePts, max: 10, tip: structurePts === 10 ? 'Contact, experience, education ✓' : 'Add contact, experience and education' },
    { id: 'file', label: 'CV file attached', got: filePts, max: 5, tip: opts.hasUploadedCV ? 'Attached to your profile' : 'Upload your CV file' },
  ];
  return { score: Math.min(100, parts.reduce((a, p) => a + p.got, 0)), parts, role, matched, missing };
}

export const atsTone = (score: number) => (score >= 70 ? 'good' : score >= 50 ? 'warn' : 'crit');

/* ================= job description → target role ================= */
const KNOWN = [...new Set(ROLES.flatMap((r) => r.keywords))];
// Precomputed once: [term, padded words, normalized].
let KNOWN_W: [string, string, string][] | null = null;
const knownW = () => (KNOWN_W ??= KNOWN.map((k) => [k, words(k), norm(k)]));
// Section headers in several languages (en, es, fr, de, nl, hi, ru). JS `\b` only knows
// ASCII, so headers end with a lookahead for ":" / space / end instead.
const END = String.raw`(?=\s*[:：]|\s|$)`;
const REQ_WORDS = String.raw`must[- ]?haves?|requirements?|required|key skills|skills|qualifications|what you(?:'ll)? (?:need|bring)|you have|requisitos|exigences|profil recherché|compétences|anforderungen|vereisten|आवश्यकताएँ|आवश्यकताएं|योग्यता|требования`;
const PREF_WORDS = String.raw`nice[- ]to[- ]haves?|preferred|bonus|good to have|deseable|un plus|souhaité|wünschenswert|pluspunten|वांछनीय|желательно`;
const HEADER = new RegExp(String.raw`(?:^|[\n.;।]\s*|[-•*]\s*)(?:must[- ]?have\s+|key\s+|core\s+)?(${REQ_WORDS}|${PREF_WORDS})${END}\s*[:：]?`, 'giu');
const HEADER_ONLY = new RegExp(String.raw`^(?:${REQ_WORDS}|${PREF_WORDS})$`, 'iu');
const IS_PREF = new RegExp(String.raw`^(?:${PREF_WORDS})$`, 'iu');
const PREF_INLINE = /(nice to have|preferred|is a plus|a plus|bonus|good to have|deseable|un plus|wünschenswert)/iu;
// Leading filler before the actual skill: "deep expertise in X", "experience with X", "owning X"…
const FILLER = new RegExp(String.raw`^(?:and|or|y|o|et|ou|und|oder|en|of|और|या|и|или|deep|strong|solid|proven|good|excellent|advanced|basic|hands[- ]on|working|proficien(?:cy|t)|expertise|knowledge|experience|understanding|familiarity|ability|skills?|track record|with|in|of|on|using|including|such as|scalable|automated|modern|enterprise|robust|shared|end[- ]to[- ]end|owning|building|optimi[sz]ing|leading|managing|designing|developing|writing|maintaining|experiencia|conocimientos?|dominio|manejo|con|de|en|expérience|maîtrise|avec|erfahrung|kenntnisse|mit|ervaring|met|में|का|की|के|опыт|знание|с)\s+`, 'iu');
const clean = (t: string) => {
  let s = t.replace(/^(?:[\s\-•*·▪◦]+|\d+[.)]\s+)+/u, '').replace(/[.;:!?।|]+$/u, '').trim();
  for (let i = 0; i < 8 && FILLER.test(s); i++) s = s.replace(FILLER, '').trim();
  return s.replace(/\s+(?:architecture|pipelines?|best practices|frameworks?)$/iu, '').trim();
};
const splitTerms = (seg: string) => seg
  .replace(/\(([^)]*)\)/gu, ', $1')
  .split(/,|;|[.।](?=\s|$)|\n|\s\/\s|\s+(?:and|or|y|o|et|ou|und|oder|en|और|या|и|или)\s+/iu)
  .map(clean)
  .filter((t) => t.length >= 2 && t.split(/\s+/u).length <= 3 && /\p{L}/u.test(t) && !/^\d+\+?\s*(?:years?|yrs|años|ans|jahre|jaar|साल|лет|года?)\b/iu.test(t) && !HEADER_ONLY.test(t));

/**
 * Build a target role from any job description (any language): the job's listed
 * skills, the terms in its requirement sections, and known ATS terms anywhere in
 * it. "Preferred / nice to have" items become half-weight `preferred` terms.
 */
export function roleFromJobDescription(jd: string, opts: { label?: string; skills?: string[]; requirements?: string[] } = {}): RoleProfile {
  const text = words(jd);
  const required: string[] = [];
  const preferred: string[] = [];
  const seen = new Set<string>();
  const seenWords: string[] = [];
  const push = (list: string[], term: string) => {
    const t = term.trim();
    // A phrase that wraps known ATS terms ("AWS CI/CD") becomes those terms.
    const tw = words(t); const tn = norm(t);
    const inner = knownW().filter(([, w, n]) => n !== tn && tw.includes(w));
    const rest = inner.reduce((acc, [, w]) => acc.replace(w, ' '), tw).trim();
    if (inner.length && !rest) { inner.forEach(([k]) => push(list, k)); return; }
    const k = norm(t);
    if (!k || k.length < 2 || seen.has(k)) return;
    // "Storybook component libraries" when "Storybook" is already listed adds nothing.
    if (seenWords.some((w) => tw.includes(w))) return;
    seen.add(k); seenWords.push(tw); list.push(t);
  };
  for (const s of opts.skills ?? []) push(required, s);
  for (const r of opts.requirements ?? []) splitTerms(r).forEach((t) => push(required, t));

  // Split the text at section headers: "Requirements:", "Requisitos:", "आवश्यकताएँ:", "Nice to have:"…
  const parts: { kind: 'intro' | 'req' | 'pref'; body: string }[] = [];
  let last = 0; let kind: 'intro' | 'req' | 'pref' = 'intro';
  for (const m of jd.matchAll(HEADER)) {
    parts.push({ kind, body: jd.slice(last, m.index) });
    kind = IS_PREF.test(m[1].trim()) ? 'pref' : 'req';
    last = (m.index ?? 0) + m[0].length;
  }
  parts.push({ kind, body: jd.slice(last) });
  for (const part of parts) {
    for (const line of part.body.split(/\r?\n/u)) {
      const bullet = /^\s*(?:[-•*·▪◦]|\d+[.)])\s/u.test(line);
      if (part.kind === 'intro' && !bullet) continue; // intro prose: only bullets and known terms count
      const list = part.kind === 'pref' || PREF_INLINE.test(line) ? preferred : required;
      for (const t of splitTerms(line.replace(PREF_INLINE, ''))) push(list, t);
    }
  }
  // Known ATS vocabulary anywhere in the text (with proper casing).
  // Skip a known term already covered by a longer one ("Testing" when "Unit Testing" is listed).
  const have = [...required, ...preferred].map(words);
  for (const [k, w] of knownW()) if (text.includes(w) && !have.some((h) => h.includes(w))) { push(required, k); have.push(w); }
  return {
    id: 'jd', label: opts.label || 'This job', match: /$^/u,
    keywords: required.slice(0, 18),
    preferred: preferred.slice(0, 8),
  };
}
