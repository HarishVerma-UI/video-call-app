// masterCV — the single source of truth for the Resume studio.
//
// One CV object + its metadata lives here. Every screen (Dashboard, CV Generator,
// AI CV Builder, Expert review modal, My Profile & Sync, the status bar) reads and
// writes THIS copy, so they can never disagree. The ATS score and the 70% job
// readiness are derived from it on every change.
//
// Relationship with the server profile (ProfileContext, used by Jobs etc.):
//   • masterCV starts as a copy of the saved profile and follows it while unchanged
//   • uploading a CV saves to the profile immediately, then masterCV re-syncs
//   • edits / samples / AI drafts mark masterCV "unsaved" until "Save & sync"
//   • unsaved work survives navigation and reloads (sessionStorage, per member)
import type { Profile } from '@vca/shared';
import { profileCompletion } from '@vca/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useProfile } from '../../profile/ProfileContext';
import { atsScore, roleById, type AtsResult } from './ats';
import type { CvData } from './CvPaper';

export type CvSource = 'empty' | 'profile' | 'upload' | 'sample' | 'ai' | 'edited';
export interface MasterMeta {
  fileName: string;
  hasUploadedCV: boolean;
  lastSyncedAt: string | null;
  source: CvSource;
  /** Changes not yet saved to the profile. */
  dirty: boolean;
  /** Target role for ATS keywords; null = detect from the headline. */
  roleId: string | null;
}

export const EMPTY_CV: CvData = { name: '', title: '', email: '', phone: '', location: '', summary: '', skills: [], experience: [], education: [] };

/** CV fields from the saved profile. */
export function cvFromProfile(p: Profile, fallback: Pick<CvData, 'name' | 'email'>): CvData {
  return {
    name: p.name || fallback.name,
    title: p.headline ?? '',
    email: p.email || fallback.email,
    phone: p.mobile ?? '',
    location: p.location ?? '',
    summary: p.bio ?? '',
    skills: p.skills ?? [],
    experience: p.experience ?? [],
    education: p.education ?? [],
  };
}
const metaFromProfile = (p: Profile, roleId: string | null): MasterMeta => ({
  fileName: p.hasCv ? (p.cvName || 'CV attached') : '',
  hasUploadedCV: !!p.hasCv,
  lastSyncedAt: p.updatedAt ?? new Date().toISOString(),
  source: p.headline || p.skills?.length || p.experience?.length ? 'profile' : 'empty',
  dirty: false,
  roleId,
});

/* ---------- demo personas ----------
 * Realistic starting points (ATS ≈ 50–65) so members can see the analyzer raise the score. */
