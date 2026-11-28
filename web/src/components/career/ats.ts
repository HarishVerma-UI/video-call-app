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

export interface RoleProfile { id: string; label: string; match: RegExp; keywords: string[] }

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

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]/g, '');
/** Same-meaning spellings: "NodeJS" = "Node.js", "Customer support" ≈ "Customer Service"… */
const ALIASES: Record<string, string[]> = {
  nodejs: ['node'], reactjs: ['react'], restapis: ['rest', 'restapi', 'restfulapis', 'apis'],
  cicd: ['ci', 'continuousintegration'], customerservice: ['customersupport', 'customercare'],
  firstcallresolution: ['fcr'], aws: ['amazonwebservices'], html5: ['html'], css3: ['css'],
  springboot: ['spring'], crm: ['salesforce', 'zendesk', 'freshdesk', 'hubspot'],
};
/** Lower-case words separated by single spaces, padded — for whole-word phrase search. */
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim()} `;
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
  const matched = role.keywords.filter((k) => keywordFound(k, skillSet, text));
  const missing = role.keywords.filter((k) => !matched.includes(k));

  // Full marks at ~85% coverage — every extra matched keyword visibly moves the score.
  const keywordPts = Math.round(35 * Math.min(1, matched.length / Math.max(1, Math.round(role.keywords.length * 0.85))));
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
