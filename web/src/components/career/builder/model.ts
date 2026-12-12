// New CV (Resume Builder): data model, storage, conversions, checks, imports and exports.
//
// A member keeps a library of documents (resumes and cover letters) plus a job
// applications tracker. Everything is saved to this browser at once and synced to
// the member's account (GET/PUT /api/career/workspace), so it follows them across
// devices. "Save to my profile" makes a resume the master CV that the profile, Jobs
// and talent partners use; a resume can also be published at /cv/<handle>.
import type { CvData, TemplateId } from '../CvPaper';
import { bestGroupIndex, hasSkill, joinSkills, splitSkills } from '../skillPlace.ts';

/* ================= types ================= */
export type SectionKind =
  | 'summary' | 'profiles' | 'experience' | 'education' | 'skills' | 'languages' | 'projects'
  | 'certifications' | 'awards' | 'publications' | 'volunteer' | 'interests' | 'references' | 'custom';

export interface Item {
  id: string;
  hidden?: boolean;
  title: string;
  subtitle: string;
  location: string;
  /** 'YYYY' or 'YYYY-MM'; '' when not set. */
  start: string;
  end: string;
  current: boolean;
  url: string;
  /** 0 = not shown, 1–5 = dots. */
  level: number;
  /** Comma separated (tech, keywords, tools). */
  keywords: string;
  /** Light rich text: **bold**, *italic*, [link](url), "- " bullets. */
  description: string;
}

export type Column = 'main' | 'side';
export interface Section {
  id: string;
  kind: SectionKind;
  title: string;
  hidden: boolean;
  column: Column;
  /** Summary text (kind 'summary'). */
  text: string;
  items: Item[];
}

export interface Basics {
  name: string; headline: string; email: string; phone: string; location: string; website: string;
  /** Data URL (resized) or https URL. */
  photo: string;
}

export type TplId = 'classic' | 'modern' | 'minimal' | 'slate' | 'banner' | 'compact';
export type FontId = 'inter' | 'georgia' | 'helvetica' | 'garamond' | 'mono' | 'system' | 'custom';
export type DateFmt = 'MMM YYYY' | 'MM/YYYY' | 'YYYY';
export interface Design {
  template: TplId;
  primary: string; text: string; background: string;
  font: FontId; customFont: string;
  fontSize: number; lineHeight: number; margin: number; gap: number;
  page: 'a4' | 'letter';
  sidebar: 'left' | 'right'; sidebarWidth: number;
  showPhoto: boolean; showLevels: boolean;
  dateFormat: DateFmt;
  customCss: string;
}

export interface Version<T> { id: string; name: string; at: string; auto: boolean; data: T }

export interface ResumeBody { basics: Basics; sections: Section[]; design: Design }
export interface ResumeDoc extends ResumeBody {
  id: string; kind: 'resume'; name: string; tags: string[];
  createdAt: string; updatedAt: string; deletedAt: string | null;
  notes: string;
  /** Job posting this resume is tailored to (Checks → keyword match). */
  posting: string;
  versions: Version<ResumeBody>[];
}

export interface LetterBody {
  resumeId: string | null;
  sender: Basics;
  recipient: string; company: string; address: string;
  date: string; subject: string; greeting: string; body: string; closing: string;
  primary: string; font: FontId;
}
export interface LetterDoc extends LetterBody {
  id: string; kind: 'letter'; name: string; tags: string[];
  createdAt: string; updatedAt: string; deletedAt: string | null;
  versions: Version<LetterBody>[];
}
export type Doc = ResumeDoc | LetterDoc;

export type AppStatus = 'saved' | 'applied' | 'interview' | 'offer' | 'rejected';
export interface Application {
  id: string; company: string; role: string; url: string; location: string; salary: string;
  status: AppStatus; posting: string; contact: string; notes: string;
  /** YYYY-MM-DD */
  followUp: string;
  /** YYYY-MM-DDTHH:mm */
  interviewAt: string;
  outcome: string;
  resumeId: string; letterId: string;
  createdAt: string; updatedAt: string;
}

export interface Store { docs: Doc[]; apps: Application[] }

/* ================= constants ================= */
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const now = () => new Date().toISOString();
export const TRASH_DAYS = 30;
export const MAX_UNDO = 200;
export const MAX_VERSIONS = 40;

export interface KindInfo {
  label: string;
  title: string; subtitle?: string; location?: boolean; dates?: 'range' | 'single';
  url?: boolean; level?: boolean; keywords?: string; description?: string;
  /** Where a new section of this kind goes by default. */
  column: Column;
}
export const KINDS: Record<SectionKind, KindInfo> = {
  summary: { label: 'Summary', title: '', column: 'main' },
  profiles: { label: 'Profiles', title: 'Network', subtitle: 'Username', url: true, column: 'side' },
  experience: { label: 'Experience', title: 'Position', subtitle: 'Company', location: true, dates: 'range', url: true, keywords: 'Tools / stack', description: 'Highlights', column: 'main' },
  education: { label: 'Education', title: 'Degree / area of study', subtitle: 'Institution', location: true, dates: 'range', keywords: 'Grade / courses', description: 'Details', column: 'main' },
  skills: { label: 'Skills', title: 'Skill', subtitle: 'Proficiency', level: true, keywords: 'Keywords', column: 'side' },
  languages: { label: 'Languages', title: 'Language', subtitle: 'Fluency', level: true, column: 'side' },
  projects: { label: 'Projects', title: 'Project name', subtitle: 'Your role', dates: 'range', url: true, keywords: 'Tech used', description: 'What you built', column: 'main' },
  certifications: { label: 'Certifications', title: 'Certification', subtitle: 'Issuer', dates: 'single', url: true, column: 'side' },
  awards: { label: 'Awards', title: 'Award', subtitle: 'Awarded by', dates: 'single', description: 'Why', column: 'side' },
  publications: { label: 'Publications', title: 'Title', subtitle: 'Publisher', dates: 'single', url: true, description: 'Summary', column: 'main' },
  volunteer: { label: 'Volunteering', title: 'Role', subtitle: 'Organisation', location: true, dates: 'range', description: 'What you did', column: 'main' },
  interests: { label: 'Interests', title: 'Interest', keywords: 'Keywords', column: 'side' },
  references: { label: 'References', title: 'Name', subtitle: 'Position / relationship', description: 'Contact details', column: 'main' },
  custom: { label: 'Custom section', title: 'Title', subtitle: 'Subtitle', location: true, dates: 'range', url: true, keywords: 'Keywords', description: 'Description', column: 'main' },
};
export const ADDABLE: SectionKind[] = ['profiles', 'experience', 'education', 'skills', 'languages', 'projects', 'certifications', 'awards', 'publications', 'volunteer', 'interests', 'references', 'custom'];

export const TEMPLATES: { id: TplId; name: string; desc: string; columns: 1 | 2; atsSafe: boolean; primary: string }[] = [
  { id: 'classic', name: 'Classic', desc: 'Centred header, ruled headings. One column, parses cleanly.', columns: 1, atsSafe: true, primary: '#1f2937' },
  { id: 'minimal', name: 'Minimal', desc: 'Dates in a left rail, lots of white space.', columns: 1, atsSafe: true, primary: '#0f766e' },
  { id: 'compact', name: 'Compact', desc: 'Dense one-column layout that fits more on a page.', columns: 1, atsSafe: true, primary: '#4338ca' },
  { id: 'modern', name: 'Modern', desc: 'Tinted sidebar for skills and contact details.', columns: 2, atsSafe: false, primary: '#4f46e5' },
  { id: 'slate', name: 'Slate', desc: 'Dark sidebar with a photo, bold and confident.', columns: 2, atsSafe: false, primary: '#0ea5e9' },
  { id: 'banner', name: 'Banner', desc: 'Colour header banner over a two-column body.', columns: 2, atsSafe: false, primary: '#be123c' },
];
export const tplInfo = (id: TplId) => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];