export interface Persona { id: string; label: string; roleId: string; cv: CvData }
// Recruiter-grade demo CVs across industries. Loading one drops an EDITABLE COPY
// into the working CV (marked as a sample, never saved to the member's profile) —
// the constant itself is never mutated, so the demo stays static.
export const PERSONAS: Persona[] = [
  {
    id: 'tech', label: 'Tech: Senior Front-End / AI Lead', roleId: 'frontend',
    cv: {
      name: 'Harish Kumar Verma', title: 'Senior UI / Front-End Developer · Angular & AI Technical Lead',
      email: 'harish.verma@example.com', phone: '+91 90000 00001', location: 'Bengaluru, Karnataka, India',
      links: 'linkedin.com/in/your-handle • github.com/your-handle • Notice: Immediate / 15 Days',
      summary: 'Results-driven UI / Front-End Architect with 10+ years designing scalable web applications, Micro Frontend architectures (Module Federation, Nx Monorepo), and LLM / Agentic AI workflows in product-based environments.',
      skillGroups: [
        { category: 'Languages & Frameworks', items: 'JavaScript (ES6+), TypeScript, Angular (2–18+), Angular Material & CDK, RxJS, NgRx, Node.js, Tailwind CSS' },
        { category: 'Architecture', items: 'Micro Frontend Architecture, Module Federation, Nx Monorepo, Reusable Component Libraries, Shared UI Services' },
        { category: 'AI & Emerging Tech', items: 'LLMs, Agentic AI, Vector Databases, Prompt Engineering, AI-Assisted Development' },
        { category: 'Cloud, DB & DevOps', items: 'AWS, Docker, Webpack, Jenkins (CI/CD), MongoDB, PostgreSQL, REST & Java APIs' },
      ],
      skills: ['Angular 18+', 'TypeScript', 'Micro Frontends', 'RxJS / NgRx', 'Node.js', 'Agentic AI / LLMs', 'AWS', 'Docker'],
      experience: [
        { title: 'Senior UI / Front-End Lead', company: 'Eurofins (Product-Based)', start: 'Jun 2025 – Present • Bengaluru', end: '', stack: 'Angular 18, Module Federation, TypeScript, Agentic AI, Vector DB', description: '• Architected scalable enterprise web applications using Micro Frontend paradigms, decoupling deployments across 4 product squads.\n• Spearheaded integration of LLM & Agentic AI capabilities with Vector Databases, cutting manual workflow triage time by 40%.\n• Mentored 8+ front-end engineers and drove UI architectural standards and automated unit test gates.' },
        { title: 'UI Developer & Component Lead', company: 'DevOn Software (Exact Benelux)', start: 'May 2021 – Jun 2025 • Bengaluru', end: '', stack: 'Angular 13+, Nx Monorepo, Angular Material & CDK, RxJS, Node.js', description: '• Engineered shared Angular Material & CDK component libraries across 5 enterprise products, boosting feature velocity by 28%.\n• Improved page load performance by 44% via lazy-loaded module federation and strict RxJS state management.' },
        { title: 'Full Stack / Front-End Developer', company: 'Snapcheck.com (FinTech)', start: 'Jul 2019 – May 2021 • Bengaluru', end: '', stack: 'Angular, Node.js, Express, JWT, MongoDB, Java REST APIs', description: '• Architected secure B2B digital e-check payment portals, custom query builders, and JSON-to-Excel reporting engines.' },
      ],
      education: [{ degree: 'Master of Computer Applications (MCA) & BCA', school: 'Swami Vivekanand Subharti University', year: '2016 – 2021' }],
    },
  },
  {
    id: 'healthcare', label: 'Healthcare: Clinical Operations Lead', roleId: 'health',
    cv: {
      name: 'Dr. Priya Nair, MBBS, MHA', title: 'Clinical Operations & Hospital Quality Lead (NABH / HIPAA)',
      email: 'priya.nair@example.com', phone: '+91 90000 00002', location: 'Mumbai, Maharashtra, India',
      links: 'linkedin.com/in/your-handle • Reg #MC-00000 • Available: Immediate',
      summary: 'Patient-first Clinical Operations & NABH Quality Specialist with 6+ years streamlining OPD/IPD workflows, EHR/HMIS compliance, and multi-specialty hospital teams across 300+ bed facilities.',
      skillGroups: [
        { category: 'Clinical Governance', items: 'NABH 5th Edition Accreditation, JCI Standards, Clinical Audits, Mortality & Morbidity Reviews' },
        { category: 'Hospital Operations', items: 'OPD / IPD Turnaround Optimization, Emergency ICU Triage, Bed Occupancy & OT Scheduling' },
        { category: 'HealthTech & Compliance', items: 'HL7 / FHIR EHR Systems, HIPAA Data Privacy, Incident Reporting & Root Cause Analysis' },
      ],
      skills: ['Clinical Operations', 'NABH Accreditation', 'EHR / HMIS', 'Patient Safety', 'ICU Triage', 'HIPAA Audits'],
      experience: [
        { title: 'Senior Clinical Operations Manager', company: 'Apollo Multispecialty Care', start: '2022 – Present • Mumbai', end: '', stack: 'HMIS Enterprise EHR, NABH Quality Dashboard, ICU Triage Protocol', description: '• Reduced emergency triage & OPD wait times by 34% across 450+ daily patient visits via digital queue routing.\n• Led 100% NABH & ISO clinical audit compliance with zero critical non-conformities across 14 departments.' },
        { title: 'Resident Medical Officer', company: 'Fortis Healthcare', start: '2020 – 2022 • Mumbai', end: '', stack: 'Electronic Health Records, Inpatient Care Pathways, Pharmacy QA', description: '• Coordinated multidisciplinary care plans for 40+ inpatient beds and trained 60+ nursing staff on digital EHR rollout.' },
      ],
      education: [{ degree: 'MBBS + Master in Hospital Administration (MHA)', school: 'Tata Institute of Social Sciences (TISS), Mumbai', year: '2020' }],
    },
  },
  {
    id: 'civil', label: 'Civil: Structural Project Engineer', roleId: 'civil',
    cv: {
      name: 'Vikramaditya Joshi, PE', title: 'Senior Civil & Structural Project Engineer (High-Rise & Metro EPC)',
      email: 'vikram.joshi@example.com', phone: '+91 90000 00003', location: 'Pune / Dubai (UAE)',
      links: 'linkedin.com/in/your-handle • PMP #0000000 • Available: 15 Days',
      summary: 'Chartered Civil & Structural Engineer with 7+ years delivering 30+ storey commercial towers, elevated metro viaducts, and Revit BIM / Primavera P6 execution on schedule and under budget.',
      skillGroups: [
        { category: 'Structural & BIM Tools', items: 'AutoCAD Civil 3D, Autodesk Revit BIM, STAAD.Pro, ETABS, SAFE' },
        { category: 'Project Controls', items: 'Primavera P6, MS Project, BOQ & Rate Analysis, Subcontractor Billing & Claims' },
        { category: 'Codes & QA/QC', items: 'IS 456, IS 1893, Eurocode 2, ACI 318, Concrete Mix Design, OSHA Safety' },
      ],
      skills: ['AutoCAD Civil 3D', 'Revit BIM', 'STAAD.Pro', 'Primavera P6', 'BOQ & Estimation', 'QA/QC & IS Codes'],
      experience: [
        { title: 'Senior Site & Structural Engineer', company: 'L&T Infrastructure & Realty', start: '2022 – Present • Pune', end: '', stack: 'Primavera P6, Revit BIM, M60 High-Strength Concrete, Post-Tensioning', description: '• Supervised structural execution of a 32-storey commercial tower (₹420 Cr) 3 weeks ahead of Primavera baseline.\n• Resolved 110+ MEP-structural clashes via Revit BIM coordination, saving ₹1.8 Cr in steel & concrete rework.' },
        { title: 'Civil Execution Engineer', company: 'Shapoorji Pallonji Engineering', start: '2019 – 2022 • Mumbai', end: '', stack: 'AutoCAD, STAAD.Pro, Piling QA/QC, Client RA Billing', description: '• Managed concrete cube testing, secant piling QA/QC, and vendor billing for a 140+ site workforce.' },
      ],
      education: [{ degree: 'B.E. in Civil Engineering (First Class with Distinction)', school: 'COEP Technological University, Pune', year: '2019' }],
    },
  },
  {
    id: 'callcenter', label: 'Call Center / BPO: CX Team Lead', roleId: 'support',
    cv: {
      name: 'Sneha Kulkarni', title: 'Customer Experience (CX) & Omnichannel BPO Team Leader',
      email: 'sneha.kulkarni@example.com', phone: '+91 90000 00004', location: 'Hyderabad, Telangana, India',
      links: 'linkedin.com/in/your-handle • US/UK Shift Ready • Notice: Immediate',
      summary: 'High-empathy Customer Support & BPO Operations Lead with 5+ years managing 35+ voice/chat/email specialists, lifting CSAT to 96.2%, and reducing Average Handle Time (AHT) by 28%.',
      skillGroups: [
        { category: 'CRM & Ticketing', items: 'Zendesk Enterprise, Salesforce Service Cloud, Freshdesk, Intercom, Genesys Cloud' },
        { category: 'CX KPIs & Operations', items: 'CSAT (96%+), NPS (+64), AHT Reduction, First Call Resolution (FCR 89%), SLA Adherence' },
        { category: 'Quality & Workforce', items: 'Call Calibration, Shrinkage & Roster Forecasting, De-escalation Coaching, Six Sigma' },
      ],
      skills: ['Zendesk & Salesforce', 'CSAT & NPS Growth', 'AHT Optimization', 'Escalation Handling', 'QA Calibration', 'WFM Rostering'],
      experience: [
        { title: 'Customer Support Team Lead', company: 'GlobalServe CX Solutions', start: '2022 – Present • Hyderabad', end: '', stack: 'Salesforce Service Cloud, Genesys Voice, PowerBI QA Dashboards', description: '• Led a 32-agent omnichannel support pod (US/UK FinTech accounts), lifting CSAT from 84% to 96.2% in 2 quarters.\n• Reduced Average Handle Time (AHT) by 28% and raised First Call Resolution (FCR) to 89% via guided macros.' },
        { title: 'Senior Customer Experience Associate', company: 'Concentrix International', start: '2020 – 2022 • Hyderabad', end: '', stack: 'Zendesk, Stripe Billing Support, Retention Playbooks', description: '• Resolved 65+ daily Tier-2 billing & account retention escalations with 98.4% QA audit accuracy.' },
      ],
      education: [{ degree: 'B.Com in Business & Corporate Communication', school: 'Osmania University, Hyderabad', year: '2020' }],
    },
  },
  {
    id: 'hr', label: 'HR: HRBP & Talent Acquisition', roleId: 'hr',
    cv: {
      name: 'Ananya Deshmukh', title: 'Senior HR Business Partner (HRBP) & Tech Talent Acquisition Lead',
      email: 'ananya.hr@example.com', phone: '+91 90000 00005', location: 'Bengaluru / Delhi NCR, India',
      links: 'linkedin.com/in/your-handle • SHRM-CP • Notice: 15 Days',
      summary: 'Strategic HRBP & Talent Acquisition Lead with 6+ years scaling product & engineering organizations from 40 to 320+ employees while cutting agency spend by 65% and attrition to 9%.',
      skillGroups: [
        { category: 'Talent Acquisition', items: 'Full-Cycle Tech & Leadership Hiring, Boolean Sourcing, Employer Branding, Offer Negotiation' },
        { category: 'HRBP & People Ops', items: 'Quarterly OKRs, 360° Appraisals, Retention Programs, Employee Relations, Org Design' },
        { category: 'HRIS & Compliance', items: 'Darwinbox, Keka, Greenhouse ATS, Payroll & ESOP Admin, POSH & Labor Law Compliance' },
      ],
      skills: ['Full-Cycle Recruiting', 'HRBP & Retention', 'Greenhouse / Keka', 'Compensation & ESOPs', 'POSH Compliance', 'OKRs & Performance'],
      experience: [
        { title: 'Lead HR Business Partner & TA', company: 'ScaleUp Labs India (Series-B SaaS)', start: '2022 – Present • Bengaluru', end: '', stack: 'Greenhouse ATS, Darwinbox HRIS, LinkedIn Recruiter, ESOP Bench', description: '• Closed 115+ engineering, product, and GTM hires with a 92% offer-to-join ratio and 21-day average time-to-hire.\n• Redesigned onboarding & manager OKR check-ins, reducing voluntary annual attrition from 22% to 9.1%.' },
        { title: 'Talent Acquisition Specialist', company: 'CloudScale Technologies', start: '2019 – 2022 • Pune', end: '', stack: 'Keka HRMS, Campus & Lateral Drives, Compensation Benchmarking', description: '• Executed pan-India lateral & campus hiring drives while slashing external staffing agency fees by ₹34L/year.' },
      ],
      education: [{ degree: 'MBA in Human Resource Management (HR)', school: 'Symbiosis Centre for Management (SCMHRD), Pune', year: '2019' }],
    },
  },
  {
    id: 'finance', label: 'Finance: Controller & FP&A', roleId: 'accountant',
    cv: {
      name: 'Rohan Malhotra, CA', title: 'Finance Controller & Strategic FP&A Manager (Big-4 Alumnus)',
      email: 'rohan.ca@example.com', phone: '+91 90000 00006', location: 'Mumbai / Dubai DIFC',
      links: 'linkedin.com/in/your-handle • ICAI #000000 • Notice: 30 Days',
      summary: 'Chartered Accountant (CA) & Strategic FP&A Manager with 6+ years owning ₹140 Cr P&L budgets, SaaS unit economics, IFRS/Ind-AS reporting, GST/TDS compliance, and Series-A/B due diligence.',
      skillGroups: [
        { category: 'FP&A & Strategy', items: '3-Statement Financial Modeling, SaaS ARR/Cohort Analytics, Burn & Runway Forecasting, Board MIS' },
        { category: 'Accounting & Tax', items: 'IFRS, Ind-AS, US GAAP, GST, Direct Tax / TDS, Transfer Pricing, Statutory Audit' },
        { category: 'ERP & BI Stack', items: 'SAP S/4HANA, Oracle NetSuite, Zoho Books, PowerBI, Advanced Excel & SQL' },
      ],
      skills: ['Financial Modeling', 'FP&A & Budgeting', 'IFRS / Ind-AS', 'GST & Direct Tax', 'SAP / NetSuite', 'Audit & Due Diligence'],
      experience: [
        { title: 'Finance Controller & FP&A Manager', company: 'PayBridge FinTech Pvt. Ltd.', start: '2022 – Present • Mumbai', end: '', stack: 'Oracle NetSuite, PowerBI, SQL, RazorpayX Treasury', description: '• Owned ₹140 Cr annual P&L forecast & cashflow treasury, expanding gross margins by 640 bps via vendor renegotiation.\n• Led end-to-end financial & tax due diligence for a $12M Series-A round with zero audit qualifications.' },
        { title: 'Senior Audit & Tax Associate', company: 'Deloitte Haskins & Sells LLP', start: '2019 – 2022 • Mumbai', end: '', stack: 'SAP ERP, Ind-AS / IFRS Standards, GST Reconciliation', description: '• Executed statutory audits, internal financial controls (IFC), and transfer pricing reviews for 15+ enterprise clients.' },
      ],
      education: [{ degree: 'Chartered Accountant (CA), All-India Rank', school: 'Institute of Chartered Accountants of India (ICAI)', year: '2019' }],
    },
  },
];

/* ---------- context ---------- */
export const SCAN_STAGES = ['Parsing Document Structure', 'Extracting Core Skills', 'Benchmarking ATS Keywords', 'Syncing Profile & Jobs'] as const;

interface MasterCtx {
  cv: CvData;
  meta: MasterMeta;
  ats: AtsResult;
  /** Job readiness of THIS CV (profile completion rules; 70% gate). */
  readiness: number;
  ready: boolean;
  loading: boolean;
  /** Change the CV; marks it unsaved. */
  setCv: (fn: (c: CvData) => CvData, source?: CvSource) => void;
  setRole: (roleId: string | null) => void;
  loadSample: (id: string) => void;
  /** Upload → parse → attach to profile → re-sync. Saved to the profile right away. */
  /** `lowConfidence`: the file was saved but little text could be read from it (scanned / unusual PDF). */
  uploadCv: (file: File) => Promise<{ filled: string[]; lowConfidence: boolean }>;
  /** Save masterCV to the profile (Jobs, applications, recruiters see it). */
  /** Pass a CV to save that instead (and make it the master CV), e.g. from New CV. */
  saveToProfile: (cv?: CvData) => Promise<void>;
  /** Drop unsaved changes and reload from the profile. */
  pullFromProfile: () => Promise<void>;
}
const Ctx = createContext<MasterCtx | null>(null);
export const READY_GATE = 70;