export const FONTS: { id: FontId; label: string; css: string }[] = [
  { id: 'inter', label: 'Inter / sans', css: 'Inter, "Segoe UI", Roboto, Arial, sans-serif' },
  { id: 'helvetica', label: 'Helvetica', css: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { id: 'system', label: 'System UI', css: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: 'georgia', label: 'Georgia / serif', css: 'Georgia, "Times New Roman", serif' },
  { id: 'garamond', label: 'Garamond', css: 'Garamond, "EB Garamond", "Times New Roman", serif' },
  { id: 'mono', label: 'Monospace', css: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace' },
  { id: 'custom', label: 'Custom (installed font)', css: '' },
];
export const fontCss = (d: Pick<Design, 'font' | 'customFont'>) =>
  d.font === 'custom' && d.customFont.trim()
    ? `"${d.customFont.trim().replace(/["\\;{}<>]/g, '')}", Inter, Arial, sans-serif`
    : (FONTS.find((f) => f.id === d.font)?.css || FONTS[0].css);

export const PAGE = { a4: { w: 794, h: 1123, mmW: 210, mmH: 297, label: 'A4' }, letter: { w: 816, h: 1056, mmW: 215.9, mmH: 279.4, label: 'US Letter' } };

export const STATUSES: { id: AppStatus; label: string }[] = [
  { id: 'saved', label: 'Saved' }, { id: 'applied', label: 'Applied' }, { id: 'interview', label: 'Interview' },
  { id: 'offer', label: 'Offer' }, { id: 'rejected', label: 'Closed' },
];

/* ================= factories ================= */
export const emptyItem = (patch: Partial<Item> = {}): Item => ({
  id: uid(), title: '', subtitle: '', location: '', start: '', end: '', current: false, url: '', level: 0, keywords: '', description: '', ...patch,
});
export const newSection = (kind: SectionKind, patch: Partial<Section> = {}): Section => ({
  id: uid(), kind, title: KINDS[kind].label, hidden: false, column: KINDS[kind].column, text: '', items: [], ...patch,
});
export const defaultDesign = (template: TplId = 'classic'): Design => ({
  template, primary: tplInfo(template).primary, text: '#1f2328', background: '#ffffff',
  font: 'inter', customFont: '', fontSize: 11, lineHeight: 1.45, margin: 14, gap: 14,
  page: 'a4', sidebar: 'left', sidebarWidth: 32, showPhoto: true, showLevels: true,
  dateFormat: 'MMM YYYY', customCss: '',
});
export const emptyBasics = (): Basics => ({ name: '', headline: '', email: '', phone: '', location: '', website: '', photo: '' });

export function newResume(name = 'Untitled resume', body?: Partial<ResumeBody>): ResumeDoc {
  const t = now();
  return {
    id: uid(), kind: 'resume', name, tags: [], createdAt: t, updatedAt: t, deletedAt: null, notes: '', posting: '', versions: [],
    basics: body?.basics ?? emptyBasics(),
    sections: body?.sections ?? [newSection('summary'), newSection('experience'), newSection('education'), newSection('skills'), newSection('languages')],
    design: body?.design ?? defaultDesign(),
  };
}
export function newLetter(resume?: ResumeDoc | null): LetterDoc {
  const t = now();
  return {
    id: uid(), kind: 'letter', name: resume ? `Cover letter · ${resume.basics.name || resume.name}` : 'Untitled cover letter', tags: [],
    createdAt: t, updatedAt: t, deletedAt: null, versions: [],
    resumeId: resume?.id ?? null, sender: resume ? { ...resume.basics } : emptyBasics(),
    recipient: '', company: '', address: '', date: new Date().toISOString().slice(0, 10), subject: '',
    greeting: 'Dear Hiring Manager,', body: '', closing: 'Kind regards,',
    primary: resume?.design.primary ?? '#4f46e5', font: resume?.design.font ?? 'inter',
  };
}
export const newApplication = (patch: Partial<Application> = {}): Application => {
  const t = now();
  return {
    id: uid(), company: '', role: '', url: '', location: '', salary: '', status: 'saved', posting: '', contact: '', notes: '',
    followUp: '', interviewAt: '', outcome: '', resumeId: '', letterId: '', createdAt: t, updatedAt: t, ...patch,
  };
};

/** Tag on the document that mirrors the studio's master CV (profile / talent partners). */
export const MASTER_TAG = 'master-cv';
/** Closest New CV template for a studio (CvPaper) template, and back. */
const PAPER_TO_TPL: Record<string, TplId> = {
  'modern-tech': 'modern', 'executive-classic': 'classic', 'minimalist-creative': 'minimal', 'startup-compact': 'compact', 'ats-pro': 'classic',
  'split-banner': 'banner', 'timeline-eng': 'minimal', 'nordic-right': 'modern', 'bold-editorial': 'banner', 'modern-geometric': 'slate',
};
export const tplFromCvPaper = (id: string | null): TplId | null => (id && PAPER_TO_TPL[id]) || null;
const TPL_TO_PAPER: Record<TplId, TemplateId> = { classic: 'executive-classic', minimal: 'minimalist-creative', compact: 'startup-compact', modern: 'modern-tech', slate: 'modern-geometric', banner: 'split-banner' };
export const cvPaperFor = (t: TplId) => TPL_TO_PAPER[t];

/* ---------- one CV everywhere: the main CV ---------- */
/** The member's main CV (the resume tagged MASTER_TAG), if any. */
export const mainResumeOf = (s: Store): ResumeDoc | null =>
  s.docs.find((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt && d.tags.includes(MASTER_TAG)) ?? null;

/** Sections a CV (profile / upload) fills; every other section of the main CV is kept as it is. */
const CV_KINDS: SectionKind[] = ['summary', 'profiles', 'experience', 'education', 'skills'];
/** Same CV content? (compares only what a CV carries, never the design) */
export const sameCvContent = (a: CvData, b: CvData) => {
  const skillSet = (c: CvData) => [...new Set(c.skills.map((x) => x.trim().toLowerCase()))].sort();
  const pick = (c: CvData) => JSON.stringify([c.name, c.title, c.email, c.phone, c.location, c.summary, skillSet(c), c.experience, c.education]);
  return pick(a) === pick(b);
};

/**
 * Put a CV's content into a resume WITHOUT changing its style: design, photo, website
 * and any extra sections (projects, certificates…) stay; the CV's sections replace the
 * matching ones in place (same order, titles, columns), missing ones are added.
 */
export function applyCvContent(d: ResumeDoc, cv: CvData): ResumeDoc {
  const body = fromCvData(cv, d.design);
  const incoming = new Map(body.sections.map((x) => [x.kind, x]));
  // Skills keep the member's own layout: their sections and groups ("Frontend: React,
  // Angular") stay; skills the CV dropped are removed, new ones go where they fit.
  // Only a grouped CV (an upload with categories) replaces grouped sections outright.
  const want = cv.skills;
  const cvGroups = incoming.get('skills');
  incoming.delete('skills');
  const hasSkillsSection = d.sections.some((sec) => sec.kind === 'skills');
  const keep = (name: string) => !want.length || hasSkill(want, name);
  const sections = d.sections.map((sec) => {
    if (!CV_KINDS.includes(sec.kind)) return sec;
    if (sec.kind === 'skills') {
      if (cv.skillGroups?.length && isGrouped(sec) && cvGroups) return { ...sec, items: cvGroups.items };
      return {
        ...sec,
        items: sec.items
          .map((i) => (i.keywords?.trim() ? { ...i, keywords: splitSkills(i.keywords).filter(keep).join(', ') } : i))
          .filter((i) => i.keywords?.trim() || (i.title && (isGrouped(sec) ? false : keep(i.title)))),
      };
    }
    const next = incoming.get(sec.kind);
    incoming.delete(sec.kind);
    if (!next) return sec.kind === 'profiles' ? sec : { ...sec, items: [], text: '' };
    return { ...sec, items: next.items, text: next.text };
  });
  let out: ResumeBody = { ...d, sections: [...sections, ...incoming.values(), ...(!hasSkillsSection && cvGroups?.items.length ? [cvGroups] : [])] };
  if (hasSkillsSection) for (const sk of want) out = addSkillToResume(out, sk);
  return {
    ...d,
    basics: { ...body.basics, photo: d.basics.photo, website: d.basics.website },
    sections: out.sections,
  };
}

/** Make `cv` the main CV's content (version saved first); creates "Main CV" when there is none. */
export function withMainCv(s: Store, cv: CvData, versionName = 'Before CV update'): { store: Store; id: string; changed: boolean } {
  const main = mainResumeOf(s);
  if (main) {
    if (sameCvContent(toCvData(main), cv)) return { store: s, id: main.id, changed: false };
    const next = { ...applyCvContent(pushVersionOf(main, versionName), cv), updatedAt: now() };
    return { store: { ...s, docs: s.docs.map((x) => (x.id === main.id ? next : x)) }, id: main.id, changed: true };
  }
  // No main CV yet: keep the look of the CV the user edited last (classic only when there is none).
  const d = newResume('Main CV', fromCvData(cv, designOfNewest(s)));
  d.tags = [MASTER_TAG];
  return { store: { ...s, docs: [d, ...s.docs] }, id: d.id, changed: true };
}

/** The design of the most recently edited CV, or classic when there is none. */
export function designOfNewest(s: Store): Design {
  const last = s.docs
    .filter((x): x is ResumeDoc => x.kind === 'resume' && !x.deletedAt)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return last ? structuredClone(last.design) : defaultDesign('classic');
}

/** A copy of the main CV for one job: same design and sections, named for the job. */
export function tailoredCopy(main: ResumeDoc | null, cv: CvData, job: { id: string; title: string; company: string }, posting: string): ResumeDoc {
  const name = `CV for ${job.title}${job.company ? `, ${job.company}` : ''}`;
  const d = main ? newResume(name, structuredClone({ basics: main.basics, sections: main.sections, design: main.design })) : newResume(name, fromCvData(cv, defaultDesign('classic')));
  d.posting = posting;
  d.tags = ['tailored', `job:${job.id}`];
  return d;
}

export const resumeBody = (d: ResumeDoc): ResumeBody => structuredClone({ basics: d.basics, sections: d.sections, design: d.design });
export function pushVersionOf(d: ResumeDoc, name: string): ResumeDoc {
  const v = { id: uid(), name, at: now(), auto: false, data: resumeBody(d) };
  return { ...d, versions: [v, ...d.versions].slice(0, MAX_VERSIONS) };
}
export const letterBody = (d: LetterDoc): LetterBody => {
  const { id: _i, kind: _k, name: _n, tags: _t, createdAt: _c, updatedAt: _u, deletedAt: _d, versions: _v, ...body } = d;
  return structuredClone(body);
};

/* ================= storage ================= */
export const storeKey = (userId: string) => `huddle.resumeBuilder.v1.${userId}`;
/** Sync bookkeeping per device: the server revision this copy is based on, unsynced edits, first sync done. */
export interface SyncMeta { rev: number; pending: boolean; synced: boolean }
const metaKey = (userId: string) => `huddle.resumeBuilder.meta.v1.${userId}`;
export function loadMeta(userId: string): SyncMeta {
  try { return { rev: 0, pending: false, synced: false, ...JSON.parse(localStorage.getItem(metaKey(userId)) ?? '{}') }; } catch { return { rev: 0, pending: false, synced: false }; }
}
export function saveMeta(userId: string, m: SyncMeta) { try { localStorage.setItem(metaKey(userId), JSON.stringify(m)); } catch { /* ignore */ } }

/** Clean up any stored shape (this browser's copy or the server's) into a current Store. */
export function normalizeStore(s: Partial<Store> | null | undefined): Store {
  const cutoff = Date.now() - TRASH_DAYS * 864e5;
  const docs = (s?.docs ?? []).filter((d) => !d.deletedAt || Date.parse(d.deletedAt) > cutoff).map(normalizeDoc);
  return oneMainCv({ docs, apps: (s?.apps ?? []).map((a) => ({ ...newApplication(), ...a })) });
}
/**
 * Exactly one main CV. Two can appear when a second device (or an early page load)
 * created one before the account's copy arrived; the oldest is the member's real CV,
 * so it keeps the tag and its design, and the newer one becomes an ordinary CV.
 */
export function oneMainCv(s: Store): Store {
  const mains = s.docs.filter((d) => d.kind === 'resume' && !d.deletedAt && d.tags.includes(MASTER_TAG));
  if (mains.length < 2) return s;
  const keep = mains.reduce((a, b) => (String(a.createdAt) <= String(b.createdAt) ? a : b));
  return { ...s, docs: s.docs.map((d) => (d !== keep && mains.includes(d) ? { ...d, tags: d.tags.filter((t) => t !== MASTER_TAG) } : d)) };
}
export function loadStore(userId: string): Store {
  try {
    const raw = localStorage.getItem(storeKey(userId));
    return normalizeStore(raw ? (JSON.parse(raw) as Partial<Store>) : null);
  } catch { return { docs: [], apps: [] }; }
}
export function saveStore(userId: string, s: Store): boolean {
  try { localStorage.setItem(storeKey(userId), JSON.stringify(s)); return true; } catch { return false; }
}
/** Two copies of the workspace → one: per document / application, the newest edit wins. */
export function mergeStores(a: Store, b: Store): Store {
  const pick = <T extends { id: string; updatedAt: string }>(x: T[], y: T[]) => {
    const m = new Map<string, T>();
    for (const d of [...x, ...y]) { const cur = m.get(d.id); if (!cur || String(d.updatedAt) > String(cur.updatedAt)) m.set(d.id, d); }
    return [...m.values()].sort((p, q) => String(q.updatedAt).localeCompare(String(p.updatedAt)));
  };
  return oneMainCv({ docs: pick(a.docs, b.docs), apps: pick(a.apps, b.apps) });
}
function normalizeDoc(d: Doc): Doc {
  if (d.kind === 'letter') return { ...newLetter(), ...d };
  const r = d as ResumeDoc;
  return {
    ...newResume(), ...r,
    basics: { ...emptyBasics(), ...r.basics },
    design: { ...defaultDesign(), ...r.design },
    sections: (r.sections ?? []).map((s) => ({ ...newSection(s.kind), ...s, items: (s.items ?? []).map((i) => ({ ...emptyItem(), ...i })) })),
  };
}

/* ================= dates ================= */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES = MONTHS;
export function fmtDate(v: string, f: DateFmt): string {
  const m = /^(\d{4})(?:-(\d{2}))?/.exec(v || '');
  if (!m) return v || '';
  const [, y, mo] = m;
  if (f === 'YYYY' || !mo) return y;
  return f === 'MM/YYYY' ? `${mo}/${y}` : `${MONTHS[Number(mo) - 1] ?? ''} ${y}`.trim();
}
export function fmtRange(i: Pick<Item, 'start' | 'end' | 'current'>, f: DateFmt, kind?: 'range' | 'single'): string {
  if (kind === 'single') return fmtDate(i.start || i.end, f);
  const a = fmtDate(i.start, f);
  const b = i.current ? 'Present' : fmtDate(i.end, f);
  return a && b ? `${a} – ${b}` : a || b;
}
/** Best effort: "Jan 2020", "January 2020", "01/2020", "2020-01-15", "2020" → 'YYYY[-MM]'. */
export function parseDate(text: string): string {
  const s = (text || '').trim();
  let m = /^(\d{4})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{4})/.exec(s);
  if (m) return `${m[2]}-${m[1].padStart(2, '0')}`;
  m = /([A-Za-z]{3,})\.?\s+(\d{4})/.exec(s);
  if (m) {
    const i = MONTHS.findIndex((x) => m![1].slice(0, 3).toLowerCase() === x.toLowerCase());
    if (i >= 0) return `${m[2]}-${String(i + 1).padStart(2, '0')}`;
  }
  m = /(\d{4})/.exec(s);
  return m ? m[1] : '';
}
const isPresent = (s: string) => /present|current|now|till date|today/i.test(s || '');

/* ================= rich text (safe, no HTML) ================= */
export type Inline = { t: 'text' | 'b' | 'i' | 'a'; v: string; href?: string };
export type Block = { t: 'p' | 'ul'; lines: Inline[][] };
const BULLET = /^\s*(?:[-*•▪◦]|\d+[.)])\s+/;
export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > last) out.push({ t: 'text', v: s.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'b', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'i', v: m[2] });
    else out.push({ t: 'a', v: m[3], href: safeUrl(m[4]) });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ t: 'text', v: s.slice(last) });
  return out;
}
export function parseRich(s: string): Block[] {
  const blocks: Block[] = [];
  for (const raw of (s || '').split('\n')) {
    if (!raw.trim()) { blocks.push({ t: 'p', lines: [] }); continue; }
    const bullet = BULLET.test(raw);
    const line = parseInline(raw.replace(BULLET, ''));
    const prev = blocks[blocks.length - 1];
    const t = bullet ? 'ul' : 'p';
    if (prev && prev.t === t && prev.lines.length) prev.lines.push(line);
    else blocks.push({ t, lines: [line] });
  }
  return blocks.filter((b) => b.lines.length);
}
export const stripRich = (s: string) => (s || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1');
export function safeUrl(u: string): string {
  const s = (u || '').trim();
  if (!s) return '';
  if (/^mailto:|^tel:/i.test(s)) return s;
  const withProto = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  try { const x = new URL(withProto); return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : ''; } catch { return ''; }
}
export const bareUrl = (u: string) => (u || '').replace(/^https?:\/\//i, '').replace(/\/$/, '');

/* ================= conversions ================= */
const visible = (r: ResumeBody) => r.sections.filter((s) => !s.hidden);
const itemsOf = (r: ResumeBody, kind: SectionKind) => visible(r).filter((s) => s.kind === kind).flatMap((s) => s.items.filter((i) => !i.hidden));
export const summaryOf = (r: ResumeBody) => visible(r).find((s) => s.kind === 'summary')?.text ?? '';

const splitList = (s: string) => s.split(/[,;•\n]/).map((x) => x.trim()).filter(Boolean);
function skillsOf(items: Item[]): Pick<CvData, 'skills' | 'skillGroups'> {
  const grouped = items.some((i) => i.keywords?.trim());
  if (!grouped) return { skills: items.map((i) => i.title).filter(Boolean) };
  const skillGroups = items.filter((i) => i.title || i.keywords).map((i) => ({ category: i.title, items: i.keywords ?? '' }));
  const skills = [...new Set(items.flatMap((i) => (i.keywords?.trim() ? splitList(i.keywords) : i.title ? [i.title] : [])))];
  return { skills, skillGroups };
}

/** Resume → the studio's CvData (masterCV, public link, ATS engine). */
export function toCvData(r: ResumeBody): CvData {
  const f = r.design.dateFormat;
  const links = itemsOf(r, 'profiles').map((p) => bareUrl(p.url) || [p.title, p.subtitle].filter(Boolean).join(': ')).filter(Boolean);
  if (r.basics.website) links.unshift(bareUrl(r.basics.website));
  return {
    name: r.basics.name, title: r.basics.headline, email: r.basics.email, phone: r.basics.phone, location: r.basics.location,
    summary: stripRich(summaryOf(r)),
    // Grouped skills (title = category, keywords = the skills) come back as skill groups,
    // with the individual skills (not the category names) in the flat list.
    ...skillsOf(itemsOf(r, 'skills')),
    experience: itemsOf(r, 'experience').map((e) => ({
      title: e.title, company: e.subtitle, start: fmtDate(e.start, f), end: e.current ? 'Present' : fmtDate(e.end, f),
      description: stripRich(e.description), ...(e.keywords ? { stack: e.keywords } : {}),
    })),
    education: itemsOf(r, 'education').map((e) => ({ degree: e.title, school: e.subtitle, year: fmtDate(e.end || e.start, f) })),
    ...(links.length ? { links: links.join(' • ') } : {}),
  };
}

/* ---------- adding a skill where the member keeps their skills ---------- */
const isGrouped = (sec: Section) => sec.items.some((i) => i.keywords?.trim());
const sectionSkills = (sec: Section) => sec.items.flatMap((i) => (i.keywords?.trim() ? splitSkills(i.keywords) : i.title ? [i.title] : []));
/** Does the resume list this skill anywhere in a skills section? */
export const resumeHasSkill = (r: ResumeBody, skill: string) => r.sections.filter((s) => s.kind === 'skills').some((s) => hasSkill(sectionSkills(s), skill));

export interface SkillTarget { key: string; label: string; sectionId: string; itemId?: string }
/** Where a skill can go: each group of a grouped skills section, or a flat section itself. */
export function skillTargets(r: ResumeBody): SkillTarget[] {
  return r.sections.filter((s) => s.kind === 'skills').flatMap((s) => (isGrouped(s)
    ? s.items.filter((i) => i.title || i.keywords).map((i) => ({ key: `${s.id}:${i.id}`, label: i.title || s.title, sectionId: s.id, itemId: i.id }))
    : [{ key: s.id, label: s.title, sectionId: s.id }]));
}
/** The target a skill fits best (first skills section; best group inside it). */
export function suggestSkillTarget(r: ResumeBody, skill: string): SkillTarget | null {
  const sec = r.sections.find((s) => s.kind === 'skills');
  if (!sec) return null;
  if (!isGrouped(sec)) return { key: sec.id, label: sec.title, sectionId: sec.id };
  const items = sec.items.filter((i) => i.title || i.keywords);
  const i = bestGroupIndex(items.map((x) => ({ name: x.title, items: splitSkills(x.keywords) })), skill);
  const it = items[i];
  return it ? { key: `${sec.id}:${it.id}`, label: it.title || sec.title, sectionId: sec.id, itemId: it.id } : null;
}
/**
 * Add one skill to the member's own skills section: into the right group's keywords when
 * they group skills, as one entry when they don't. Never into every section, never a new
 * "Additional" group; only creates a Skills section when the resume has none.
 */
export function addSkillToResume(r: ResumeBody, skill: string, target?: SkillTarget | null): ResumeBody {
  const s = skill.trim();
  if (!s || resumeHasSkill(r, s)) return r;
  const t = target ?? suggestSkillTarget(r, s);
  if (!t) return { ...r, sections: [...r.sections, newSection('skills', { items: [emptyItem({ title: s })] })] };
  return {
    ...r,
    sections: r.sections.map((sec) => {
      if (sec.id !== t.sectionId) return sec;
      if (t.itemId) return { ...sec, items: sec.items.map((i) => (i.id === t.itemId ? { ...i, keywords: joinSkills(i.keywords ?? '', s) } : i)) };
      return { ...sec, items: [...sec.items, emptyItem({ title: s })] };
    }),
  };
}

/** CvData (master CV, parsed upload) → a resume body. */
export function fromCvData(cv: CvData, design: Design = defaultDesign()): ResumeBody {
  const skills = cv.skillGroups?.length
    ? cv.skillGroups.map((g) => emptyItem({ title: g.category, keywords: g.items }))
    : cv.skills.map((s) => emptyItem({ title: s }));
  const profiles = (cv.links || '').split('•').map((x) => x.trim()).filter((x) => x && /\./.test(x) && !/\s/.test(x)).map((x) => emptyItem({ title: x.split(/[./]/)[0], url: x }));
  return {
    basics: { ...emptyBasics(), name: cv.name, headline: cv.title, email: cv.email, phone: cv.phone, location: cv.location },
    design,
    sections: [
      newSection('summary', { text: cv.summary }),
      ...(profiles.length ? [newSection('profiles', { items: profiles })] : []),
      newSection('experience', {
        items: cv.experience.map((e) => emptyItem({
          title: e.title, subtitle: e.company, start: parseDate(e.start), end: isPresent(e.end) || isPresent(e.start) ? '' : parseDate(e.end),
          current: isPresent(e.end) || (!e.end && isPresent(e.start)), keywords: e.stack ?? '',
          description: (e.description || '').split('\n').map((l) => (l.trim() && !BULLET.test(l) ? `- ${l.trim()}` : l.replace(BULLET, '- '))).join('\n'),
        })),
      }),
      newSection('education', { items: cv.education.map((e) => emptyItem({ title: e.degree, subtitle: e.school, end: parseDate(e.year) })) }),
      newSection('skills', { items: skills }),
    ],
  };
}

/* ---------- JSON Resume (jsonresume.org) ---------- */
type Json = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') as Json[] : []);
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const hl = (summary: unknown, highlights: unknown) => [str(summary), ...list(highlights).map((h) => `- ${h}`)].filter(Boolean).join('\n');
const LEVELS: Record<string, number> = { beginner: 1, elementary: 1, basic: 2, intermediate: 3, advanced: 4, fluent: 4, expert: 5, master: 5, native: 5 };
const lvl = (s: string) => LEVELS[(s || '').toLowerCase().split(/\s/)[0]] ?? 0;

export function isJsonResume(j: Json) { return !!j.basics && (Array.isArray(j.work) || Array.isArray(j.education) || Array.isArray(j.skills)); }
export function fromJsonResume(j: Json): ResumeBody {
  const b = (j.basics && typeof j.basics === 'object' ? j.basics : {}) as Json;
  const loc = (b.location && typeof b.location === 'object' ? b.location : {}) as Json;
  const range = (x: Json) => ({ start: parseDate(str(x.startDate)), end: parseDate(str(x.endDate)), current: !!x.startDate && !x.endDate });
  const sec = (kind: SectionKind, items: Item[]) => (items.length ? [newSection(kind, { items })] : []);
  return {
    basics: {
      ...emptyBasics(), name: str(b.name), headline: str(b.label), email: str(b.email), phone: str(b.phone), website: str(b.url), photo: safeUrl(str(b.image)) ? str(b.image) : '',
      location: [str(loc.city), str(loc.region), str(loc.countryCode)].filter(Boolean).join(', ') || str(loc.address),
    },
    design: defaultDesign(),
    sections: [
      newSection('summary', { text: str(b.summary) }),
      ...sec('profiles', arr(b.profiles).map((p) => emptyItem({ title: str(p.network), subtitle: str(p.username), url: str(p.url) }))),
      ...sec('experience', arr(j.work).map((w) => emptyItem({ title: str(w.position), subtitle: str(w.name || w.company), location: str(w.location), url: str(w.url), ...range(w), description: hl(w.summary, w.highlights) }))),
      ...sec('education', arr(j.education).map((e) => emptyItem({ title: [str(e.studyType), str(e.area)].filter(Boolean).join(', '), subtitle: str(e.institution), url: str(e.url), ...range(e), keywords: [str(e.score), ...list(e.courses)].filter(Boolean).join(', ') }))),
      ...sec('skills', arr(j.skills).map((s) => emptyItem({ title: str(s.name), subtitle: str(s.level), level: lvl(str(s.level)), keywords: list(s.keywords).join(', ') }))),
      ...sec('languages', arr(j.languages).map((s) => emptyItem({ title: str(s.language), subtitle: str(s.fluency), level: lvl(str(s.fluency)) }))),
      ...sec('projects', arr(j.projects).map((p) => emptyItem({ title: str(p.name), subtitle: list(p.roles).join(', '), url: str(p.url), ...range(p), keywords: list(p.keywords).join(', '), description: hl(p.description, p.highlights) }))),
      ...sec('certifications', arr(j.certificates).map((c) => emptyItem({ title: str(c.name), subtitle: str(c.issuer), start: parseDate(str(c.date)), url: str(c.url) }))),
      ...sec('awards', arr(j.awards).map((a) => emptyItem({ title: str(a.title), subtitle: str(a.awarder), start: parseDate(str(a.date)), description: str(a.summary) }))),
      ...sec('publications', arr(j.publications).map((p) => emptyItem({ title: str(p.name), subtitle: str(p.publisher), start: parseDate(str(p.releaseDate)), url: str(p.url), description: str(p.summary) }))),
      ...sec('volunteer', arr(j.volunteer).map((v) => emptyItem({ title: str(v.position), subtitle: str(v.organization), url: str(v.url), ...range(v), description: hl(v.summary, v.highlights) }))),
      ...sec('interests', arr(j.interests).map((i) => emptyItem({ title: str(i.name), keywords: list(i.keywords).join(', ') }))),
      ...sec('references', arr(j.references).map((r) => emptyItem({ title: str(r.name), description: str(r.reference) }))),
    ],
  };
}
export function toJsonResume(r: ResumeBody): Json {
  const it = (k: SectionKind) => itemsOf(r, k);
  const split = (d: string) => {
    const lines = stripRich(d).split('\n').map((l) => l.trim()).filter(Boolean);
    return { summary: lines.filter((l) => !BULLET.test(l)).join(' '), highlights: lines.filter((l) => BULLET.test(l)).map((l) => l.replace(BULLET, '')) };
  };
  const end = (i: Item) => (i.current ? undefined : i.end || undefined);
  const kw = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
  return {
    $schema: 'https://raw.githubusercontent.com/jsonresume/resume-schema/v1.0.0/schema.json',
    basics: {
      name: r.basics.name, label: r.basics.headline, email: r.basics.email, phone: r.basics.phone, url: r.basics.website,
      summary: stripRich(summaryOf(r)), location: { address: r.basics.location },
      profiles: it('profiles').map((p) => ({ network: p.title, username: p.subtitle, url: safeUrl(p.url) })),
    },
    work: it('experience').map((e) => ({ name: e.subtitle, position: e.title, location: e.location, url: safeUrl(e.url) || undefined, startDate: e.start || undefined, endDate: end(e), ...split(e.description) })),
    education: it('education').map((e) => ({ institution: e.subtitle, area: e.title, startDate: e.start || undefined, endDate: end(e), score: e.keywords || undefined })),
    skills: it('skills').map((s) => ({ name: s.title, level: s.subtitle || undefined, keywords: kw(s.keywords) })),
    languages: it('languages').map((s) => ({ language: s.title, fluency: s.subtitle })),
    projects: it('projects').map((p) => ({ name: p.title, roles: p.subtitle ? [p.subtitle] : [], url: safeUrl(p.url) || undefined, startDate: p.start || undefined, endDate: end(p), keywords: kw(p.keywords), description: split(p.description).summary, highlights: split(p.description).highlights })),
    certificates: it('certifications').map((c) => ({ name: c.title, issuer: c.subtitle, date: c.start || c.end || undefined, url: safeUrl(c.url) || undefined })),
    awards: it('awards').map((a) => ({ title: a.title, awarder: a.subtitle, date: a.start || undefined, summary: stripRich(a.description) })),
    publications: it('publications').map((p) => ({ name: p.title, publisher: p.subtitle, releaseDate: p.start || undefined, url: safeUrl(p.url) || undefined, summary: stripRich(p.description) })),
    volunteer: it('volunteer').map((v) => ({ organization: v.subtitle, position: v.title, startDate: v.start || undefined, endDate: end(v), ...split(v.description) })),
    interests: it('interests').map((i) => ({ name: i.title, keywords: kw(i.keywords) })),
    references: it('references').map((x) => ({ name: x.title, reference: stripRich(x.description) })),
  };
}

/* ---------- LinkedIn data export (ZIP or the CSV files inside it) ---------- */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  // LinkedIn puts a "Notes:" preamble above some tables; the header is the first row with 2+ cells.
  const start = rows.findIndex((r) => r.filter((x) => x.trim()).length >= 2 || /^(Name|Title)$/i.test(r[0] ?? ''));
  if (start < 0) return [];
  const head = rows[start].map((h) => h.trim());
  return rows.slice(start + 1).filter((r) => r.some((x) => x.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
/** files: CSV file name → CSV text (Profile.csv, Positions.csv, Education.csv, Skills.csv, …). */
export function fromLinkedIn(files: Record<string, string>): ResumeBody | null {
  const get = (name: string) => {
    const key = Object.keys(files).find((k) => k.split('/').pop()!.toLowerCase() === name.toLowerCase());
    return key ? parseCsv(files[key]) : [];
  };
  const profile = get('Profile.csv')[0];
  const positions = get('Positions.csv');
  const education = get('Education.csv');
  const skills = get('Skills.csv');
  if (!profile && !positions.length && !education.length && !skills.length) return null;
  const email = get('Email Addresses.csv')[0]?.['Email Address'] ?? '';
  const phone = get('PhoneNumbers.csv')[0]?.Number ?? '';
  const sec = (kind: SectionKind, items: Item[]) => (items.length ? [newSection(kind, { items })] : []);
  const range = (r: Record<string, string>, a: string, b: string) => ({ start: parseDate(r[a]), end: parseDate(r[b]), current: !!r[a] && !r[b] });
  const websites = (profile?.Websites ?? '').replace(/^\[|\]$/g, '').split(',').map((x) => x.replace(/^[A-Z]+:/i, '').trim()).filter(Boolean);
  return {
    basics: {
      ...emptyBasics(), name: [profile?.['First Name'], profile?.['Last Name']].filter(Boolean).join(' '), headline: profile?.Headline ?? '',
      location: profile?.['Geo Location'] ?? profile?.Address ?? '', email, phone, website: websites[0] ?? '',
    },
    design: defaultDesign(),
    sections: [
      newSection('summary', { text: profile?.Summary ?? '' }),
      ...sec('experience', positions.map((p) => emptyItem({ title: p.Title, subtitle: p['Company Name'], location: p.Location, ...range(p, 'Started On', 'Finished On'), description: (p.Description ?? '').split(/\n+/).filter(Boolean).map((l) => (BULLET.test(l) ? l.replace(BULLET, '- ') : `- ${l}`)).join('\n') }))),
      ...sec('education', education.map((e) => emptyItem({ title: e['Degree Name'], subtitle: e['School Name'], ...range(e, 'Start Date', 'End Date'), description: [e.Notes, e.Activities].filter(Boolean).join('\n') }))),
      ...sec('skills', skills.map((s) => emptyItem({ title: s.Name }))),
      ...sec('languages', get('Languages.csv').map((l) => emptyItem({ title: l.Name, subtitle: (l.Proficiency ?? '').replace(/ proficiency$/i, '') }))),
      ...sec('certifications', get('Certifications.csv').map((c) => emptyItem({ title: c.Name, subtitle: c.Authority, start: parseDate(c['Started On']), url: c.Url }))),
      ...sec('projects', get('Projects.csv').map((p) => emptyItem({ title: p.Title, url: p.Url, ...range(p, 'Started On', 'Finished On'), description: p.Description }))),
      ...sec('volunteer', get('Volunteering.csv').map((v) => emptyItem({ title: v.Role, subtitle: v['Company Name'], ...range(v, 'Started On', 'Finished On'), description: v.Description }))),
      ...sec('awards', get('Honors.csv').map((h) => emptyItem({ title: h.Title, subtitle: h.Issuer, start: parseDate(h['Issued On']), description: h.Description }))),
      ...sec('publications', get('Publications.csv').map((p) => emptyItem({ title: p.Name, subtitle: p.Publisher, start: parseDate(p['Published On']), url: p.Url, description: p.Description }))),
    ],
  };
}

/* ================= plain text / Markdown / Word ================= */
export function itemLines(s: Section, i: Item, f: DateFmt) {
  const k = KINDS[s.kind];
  const when = fmtRange(i, f, k.dates);
  return { head: [i.title, i.subtitle].filter(Boolean).join(' · '), meta: [when, i.location].filter(Boolean).join(' | '), url: i.url, keywords: i.keywords, desc: stripRich(i.description) };
}
/** What applicant-tracking software reads: the text, in reading order, no styling. */
export function toPlainText(r: ResumeBody): string {
  const b = r.basics;
  const out = [b.name, b.headline, [b.email, b.phone, b.location, bareUrl(b.website)].filter(Boolean).join(' | ')];
  for (const s of visible(r)) {
    if (s.kind === 'summary') { if (s.text.trim()) out.push('', s.title.toUpperCase(), stripRich(s.text)); continue; }
    const items = s.items.filter((i) => !i.hidden);
    if (!items.length) continue;
    out.push('', s.title.toUpperCase());
    for (const i of items) {
      const l = itemLines(s, i, r.design.dateFormat);
      out.push([l.head, l.meta].filter(Boolean).join(' | '));
      if (l.keywords) out.push(l.keywords);
      if (l.url) out.push(bareUrl(l.url));
      if (l.desc) out.push(l.desc.replace(/^\s*[-*•]\s+/gm, '• '));
    }
  }
  return out.filter((x) => x !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export function toMarkdown(r: ResumeBody): string {
  const b = r.basics;
  const out = [`# ${b.name || 'Resume'}`];
  if (b.headline) out.push(`**${b.headline}**`);
  const contact = [b.email, b.phone, b.location, b.website && `[${bareUrl(b.website)}](${safeUrl(b.website)})`].filter(Boolean);
  if (contact.length) out.push(contact.join(' · '));
  for (const s of visible(r)) {
    if (s.kind === 'summary') { if (s.text.trim()) out.push('', `## ${s.title}`, '', s.text.trim()); continue; }
    const items = s.items.filter((i) => !i.hidden);
    if (!items.length) continue;
    out.push('', `## ${s.title}`);
    for (const i of items) {
      const l = itemLines(s, i, r.design.dateFormat);
      out.push('', `### ${l.head || 'Untitled'}`);
      if (l.meta) out.push(`*${l.meta}*`);
      if (i.url) out.push(`[${bareUrl(i.url)}](${safeUrl(i.url)})`);
      if (i.keywords) out.push(`**${KINDS[s.kind].keywords ?? 'Keywords'}:** ${i.keywords}`);
      if (i.description.trim()) out.push('', i.description.trim().replace(/^\s*[•▪◦]\s+/gm, '- '));
    }
  }
  return out.join('\n') + '\n';
}
export function letterSender(l: LetterBody, docs: Doc[]): Basics {
  const r = l.resumeId ? docs.find((d) => d.id === l.resumeId && d.kind === 'resume') as ResumeDoc | undefined : undefined;
  return r ? r.basics : l.sender;
}
export function letterText(l: LetterBody, docs: Doc[]): string {
  const s = letterSender(l, docs);
  return [
    s.name, [s.email, s.phone, s.location].filter(Boolean).join(' | '), '',
    l.date ? new Date(l.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '', '',
    l.recipient, l.company, l.address, '',
    l.subject ? `Re: ${l.subject}` : '', '',
    l.greeting, '', stripRich(l.body), '', l.closing, s.name,
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const letterMarkdown = (l: LetterBody, docs: Doc[]) => letterText(l, docs).replace(/^Re: (.*)$/m, '**Re: $1**') + '\n';

/* ---------- DOCX (minimal WordprocessingML, zipped with fflate) ---------- */
const xml = (s: string) => (s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
type Para = { text: Inline[]; style?: 'Title' | 'Subtitle' | 'Heading1' | 'Heading2' | 'Meta'; bullet?: boolean };
const run = (x: Inline, color?: string) => `<w:r><w:rPr>${x.t === 'b' ? '<w:b/>' : ''}${x.t === 'i' ? '<w:i/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}</w:rPr><w:t xml:space="preserve">${xml(x.v)}</w:t></w:r>`;
function paraXml(p: Para): string {
  const props = `${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.bullet ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}`;
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${p.text.map((x) => run(x)).join('')}</w:p>`;
}
const T = (v: string): Inline[] => [{ t: 'text', v }];
export function resumeParas(r: ResumeBody): Para[] {
  const b = r.basics;
  const ps: Para[] = [{ text: T(b.name || 'Resume'), style: 'Title' }];
  if (b.headline) ps.push({ text: T(b.headline), style: 'Subtitle' });
  const contact = [b.email, b.phone, b.location, bareUrl(b.website)].filter(Boolean).join('  |  ');
  if (contact) ps.push({ text: T(contact), style: 'Meta' });
  const rich = (d: string) => {
    for (const blk of parseRich(d)) for (const line of blk.lines) ps.push({ text: line, bullet: blk.t === 'ul' });
  };
  for (const s of visible(r)) {
    if (s.kind === 'summary') { if (s.text.trim()) { ps.push({ text: T(s.title), style: 'Heading1' }); rich(s.text); } continue; }
    const items = s.items.filter((i) => !i.hidden);
    if (!items.length) continue;
    ps.push({ text: T(s.title), style: 'Heading1' });
    for (const i of items) {
      const l = itemLines(s, i, r.design.dateFormat);
      ps.push({ text: T(l.head || 'Untitled'), style: 'Heading2' });
      const meta = [l.meta, bareUrl(i.url)].filter(Boolean).join('  |  ');
      if (meta) ps.push({ text: T(meta), style: 'Meta' });
      if (i.keywords) ps.push({ text: [{ t: 'b', v: `${KINDS[s.kind].keywords ?? 'Keywords'}: ` }, { t: 'text', v: i.keywords }] });
      rich(i.description);
    }
  }
  return ps;
}
export const letterParas = (l: LetterBody, docs: Doc[]): Para[] => {
  const out: Para[] = [];
  const text = letterText({ ...l, body: '' }, docs).split('\n');
  const greetIdx = text.indexOf(l.greeting);
  for (const line of text.slice(0, greetIdx + 1)) out.push({ text: T(line), style: line === text[0] ? 'Heading2' : undefined });
  for (const blk of parseRich(l.body)) for (const line of blk.lines) out.push({ text: line, bullet: blk.t === 'ul' });
  out.push({ text: T('') }, { text: T(l.closing) }, { text: T(letterSender(l, docs).name) });
  return out;
};
export async function buildDocx(paras: Para[], opts: { title: string; color: string; font: string; page: 'a4' | 'letter' }): Promise<Blob> {
  const { zipSync, strToU8 } = await import('fflate');
  const color = (opts.color || '#1f2937').replace('#', '').slice(0, 6);
  const font = xml(opts.font.split(',')[0].replace(/"/g, '').trim() || 'Calibri');
  const size = opts.page === 'letter' ? '<w:pgSz w:w="12240" w:h="15840"/>' : '<w:pgSz w:w="11906" w:h="16838"/>';
  const body = paras.map(paraXml).join('');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const style = (id: string, name: string, rpr: string, ppr = '') => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(opts.title)}</dc:title><dc:creator>huddlex Resume</dc:creator></cp:coreProperties>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}"/><w:sz w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${style('Title', 'Title', `<w:b/><w:sz w:val="40"/><w:color w:val="${color}"/>`)}${style('Subtitle', 'Subtitle', '<w:sz w:val="24"/>')}${style('Meta', 'Meta', '<w:color w:val="666666"/><w:sz w:val="19"/>')}${style('Heading1', 'heading 1', `<w:b/><w:caps/><w:sz w:val="24"/><w:color w:val="${color}"/>`, `<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${color}"/></w:pBdr>`)}${style('Heading2', 'heading 2', '<w:b/><w:sz w:val="22"/>', '<w:keepNext/><w:spacing w:before="120" w:after="20"/>')}</w:styles>`,
    'word/numbering.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="240"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr>${size}<w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  };
  const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
  return new Blob([zipped as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ================= checks ================= */
export type Severity = 'error' | 'warn' | 'tip';
export interface Finding { id: string; severity: Severity; text: string; sectionId?: string; itemId?: string; line?: number }
const WEAK = /^(responsible for|worked on|helped|assisted|involved in|tasked with|duties included|handled various)/i;
const FIRST_PERSON = /\b(I|me|my|myself)\b/;
const PASSIVE = /\b(was|were|been|being)\s+\w+ed\b/i;
const words = (s: string) => (s.match(/\S+/g) ?? []).length;

export function readabilityChecks(r: ResumeBody): Finding[] {
  const out: Finding[] = [];
  const b = r.basics;
  const add = (f: Omit<Finding, 'id'>) => out.push({ id: `${out.length}`, ...f });
  if (!b.name.trim()) add({ severity: 'error', text: 'Add your full name at the top.' });
  if (!b.email.trim()) add({ severity: 'error', text: 'Add an email address so talent partners can reply.' });
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) add({ severity: 'error', text: `"${b.email}" doesn't look like a valid email address.` });
  if (!b.phone.trim()) add({ severity: 'warn', text: 'Add a phone number. It also becomes your public CV link.' });
  if (!b.headline.trim()) add({ severity: 'warn', text: 'Add a headline (the role you want), it is the first thing ATS and talent partners match on.' });
  const vis = visible(r);
  const sum = vis.find((s) => s.kind === 'summary');
  const sw = words(stripRich(sum?.text ?? ''));
  if (!sum || !sw) add({ severity: 'warn', text: 'Add a 2–4 line summary of who you are and what you are great at.', sectionId: sum?.id });
  else if (sw < 25) add({ severity: 'tip', text: `Your summary is short (${sw} words). Aim for 40–90 words.`, sectionId: sum.id });
  else if (sw > 120) add({ severity: 'warn', text: `Your summary is long (${sw} words). Keep it under 120 words.`, sectionId: sum.id });
  if (FIRST_PERSON.test(stripRich(sum?.text ?? ''))) add({ severity: 'tip', text: 'Drop "I / my" from the summary; resumes read better without first person.', sectionId: sum?.id });
  if (!vis.some((s) => s.kind === 'experience' && s.items.some((i) => !i.hidden))) add({ severity: 'warn', text: 'No work experience yet. Add jobs, internships or freelance work.' });
  if (!vis.some((s) => s.kind === 'skills' && s.items.some((i) => !i.hidden))) add({ severity: 'warn', text: 'Add a Skills section, it is where ATS looks for keywords.' });
  if (!vis.some((s) => s.kind === 'education' && s.items.some((i) => !i.hidden))) add({ severity: 'tip', text: 'Add your education (degree, school, year).' });

  for (const s of vis) {
    const k = KINDS[s.kind];
    for (const i of s.items) {
      if (i.hidden) continue;
      const name = i.title || i.subtitle || 'an entry';
      if (!i.title.trim() && s.kind !== 'summary') add({ severity: 'warn', text: `An entry in ${s.title} has no ${k.title.toLowerCase()}.`, sectionId: s.id, itemId: i.id });
      if (k.dates === 'range' && (s.kind === 'experience' || s.kind === 'education') && !i.start && !i.end && !i.current) add({ severity: 'warn', text: `"${name}" has no dates.`, sectionId: s.id, itemId: i.id });
      if (k.dates === 'range' && i.start && i.end && !i.current && i.end < i.start) add({ severity: 'error', text: `"${name}" ends before it starts.`, sectionId: s.id, itemId: i.id });
      if (/\[[^\]]+\]/.test(i.description + i.title + i.subtitle)) add({ severity: 'error', text: `"${name}" still has a [placeholder] to replace.`, sectionId: s.id, itemId: i.id });
      if (k.url && i.url && !safeUrl(i.url)) add({ severity: 'warn', text: `The link on "${name}" isn't a valid web address.`, sectionId: s.id, itemId: i.id });
      if (s.kind !== 'experience' && s.kind !== 'projects' && s.kind !== 'volunteer') continue;
      const lines = i.description.split('\n');
      const bullets = lines.filter((l) => l.trim());
      if (s.kind === 'experience' && !bullets.length) add({ severity: 'warn', text: `"${name}": add 2–5 bullet points on what you achieved.`, sectionId: s.id, itemId: i.id });
      if (s.kind === 'experience' && bullets.length > 8) add({ severity: 'tip', text: `"${name}" has ${bullets.length} bullets. Keep the best 3–6.`, sectionId: s.id, itemId: i.id });
      if (s.kind === 'experience' && bullets.length && !bullets.some((l) => /\d/.test(l))) add({ severity: 'tip', text: `"${name}": add a number (%, ₹, time saved, team size) to show impact.`, sectionId: s.id, itemId: i.id });
      lines.forEach((raw, n) => {
        const l = stripRich(raw.replace(BULLET, '')).trim();
        if (!l) return;
        const w = words(l);
        if (w > 38) add({ severity: 'warn', text: `Line ${n + 1} of "${name}" is ${w} words. Split it or cut to under 30.`, sectionId: s.id, itemId: i.id, line: n + 1 });
        if (WEAK.test(l)) add({ severity: 'tip', text: `Line ${n + 1} of "${name}" starts weakly ("${l.split(' ').slice(0, 2).join(' ')}…"). Start with an action verb: Led, Built, Cut, Grew.`, sectionId: s.id, itemId: i.id, line: n + 1 });
        if (FIRST_PERSON.test(l)) add({ severity: 'tip', text: `Line ${n + 1} of "${name}" uses first person ("I / my").`, sectionId: s.id, itemId: i.id, line: n + 1 });
        if (PASSIVE.test(l)) add({ severity: 'tip', text: `Line ${n + 1} of "${name}" reads passive ("${PASSIVE.exec(l)![0]}"). Say what you did.`, sectionId: s.id, itemId: i.id, line: n + 1 });
      });
    }
  }
  return out;
}

const STOP = new Set(('a an and are as at be by for from has have in is it its of on or our that the to was were will with you your we us they this these those their them who whom what which when where why how all any can may must should would could also more most other such than then there into over under about across per via etc able ability strong good great excellent work working job role candidate team teams company years year experience experienced including include includes within using use used new well looking join plus nice preferred required requirements responsibilities responsible skills skill knowledge understanding etc ' +
  'apply applicant position opportunity day days week weeks month months help helping make making ensure ensuring support supporting based environment one two three').split(' '));
/** Top keywords from a job posting (single words + frequent two-word phrases). */
export function jobKeywords(posting: string, max = 30): string[] {
  const text = posting.toLowerCase().replace(/[^a-z0-9+#./\s-]/g, ' ');
  const toks = text.split(/\s+/).map((t) => t.replace(/^[^a-z0-9#+]+|[^a-z0-9#+]+$/g, '')).filter((t) => t.length > 1 && !STOP.has(t) && !/^\d+$/.test(t));
  const freq = new Map<string, number>();
  toks.forEach((t, i) => {
    freq.set(t, (freq.get(t) ?? 0) + 1);
    const n = toks[i + 1];
    if (n) freq.set(`${t} ${n}`, (freq.get(`${t} ${n}`) ?? 0) + 0.9);
  });
  const ranked = [...freq.entries()].filter(([k, v]) => (k.includes(' ') ? v >= 1.8 : v >= 1 && k.length > 2)).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  const out: string[] = [];
  for (const [k] of ranked) {
    if (out.length >= max) break;
    if (k.includes(' ') || !out.some((o) => o.includes(' ') && o.split(' ').includes(k))) out.push(k);
  }
  return out;
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function keywordMatch(r: ResumeBody, posting: string) {
  const text = toPlainText(r).toLowerCase();
  const kws = jobKeywords(posting);
  const has = (k: string) => new RegExp(`(^|[^a-z0-9])${esc(k)}($|[^a-z0-9])`, 'i').test(text);
  const matched = kws.filter(has);
  const missing = kws.filter((k) => !has(k));
  return { keywords: kws, matched, missing, score: kws.length ? Math.round((matched.length / kws.length) * 100) : 0 };
}

/* ================= misc ================= */
export function fileBase(name: string) { return (name || 'resume').trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'resume'; }
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const saveText = (text: string, name: string, type = 'text/plain') => saveBlob(new Blob([text], { type: `${type};charset=utf-8` }), name);

/** Draft a cover letter from a resume and an optional job posting (no AI, no invented facts). */
export function draftLetter(r: ResumeBody, job: { company: string; role: string; posting: string }): string {
  const exp = itemsOf(r, 'experience');
  const latest = exp[0];
  const skills = itemsOf(r, 'skills').map((s) => s.title).filter(Boolean);
  const m = job.posting.trim() ? keywordMatch(r, job.posting).matched.slice(0, 5) : skills.slice(0, 5);
  const wins = exp.flatMap((e) => e.description.split('\n')).map((l) => stripRich(l.replace(BULLET, '')).trim()).filter((l) => /\d/.test(l)).slice(0, 2);
  const role = job.role || r.basics.headline || 'this role';
  const company = job.company || 'your team';
  return [
    `I am writing to apply for the ${role} position at ${company}.${r.basics.headline ? ` As a ${r.basics.headline}` : ''}${latest ? `${r.basics.headline ? ',' : ' I am'} currently ${latest.current ? 'working' : 'most recently worked'} as ${latest.title}${latest.subtitle ? ` at ${latest.subtitle}` : ''},` : ''} I would bring hands-on experience that matches what you are looking for.`,
    '',
    m.length ? `My background covers ${m.join(', ')}, which line up closely with the requirements of this role.` : '',
    wins.length ? 'A few results I am proud of:' : '',
    ...wins.map((w) => `- ${w}`),
    '',
    `I would welcome the chance to discuss how I can help ${company}. Thank you for your time and consideration.`,
  ].filter((x, i, a) => x || (a[i - 1] ?? '') !== '').join('\n').trim();
}

export function icsFor(apps: Application[]): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = (d: Date) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const line = (s: string) => s.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const ev: string[] = [];
  for (const a of apps) {
    if (a.interviewAt) {
      const d = new Date(a.interviewAt);
      if (!isNaN(+d)) ev.push(['BEGIN:VEVENT', `UID:${a.id}-interview@huddle`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(d)}`, `DTEND:${stamp(new Date(+d + 3600e3))}`, `SUMMARY:${line(`Interview: ${a.role} at ${a.company}`)}`, `DESCRIPTION:${line(a.notes)}`, 'END:VEVENT'].join('\r\n'));
    }
    if (a.followUp) ev.push(['BEGIN:VEVENT', `UID:${a.id}-followup@huddle`, `DTSTAMP:${stamp(new Date())}`, `DTSTART;VALUE=DATE:${a.followUp.replace(/-/g, '')}`, `SUMMARY:${line(`Follow up: ${a.role} at ${a.company}`)}`, 'END:VEVENT'].join('\r\n'));
  }
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//huddlex//Resume Builder//EN', ...ev, 'END:VCALENDAR'].join('\r\n');
}
export const APP_CSV_COLS: (keyof Application)[] = ['company', 'role', 'status', 'location', 'salary', 'url', 'contact', 'followUp', 'interviewAt', 'outcome', 'notes', 'createdAt'];
export function appsToCsv(apps: Application[]): string {
  const cell = (v: string) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [APP_CSV_COLS.join(','), ...apps.map((a) => APP_CSV_COLS.map((k) => cell(String(a[k] ?? ''))).join(','))].join('\r\n');
}
export function appsFromCsv(text: string): Application[] {
  const statusIds = STATUSES.map((s) => s.id) as string[];
  return parseCsv(text).map((r) => {
    const pick = (k: string) => r[k] ?? r[k[0].toUpperCase() + k.slice(1)] ?? '';
    const status = pick('status').toLowerCase();
    return newApplication({
      company: pick('company'), role: pick('role') || pick('title'), location: pick('location'), salary: pick('salary'), url: pick('url'),
      contact: pick('contact'), followUp: pick('followUp'), interviewAt: pick('interviewAt'), outcome: pick('outcome'), notes: pick('notes'),
      status: (statusIds.includes(status) ? status : 'saved') as AppStatus,
    });
  }).filter((a) => a.company || a.role);
}

/** Every listed skill with a way to remove it (flat entries and skills inside groups). */
export function listedSkills(r: ResumeBody): { key: string; name: string; group?: string; remove: (b: ResumeBody) => ResumeBody }[] {
  return r.sections.filter((s) => s.kind === 'skills').flatMap((sec) => sec.items.flatMap((it) => {
    if (it.keywords?.trim()) {
      return splitSkills(it.keywords).map((name) => ({
        key: `${it.id}:${name}`, name, group: it.title,
        remove: (b: ResumeBody) => ({ ...b, sections: b.sections.map((x) => (x.id !== sec.id ? x : { ...x, items: x.items.map((y) => (y.id !== it.id ? y : { ...y, keywords: splitSkills(y.keywords).filter((k) => k !== name).join(', ') })) })) }),
      }));
    }
    return it.title ? [{ key: it.id, name: it.title, remove: (b: ResumeBody) => ({ ...b, sections: b.sections.map((x) => (x.id !== sec.id ? x : { ...x, items: x.items.filter((y) => y.id !== it.id) })) }) }] : [];
  }));
}