export function MasterCvProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { profile, loading, save, uploadCv: uploadToProfile, refresh } = useProfile();
  const storeKey = `huddle.masterCv.v1.${user?.id ?? 'anon'}`;
  const fallback = useMemo(() => ({ name: user?.name ?? '', email: user?.email ?? '' }), [user?.name, user?.email]);

  const [state, setState] = useState<{ cv: CvData; meta: MasterMeta } | null>(() => {
    try {
      const raw = sessionStorage.getItem(storeKey);
      const saved = raw ? (JSON.parse(raw) as { cv: CvData; meta: MasterMeta }) : null;
      return saved?.meta?.dirty ? { cv: { ...EMPTY_CV, ...saved.cv }, meta: saved.meta } : null; // keep only unsaved work
    } catch { return null; }
  });
  const latest = useRef(state);
  latest.current = state;

  // Follow the saved profile while there are no unsaved changes (no stale copies).
  useEffect(() => {
    if (!profile) return;
    setState((s) => (s?.meta.dirty ? s : { cv: cvFromProfile(profile, fallback), meta: metaFromProfile(profile, s?.meta.roleId ?? null) }));
  }, [profile, fallback]);
  // Before the profile loads (or if it fails), start blank with the account's name.
  useEffect(() => {
    if (!loading && !profile) setState((s) => s ?? { cv: { ...EMPTY_CV, ...fallback }, meta: { fileName: '', hasUploadedCV: false, lastSyncedAt: null, source: 'empty', dirty: false, roleId: null } });
  }, [loading, profile, fallback]);
  useEffect(() => {
    try {
      if (state?.meta.dirty) sessionStorage.setItem(storeKey, JSON.stringify(state));
      else sessionStorage.removeItem(storeKey);
    } catch { /* storage blocked, unsaved work just won't survive a reload */ }
  }, [state, storeKey]);

  const setCv = useCallback((fn: (c: CvData) => CvData, source: CvSource = 'edited') => {
    setState((s) => {
      if (!s) return s;
      return { cv: fn(s.cv), meta: { ...s.meta, dirty: true, source: s.meta.source === 'sample' && source === 'edited' ? 'sample' : source } };
    });
  }, []);
  const setRole = useCallback((roleId: string | null) => setState((s) => (s ? { ...s, meta: { ...s.meta, roleId } } : s)), []);
  const loadSample = useCallback((id: string) => {
    const p = PERSONAS.find((x) => x.id === id);
    if (!p) return;
    setState((s) => ({
      cv: structuredClone(p.cv),
      meta: { fileName: `Example · ${p.label}`, hasUploadedCV: false, lastSyncedAt: s?.meta.lastSyncedAt ?? null, source: 'sample', dirty: true, roleId: p.roleId },
    }));
  }, []);
  const uploadCv = useCallback(async (file: File) => {
    const base = latest.current?.cv;
    const { profile: p, filled, lowConfidence } = await uploadToProfile(file);
    // The profile now holds the CV (empty fields filled from it); masterCV follows it.
    // If there were unsaved edits, they win over the profile for the fields they set.
    const fromProfile = cvFromProfile(p, fallback);
    const wasDirty = !!latest.current?.meta.dirty && latest.current.meta.source !== 'sample';
    setState((s) => ({
      cv: wasDirty && base ? { ...fromProfile, ...Object.fromEntries(Object.entries(base).filter(([, v]) => (Array.isArray(v) ? v.length : String(v).trim()))) } as CvData : fromProfile,
      meta: { ...metaFromProfile(p, s?.meta.roleId ?? null), source: 'upload', dirty: wasDirty },
    }));
    return { filled, lowConfidence };
  }, [uploadToProfile, fallback]);
  const saveToProfile = useCallback(async (override?: CvData) => {
    const s = latest.current;
    if (!s) return;
    const c = override ?? s.cv;
    const p = await save({
      headline: c.title, bio: c.summary, location: c.location, mobile: c.phone,
      skills: c.skills, experience: c.experience.filter((e) => e.title || e.company), education: c.education.filter((e) => e.degree || e.school),
    });
    setState((cur) => ({ cv: override ?? cur?.cv ?? c, meta: { ...metaFromProfile(p, cur?.meta.roleId ?? null), source: 'profile', lastSyncedAt: new Date().toISOString() } }));
  }, [save]);
  const pullFromProfile = useCallback(async () => {
    const p = await refresh();
    if (!p) throw new Error('Could not reach your profile.');
    setState((s) => ({ cv: cvFromProfile(p, fallback), meta: metaFromProfile(p, s?.meta.roleId ?? null) }));
  }, [refresh, fallback]);

  const cv = state?.cv ?? { ...EMPTY_CV, ...fallback };
  const meta = state?.meta ?? { fileName: '', hasUploadedCV: false, lastSyncedAt: null, source: 'empty' as const, dirty: false, roleId: null };
  const ats = useMemo(() => atsScore(cv, { hasUploadedCV: meta.hasUploadedCV, role: meta.roleId ? roleById(meta.roleId) : undefined }), [cv, meta.hasUploadedCV, meta.roleId]);
  const readiness = useMemo(() => profileCompletion({ headline: cv.title, bio: cv.summary, location: cv.location, skills: cv.skills, experience: cv.experience, education: cv.education, hasCv: meta.hasUploadedCV }), [cv, meta.hasUploadedCV]);

  const value: MasterCtx = {
    cv, meta, ats, readiness, ready: readiness >= READY_GATE && meta.hasUploadedCV, loading: !state,
    setCv, setRole, loadSample, uploadCv, saveToProfile, pullFromProfile,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useMasterCv(): MasterCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useMasterCv must be used inside <MasterCvProvider>');
  return v;
}
