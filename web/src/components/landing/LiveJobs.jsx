// Live Jobs for the public site (home #jobs and /jobs): open jobs from the real jobs
// API, 20 at a time, loading more as you scroll; compact cards with the real
// applicant count, a details drawer, and Quick Apply: upload one CV (PDF/DOC/DOCX,
// 5 MB) and apply to the job, no account.
// Everything that touches the browser (fetch, localStorage) runs in effects, so the
// build-time prerender renders the section shell only.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi, jobCategoryLabel } from '@vca/shared';
import { API_BASE } from '../../config';
import { SHARE_ICON, shareJob } from '../../shareJob';

const MAX_BYTES = 5 * 1024 * 1024;
const OK_EXT = ['pdf', 'doc', 'docx'];
const APPLIED_KEY = 'huddlex:quick-applied';
const GUEST_KEY = 'huddlex:quick-apply-contact';
const SKILLS_KEY = 'huddlex:my-skills';
const EXPERIENCE = { entry: 'Entry level · 0–2 yrs', mid: 'Mid level · 2–5 yrs', senior: 'Senior · 5+ yrs', lead: 'Lead · 8+ yrs' };
const TYPE = { 'full-time': 'Full-time', 'part-time': 'Part-time', contract: 'Contract', internship: 'Internship' };

/* ---------- small helpers ---------- */
const Ico = ({ d, className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    {[].concat(d).map((p) => <path key={p} d={p} />)}
  </svg>
);
const I = {
  pin: ['M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z', 'M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z', 'M12 6v6l4 2'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M22 21v-2a4 4 0 0 0-3-3.87', 'M16 3.13a4 4 0 0 1 0 7.75'],
  brief: ['M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16', 'M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z'],
  // a banknote, not a dollar sign: salaries are in many currencies
  money: ['M3 7h18v10H3z', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5', 'M6 10v.01', 'M18 14v.01'],
  up: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M17 8l-5-5-5 5', 'M12 3v12'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'],
  x: ['M18 6 6 18', 'M6 6l12 12'],
  ext: ['M7 17 17 7', 'M7 7h10v10'],
  check: ['M20 6 9 17l-5-5'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.3-4.3'],
  zap: ['M13 2 3 14h9l-1 8 10-12h-9l1-8z'],
};

function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const d = Math.round(s / 86400);
  return d < 30 ? `${d}d ago` : `${Math.round(d / 30)}mo ago`;
}
// Jobs store either a code (INR) or the symbol typed in the form (₹).
const CUR_CODE = { '₹': 'INR', Rs: 'INR', 'Rs.': 'INR', $: 'USD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', 'A$': 'AUD', 'C$': 'CAD', 'S$': 'SGD', AED: 'AED' };
function money(n, cur) {
  const code = CUR_CODE[String(cur ?? '').trim()] ?? (String(cur ?? '').trim().toUpperCase() || 'USD');
  try { return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en', { style: 'currency', currency: code, notation: 'compact', maximumFractionDigits: 1 }).format(n); }
  catch { return `${cur ?? ''}${Number(n).toLocaleString('en-IN')}`; }
}
export function salaryText(j) {
  if (j.salaryMin && j.salaryMax) return `${money(j.salaryMin, j.salaryCurrency)} – ${money(j.salaryMax, j.salaryCurrency)}`;
  if (j.salaryMin) return `From ${money(j.salaryMin, j.salaryCurrency)}`;
  if (j.salaryMax) return `Up to ${money(j.salaryMax, j.salaryCurrency)}`;
  return '';
}
const workMode = (j) => (j.remote ? 'Remote' : 'On-site');
const fileExt = (name) => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
const fmtSize = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const norm = (s) => String(s).trim().toLowerCase();
/** Same skill-overlap score as the signed-in Jobs page, against skills the visitor typed. */
export function skillMatch(job, mySkills) {
  const js = (job.skills ?? []).map(norm).filter(Boolean);
  if (!mySkills.length || !js.length) return null;
  const mine = new Set(mySkills.map(norm));
  const hit = js.filter((s) => mine.has(s));
  return { score: Math.round((hit.length / js.length) * 100), hit };
}
function readJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) ?? 'null'); return v ?? fallback; } catch { return fallback; }
}
function writeJson(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }

/** Validate a picked CV file: returns an error message or ''. */
export function cvFileError(file) {
  if (!file) return 'Attach your CV.';
  if (!OK_EXT.includes(fileExt(file.name))) return 'Upload a PDF, DOC or DOCX file.';
  if (file.size > MAX_BYTES) return `This file is ${fmtSize(file.size)}. Your CV must be 5 MB or smaller.`;
  if (file.size === 0) return 'This file is empty.';
  return '';
}

/* ---------- focus handling for the drawer and modal ---------- */
function useDialog(open, onClose) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const node = ref.current;
    const first = node?.querySelector('[data-autofocus]') ?? node?.querySelector('button, [href], input, select, textarea');
    first?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab' || !node) return;
      const items = [...node.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea')].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const a = items[0];
      const z = items[items.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open, onClose]);
  return ref;
}

/* ================= the section ================= */
export function LiveJobsSection({ id = 'jobs', heading = true }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const [jobs, setJobs] = useState(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [applied, setApplied] = useState([]);
  const [mySkills, setMySkills] = useState([]);
  const [skillDraft, setSkillDraft] = useState('');
  const [detail, setDetail] = useState(null);
  const [applyFor, setApplyFor] = useState(null); // jobs[] the modal sends to
  const [notice, setNotice] = useState('');
  const sentinel = useRef(null);

  useEffect(() => { setApplied(readJson(APPLIED_KEY, [])); setMySkills(readJson(SKILLS_KEY, [])); }, []);

  // First page (again) whenever the search or remote filter changes.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.publicJobs(q.trim(), { page: 1, limit: 20, remote: remoteOnly })
        .then((r) => { if (!live) return; setJobs(r.jobs); setTotal(r.total); setHasMore(r.hasMore); setPage(1); setError(''); })
        .catch(() => { if (live) { setJobs([]); setError('Jobs could not be loaded. Check your connection and try again.'); } });
    }, q ? 250 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [api, q, remoteOnly]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const r = await api.publicJobs(q.trim(), { page: page + 1, limit: 20, remote: remoteOnly });
      setJobs((cur) => [...(cur ?? []), ...r.jobs.filter((j) => !(cur ?? []).some((c) => c.id === j.id))]);
      setPage(r.page); setHasMore(r.hasMore); setTotal(r.total);
    } catch { setError('More jobs could not be loaded. Try again.'); }
    finally { setLoadingMore(false); }
  }, [api, q, remoteOnly, page, hasMore, loadingMore]);

  // Infinite scroll: load the next 20 when the end of the list comes up from below.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return undefined;
    // Wait until it stays in reach for a moment: a menu link that smooth-scrolls past the
    // list (to the FAQ) only crosses it, and must not grow the page under the reader.
    let t = 0;
    const io = new IntersectionObserver((entries) => {
      clearTimeout(t);
      if (entries.some((e) => e.isIntersecting)) t = window.setTimeout(() => void loadMore(), 300);
    }, { rootMargin: '0px 0px 400px 0px' });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [hasMore, loadMore, jobs]);

  const appliedSet = useMemo(() => new Set(applied), [applied]);
  const addSkills = (text) => {
    const next = [...new Set([...mySkills, ...text.split(',').map((s) => s.trim()).filter(Boolean)])].slice(0, 30);
    setMySkills(next); writeJson(SKILLS_KEY, next); setSkillDraft('');
  };
  const removeSkill = (s) => { const next = mySkills.filter((x) => x !== s); setMySkills(next); writeJson(SKILLS_KEY, next); };

  const onApplied = useCallback((ids, msg) => {
    setApplied((cur) => { const next = [...new Set([...cur, ...ids])]; writeJson(APPLIED_KEY, next); return next; });
    // The real count just went up by one for each job the CV reached.
    setJobs((cur) => cur?.map((j) => (ids.includes(j.id) ? { ...j, applicants: (j.applicants ?? 0) + 1 } : j)) ?? cur);
    setNotice(msg);
  }, []);
  const closeApply = useCallback(() => setApplyFor(null), []);
  const closeDetail = useCallback(() => setDetail(null), []);
  const openApply = (list) => { setDetail(null); setNotice(''); setApplyFor(list); };

  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20" data-testid="live-jobs">
      {heading && (
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-[#1E6BFF] dark:text-blue-400">Live jobs · Quick Apply with one CV</p>
            <h2 id={`${id}-title`} className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight">Open roles you can apply to today</h2>
            <p className="mt-3 text-sm sm:text-base leading-7 text-slate-600 dark:text-slate-300">
              Pick a job, upload your CV once and apply in under a minute. No account needed.
            </p>
          </div>
        </div>
      )}

      {/* filters */}
      <div className="mt-6 flex flex-col md:flex-row gap-3 md:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search jobs</span>
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Ico d={I.search} /></span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, company or skill"
            className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm dark:bg-slate-900 dark:border-slate-700" data-testid="jobs-search" />
        </label>
        <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer select-none">
          <input type="checkbox" checked={remoteOnly} onChange={(e) => setRemoteOnly(e.target.checked)} className="w-4 h-4 accent-[#1E6BFF]" />
          Remote only
        </label>
        <form className="flex items-center gap-2 md:w-80" onSubmit={(e) => { e.preventDefault(); if (skillDraft.trim()) addSkills(skillDraft); }}>
          <label className="flex-1">
            <span className="sr-only">Your skills, to see your match</span>
            <input value={skillDraft} onChange={(e) => setSkillDraft(e.target.value)} placeholder="Your skills, e.g. React, SQL"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm dark:bg-slate-900 dark:border-slate-700" data-testid="my-skills-input" />
          </label>
          <button type="submit" className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold hover:border-[#1E6BFF]">Match</button>
        </form>
      </div>
      {mySkills.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Matching against:</span>
          {mySkills.map((s) => (
            <button key={s} type="button" onClick={() => removeSkill(s)} aria-label={`Remove skill ${s}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-[#1E6BFF] dark:bg-blue-950 dark:text-blue-300 font-semibold">
              {s}<Ico d={I.x} className="w-3 h-3" />
            </button>
          ))}
        </div>
      )}

      {notice && (
        <div role="status" className="mt-4 flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:bg-emerald-950/60 dark:border-emerald-800 dark:text-emerald-200" data-testid="quick-apply-notice">
          <Ico d={I.check} className="w-5 h-5 shrink-0" />
          <span className="flex-1">{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss" className="opacity-70 hover:opacity-100"><Ico d={I.x} /></button>
        </div>
      )}

      {/* list */}
      <div className="mt-5">
        {jobs === null ? (
          <ul className="hl-grid grid-cols-1 lg:grid-cols-2 gap-3" aria-label="Loading jobs">
            {Array.from({ length: 6 }, (_, i) => <li key={i} className="h-40 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />)}
          </ul>
        ) : error && !jobs.length ? (
          <p className="text-sm text-rose-600" role="alert">{error}</p>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="jobs-empty">{q || remoteOnly ? 'No open jobs match your search.' : 'No open jobs right now. Check back soon.'}</p>
        ) : (
          <>
            <p className="mb-3 text-xs font-semibold text-slate-500 dark:text-slate-400" data-testid="jobs-count">Showing {jobs.length} of {total} open job{total === 1 ? '' : 's'}</p>
            <ul className="hl-grid grid-cols-1 lg:grid-cols-2 gap-3">
              {jobs.map((j) => (
                <JobCard key={j.id} job={j} applied={appliedSet.has(j.id)}
                  match={skillMatch(j, mySkills)} onView={() => setDetail(j)} onApply={() => openApply([j])} />
              ))}
            </ul>
            {hasMore && (
              <div ref={sentinel} className="mt-6 flex flex-col items-center gap-2" data-testid="jobs-sentinel">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400" aria-live="polite" data-testid="jobs-loading-more">
                  {loadingMore ? 'Loading more jobs…' : `${total - jobs.length} more job${total - jobs.length === 1 ? '' : 's'} below`}
                </p>
                {/* keyboard / no-scroll fallback: hidden until focused */}
                <button type="button" onClick={() => void loadMore()} disabled={loadingMore}
                  className="sr-only focus:not-sr-only px-5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-bold" data-testid="jobs-load-more">
                  Load more jobs
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {detail && <JobDrawer job={detail} applied={appliedSet.has(detail.id)} match={skillMatch(detail, mySkills)} onClose={closeDetail} onApply={() => openApply([detail])} />}
      {applyFor && <QuickApplyModal api={api} jobs={applyFor} onClose={closeApply} onApplied={onApplied}
        onRemove={(jid) => setApplyFor((cur) => { const next = cur.filter((j) => j.id !== jid); return next.length ? next : null; })} />}
    </section>
  );
}

/* ---------- one job card ---------- */
/** Small icon button: share sheet on phones, copies the job link elsewhere ("Link copied"). */
export function ShareJobButton({ job, className = '' }) {
  const [done, setDone] = useState('');
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(''), 1800); return () => clearTimeout(t); }, [done]);
  const label = done === 'copied' ? 'Link copied' : done === 'failed' ? 'Couldn’t copy' : 'Share job';
  return (
    <button type="button" onClick={async (e) => { e.stopPropagation(); const r = await shareJob(job); if (r === 'copied' || r === 'failed') setDone(r); }}
      aria-label="Share this job" title={label} data-testid="share-job"
      className={`relative inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-lg text-slate-500 hover:text-[#1E6BFF] hover:bg-blue-50 dark:text-slate-400 dark:hover:bg-slate-800 ${className}`}>
      <Ico d={SHARE_ICON} className="w-4 h-4" />
      {done && <span role="status" className="absolute -top-8 right-0 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-semibold text-white shadow dark:bg-slate-100 dark:text-slate-900">{label}</span>}
    </button>
  );
}

function JobCard({ job: j, applied, match, onView, onApply }) {
  const external = !!j.applyUrl;
  const sal = salaryText(j);
  return (
    <li className="relative flex flex-col rounded-2xl border p-4 transition-colors bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-300 hover:shadow-sm dark:hover:border-blue-800" data-testid="job-card" data-job-id={j.id}>
      <div className="flex items-start gap-3">
        <span className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br from-[#1E6BFF] to-violet-600 text-white text-sm font-extrabold flex items-center justify-center" aria-hidden="true">
          {(j.company || '?').trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="font-bold text-slate-700 dark:text-slate-200 truncate max-w-[12rem]">{j.company}</span>
            <span className={`px-1.5 py-0.5 rounded-md font-bold ${external ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : 'bg-blue-50 text-[#1E6BFF] dark:bg-blue-950 dark:text-blue-300'}`}>
              {external ? (j.source || 'Company site') : 'Direct hire'}
            </span>
            <span className={`px-1.5 py-0.5 rounded-md font-bold ${j.remote ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300'}`}>{workMode(j)}</span>
            {applied && <span className="px-1.5 py-0.5 rounded-md font-bold bg-emerald-600 text-white" data-testid="applied-badge">✓ Applied</span>}
          </div>
          <h3 className="mt-1 text-[15px] font-extrabold leading-snug">
            <button type="button" onClick={onView} className="text-left hover:text-[#1E6BFF] focus-visible:underline">{j.title}</button>
          </h3>
          <dl className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            {sal && <div className="inline-flex items-center gap-1"><dt className="sr-only">Salary</dt><Ico d={I.money} className="w-3.5 h-3.5" /><dd>{sal}</dd></div>}
            <div className="inline-flex items-center gap-1"><dt className="sr-only">Experience</dt><Ico d={I.brief} className="w-3.5 h-3.5" /><dd>{EXPERIENCE[j.experience] ?? j.experience}</dd></div>
            {(j.country || j.remote) && <div className="inline-flex items-center gap-1"><dt className="sr-only">Location</dt><Ico d={I.pin} className="w-3.5 h-3.5" /><dd>{j.country || 'Anywhere'}</dd></div>}
            {j.createdAt && <div className="inline-flex items-center gap-1"><dt className="sr-only">Posted</dt><Ico d={I.clock} className="w-3.5 h-3.5" /><dd>{ago(j.createdAt)}</dd></div>}
            {!external && (
              <div className={`inline-flex items-center gap-1 ${j.applicants ? '' : 'font-semibold text-emerald-700 dark:text-emerald-400'}`}>
                <dt className="sr-only">Applicants</dt><Ico d={I.users} className="w-3.5 h-3.5" />
                <dd data-testid="applicants-count">{j.applicants ? `${j.applicants} applied` : 'Be the first to apply'}</dd>
              </div>
            )}
          </dl>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {(j.skills ?? []).slice(0, 5).map((s) => {
          const hit = match?.hit.includes(norm(s));
          return <span key={s} className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${hit ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{s}</span>;
        })}
        <span className="flex-1" />
        {match ? (
          <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md ${match.score >= 60 ? 'bg-emerald-600 text-white' : match.score >= 30 ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
            title="How many of this job's skills you listed" data-testid="match-score">{match.score}% skill match</span>
        ) : (
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{jobCategoryLabel(j.category)} · {TYPE[j.type] ?? j.type}</span>
        )}
      </div>
      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
        <button type="button" onClick={onView} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:border-[#1E6BFF]" data-testid="view-details">View details</button>
        <ShareJobButton job={j} />
        <span className="flex-1" />
        {external ? (
          <a href={j.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold hover:border-[#1E6BFF]">
            Apply on company site <Ico d={I.ext} className="w-3.5 h-3.5" />
          </a>
        ) : (
          <button type="button" onClick={onApply} disabled={applied}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] disabled:bg-emerald-600 disabled:cursor-default text-white text-xs font-bold" data-testid="quick-apply">
            {applied ? <>✓ Applied</> : <><Ico d={I.zap} className="w-3.5 h-3.5" /> Quick Apply</>}
          </button>
        )}
      </div>
    </li>
  );
}

/* ---------- slide-over details ---------- */
function JobDrawer({ job: j, applied, match, onClose, onApply }) {
  const ref = useDialog(true, onClose);
  const external = !!j.applyUrl;
  const sal = salaryText(j);
  return (
    <div className="fixed inset-0 z-[60]" data-testid="job-drawer">
      <button type="button" aria-label="Close job details" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px] w-full cursor-default" />
      <aside ref={ref} role="dialog" aria-modal="true" aria-labelledby="job-drawer-title"
        className="absolute right-0 top-0 h-full w-full max-w-xl overflow-y-auto bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">{j.company} · {workMode(j)}{j.country ? ` · ${j.country}` : ''}</p>
            <h2 id="job-drawer-title" className="mt-0.5 text-xl font-extrabold leading-snug">{j.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" data-autofocus className="w-9 h-9 shrink-0 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-900" data-testid="drawer-close">
            <Ico d={I.x} />
          </button>
        </div>
        <div className="px-5 py-5 space-y-5 text-sm">
          <dl className="hl-grid grid-cols-2 gap-3">
            {[['Salary', sal || 'Not listed'], ['Experience', EXPERIENCE[j.experience] ?? j.experience], ['Job type', TYPE[j.type] ?? j.type], ['Posted', ago(j.createdAt) || 'Recently'],
              ['Category', jobCategoryLabel(j.category)], ['Applicants', external ? 'Applies on company site' : String(j.applicants ?? 0)]].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-slate-100 dark:border-slate-800 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{k}</dt>
                <dd className="mt-0.5 font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
          {match && <p className="rounded-xl bg-blue-50 dark:bg-blue-950/50 px-3 py-2 text-[#1E6BFF] dark:text-blue-300 font-semibold">{match.score}% skill match: you listed {match.hit.length} of this job’s {j.skills.length} skills.</p>}
          {j.skills?.length > 0 && (
            <div><h3 className="font-bold mb-2">Skills</h3>
              <div className="flex flex-wrap gap-1.5">{j.skills.map((s) => <span key={s} className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-semibold">{s}</span>)}</div>
            </div>
          )}
          {j.description && <div><h3 className="font-bold mb-2">About the role</h3><p className="whitespace-pre-line leading-relaxed text-slate-700 dark:text-slate-300">{j.description}</p></div>}
          {j.requirements?.length > 0 && (
            <div><h3 className="font-bold mb-2">Requirements</h3>
              <ul className="list-disc pl-5 space-y-1 text-slate-700 dark:text-slate-300">{j.requirements.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
        </div>
        <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur px-5 py-3">
          <a href={`/jobs/${encodeURIComponent(j.id)}`} className="text-xs font-bold text-[#1E6BFF] hover:underline">Open full job page</a>
          <ShareJobButton job={j} />
          <span className="flex-1" />
          {external ? (
            <a href={j.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E6BFF] text-white text-sm font-bold">Apply on company site <Ico d={I.ext} /></a>
          ) : (
            <button type="button" onClick={onApply} disabled={applied} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] disabled:bg-emerald-600 text-white text-sm font-bold" data-testid="drawer-quick-apply">
              {applied ? '✓ Applied' : <><Ico d={I.zap} /> Quick Apply</>}
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

/* ---------- Quick Apply: upload a CV, send it ---------- */
function QuickApplyModal({ api, jobs, onClose, onApplied, onRemove }) {
  const [file, setFile] = useState(null);
  const [fileErr, setFileErr] = useState('');
  const [drag, setDrag] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState({});
  const [formErr, setFormErr] = useState('');
  const [done, setDone] = useState(null);
  const inputRef = useRef(null);
  const close = useCallback(() => { if (!busy) onClose(); }, [busy, onClose]);
  const ref = useDialog(true, close);

  useEffect(() => {
    const c = readJson(GUEST_KEY, null);
    if (c) { setName(c.name ?? ''); setEmail(c.email ?? ''); setPhone(c.phone ?? ''); }
  }, []);

  const pick = (f) => {
    if (!f) return;
    const e = cvFileError(f);
    setFileErr(e);
    setFile(e ? null : f);
    setErrs((x) => ({ ...x, cv: undefined }));
  };
  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (name.trim().length < 2) next.name = 'Enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) next.email = 'Enter a valid email.';
    if (phone.trim() && !/^[+()\d\s.-]{6,40}$/.test(phone.trim())) next.phone = 'Enter a valid phone number.';
    if (!file) next.cv = fileErr || 'Attach your CV.';
    if (!consent) next.consent = 'Please agree so we can share your CV with these employers.';
    setErrs(next); setFormErr('');
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const r = await api.quickApply({ cv: file, fileName: file.name, name: name.trim(), email: email.trim(), phone: phone.trim(), jobIds: jobs.map((j) => j.id), consent });
      writeJson(GUEST_KEY, { name: name.trim(), email: email.trim(), phone: phone.trim() });
      const titles = jobs.filter((j) => r.applied.includes(j.id)).map((j) => `${j.title} at ${j.company}`);
      const msg = r.applied.length
        ? `Applied to ${r.applied.length === 1 ? titles[0] : `${r.applied.length} jobs`} with ${file.name}. The hiring team will contact you at ${email.trim()}.`
        : 'Nothing was sent: these jobs are closed or apply on the company’s site.';
      onApplied(r.applied, msg);
      setDone({ ...r, titles });
    } catch (err) {
      const body = err?.body ?? {};
      if (body.fields) setErrs(body.fields);
      setFormErr(body.error || (err?.status === 0 ? 'No connection. Check your internet and try again.' : 'Your application could not be sent. Try again.'));
    } finally { setBusy(false); }
  };

  const field = 'w-full px-3 py-2.5 rounded-xl border bg-white dark:bg-slate-900 text-sm';
  const bad = (k) => (errs[k] ? 'border-rose-400 focus:outline-rose-500' : 'border-slate-200 dark:border-slate-700');

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4" data-testid="quick-apply-modal">
      <button type="button" aria-label="Close Quick Apply" tabIndex={-1} onClick={close} className="absolute inset-0 w-full bg-slate-950/60 backdrop-blur-[2px] cursor-default" />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="qa-title"
        className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 shadow-2xl">
        <div className="sticky top-0 z-10 flex items-start gap-3 border-b border-slate-100 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur px-5 py-4">
          <div className="flex-1">
            <h2 id="qa-title" className="text-lg font-extrabold">{done ? 'Application sent' : 'Quick Apply'}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{done ? 'You can close this window.' : `Send one CV to ${jobs.length} job${jobs.length === 1 ? '' : 's'}`}</p>
          </div>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center hover:bg-slate-50 dark:hover:bg-slate-900" data-testid="quick-apply-close">
            <Ico d={I.x} />
          </button>
        </div>

        {done ? (
          <div className="px-5 py-6 space-y-4 text-sm" data-testid="quick-apply-done">
            {done.applied.length > 0 && (
              <div className="flex gap-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 p-4 text-emerald-900 dark:text-emerald-200">
                <span className="w-8 h-8 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center"><Ico d={I.check} /></span>
                <div>
                  <p className="font-bold">Your CV was sent to {done.applied.length} job{done.applied.length === 1 ? '' : 's'}.</p>
                  <ul className="mt-1 list-disc pl-4">{done.titles.map((t) => <li key={t}>{t}</li>)}</ul>
                  <p className="mt-2">The hiring team will contact you at <strong>{email.trim()}</strong>. You’ll get an email if your status changes.</p>
                </div>
              </div>
            )}
            {done.external.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
                <p className="font-bold">These take applications on the company’s own site:</p>
                <ul className="mt-2 space-y-1">{done.external.map((x) => <li key={x.jobId}><a href={x.applyUrl} target="_blank" rel="noopener noreferrer nofollow" className="text-[#1E6BFF] font-semibold hover:underline">{x.title} at {x.company} ↗</a></li>)}</ul>
              </div>
            )}
            <p className="text-slate-600 dark:text-slate-400">Want to track every application and improve your CV for each job? <a href="/register" className="text-[#1E6BFF] font-bold hover:underline">Create a free account</a>.</p>
            <div className="text-right"><button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl bg-[#1E6BFF] text-white font-bold" data-autofocus>Done</button></div>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="px-5 py-5 space-y-4">
            <ul className="flex flex-wrap gap-1.5" aria-label="Jobs you are applying to">
              {jobs.map((j) => (
                <li key={j.id} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-blue-50 dark:bg-blue-950 text-xs font-semibold text-[#1E6BFF] dark:text-blue-300">
                  <span className="truncate max-w-[14rem]">{j.title} · {j.company}</span>
                  {jobs.length > 1 && <button type="button" onClick={() => onRemove(j.id)} aria-label={`Remove ${j.title}`} className="w-5 h-5 rounded-full hover:bg-blue-100 dark:hover:bg-blue-900 flex items-center justify-center"><Ico d={I.x} className="w-3 h-3" /></button>}
                </li>
              ))}
            </ul>

            {/* drag-and-drop uploader */}
            <div>
              <span className="block text-sm font-bold mb-1.5">Your CV <span className="font-normal text-slate-500">(PDF, DOC or DOCX, up to 5 MB)</span></span>
              {file ? (
                <div className="flex items-center gap-3 rounded-2xl border border-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/40 dark:border-emerald-800 px-4 py-3" data-testid="qa-file">
                  <span className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-center text-emerald-600"><Ico d={I.file} /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold truncate" data-testid="qa-file-name">{file.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{fmtSize(file.size)} · {fileExt(file.name).toUpperCase()}</p>
                  </div>
                  <button type="button" onClick={() => inputRef.current?.click()} className="text-xs font-bold text-[#1E6BFF] hover:underline">Replace</button>
                  <button type="button" onClick={() => { setFile(null); setFileErr(''); }} className="text-xs font-bold text-rose-600 hover:underline" data-testid="qa-remove-file">Remove</button>
                </div>
              ) : (
                <div
                  role="button" tabIndex={0} aria-describedby="qa-cv-help"
                  onClick={() => inputRef.current?.click()}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click(); } }}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-7 text-center cursor-pointer transition-colors ${drag ? 'border-[#1E6BFF] bg-blue-50 dark:bg-blue-950/40' : errs.cv || fileErr ? 'border-rose-300 bg-rose-50/50 dark:bg-rose-950/20' : 'border-slate-300 dark:border-slate-700 hover:border-[#1E6BFF]'}`}
                  data-testid="qa-drop"
                >
                  <span className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-950 text-[#1E6BFF] flex items-center justify-center"><Ico d={I.up} className="w-5 h-5" /></span>
                  <span className="text-sm font-bold">Drag your CV here, or <span className="text-[#1E6BFF]">browse</span></span>
                  <span id="qa-cv-help" className="text-xs text-slate-500 dark:text-slate-400">PDF, DOC or DOCX · max 5 MB</span>
                </div>
              )}
              <input ref={inputRef} type="file" accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="sr-only" tabIndex={-1} aria-label="Upload your CV" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} data-testid="qa-file-input" />
              {(fileErr || errs.cv) && <p className="mt-1.5 text-xs font-semibold text-rose-600" role="alert" data-testid="qa-file-error">{fileErr || errs.cv}</p>}
            </div>

            <div className="hl-grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block sm:col-span-2">
                <span className="block text-xs font-bold mb-1">Full name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required aria-invalid={!!errs.name} className={`${field} ${bad('name')}`} data-testid="qa-name" />
                {errs.name && <span className="mt-1 block text-xs text-rose-600">{errs.name}</span>}
              </label>
              <label className="block">
                <span className="block text-xs font-bold mb-1">Email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required aria-invalid={!!errs.email} className={`${field} ${bad('email')}`} data-testid="qa-email" />
                {errs.email && <span className="mt-1 block text-xs text-rose-600">{errs.email}</span>}
              </label>
              <label className="block">
                <span className="block text-xs font-bold mb-1">Phone <span className="font-normal text-slate-500">(optional)</span></span>
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" aria-invalid={!!errs.phone} className={`${field} ${bad('phone')}`} data-testid="qa-phone" />
                {errs.phone && <span className="mt-1 block text-xs text-rose-600">{errs.phone}</span>}
              </label>
            </div>

            <label className="flex items-start gap-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#1E6BFF]" data-testid="qa-consent" />
              <span>I agree to share my CV and contact details with the hiring teams for {jobs.length === 1 ? 'this job' : 'these jobs'}, as described in the <a href="/privacy" target="_blank" className="text-[#1E6BFF] underline">privacy policy</a>.</span>
            </label>
            {errs.consent && <p className="-mt-2 text-xs text-rose-600">{errs.consent}</p>}
            {errs.jobIds && <p className="text-xs text-rose-600">{errs.jobIds}</p>}
            {formErr && <p className="rounded-xl bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-sm font-semibold text-rose-700 dark:text-rose-300" role="alert" data-testid="qa-error">{formErr}</p>}

            <div className="flex items-center gap-2 pt-1">
              <button type="button" onClick={close} disabled={busy} className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-bold">Cancel</button>
              <span className="flex-1" />
              <button type="submit" disabled={busy} className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] disabled:opacity-60 text-white text-sm font-bold" data-testid="qa-submit">
                {busy ? 'Sending…' : <>Send application{jobs.length > 1 ? `s (${jobs.length})` : ''}</>}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** Home page: the 6 newest jobs, each linking to its page, and a way to the full board at /jobs. */
export function NewestJobs({ openJobs }) {
  const api = useMemo(() => createApi(API_BASE, () => null), []);
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    api.publicJobs('', { page: 1, limit: 6 }).then((r) => { if (live) setData(r); }).catch(() => { if (live) setData({ jobs: [], total: 0 }); });
    return () => { live = false; };
  }, [api]);
  const all = (e) => { e.preventDefault(); openJobs(); };
  return (
    <section id="jobs" aria-labelledby="newest-jobs-title" className="scroll-mt-20" data-testid="newest-jobs">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-[#1E6BFF] dark:text-blue-400">Live jobs</p>
          <h2 id="newest-jobs-title" className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight">Newest jobs</h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Fresh roles first. Apply in a minute, no account needed for Quick Apply.</p>
        </div>
        <a href="/jobs" onClick={all} className="inline-flex items-center gap-2 rounded-xl bg-[#1E6BFF] hover:bg-[#1557D6] px-5 py-3 text-sm font-bold text-white" data-testid="see-all-jobs">
          {data?.total ? `See all ${data.total} jobs` : 'See all jobs'} <Ico d="M5 12h14M13 6l6 6-6 6" />
        </a>
      </div>
      {!data ? (
        <ul className="mt-8 hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-busy="true">
          {[0, 1, 2].map((i) => <li key={i} className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900 animate-pulse" />)}
        </ul>
      ) : data.jobs.length === 0 ? (
        <p className="mt-8 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-600 dark:text-slate-300">New jobs appear here as soon as they are posted.</p>
      ) : (
        <ul className="mt-8 hl-grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.jobs.map((j) => {
            const sal = salaryText(j);
            return (
              <li key={j.id} className="relative flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 hover:border-blue-300 hover:shadow-sm dark:hover:border-blue-800 transition" data-testid="newest-job">
                <div className="flex items-start gap-3">
                  <span className="w-9 h-9 shrink-0 rounded-xl bg-gradient-to-br from-[#1E6BFF] to-violet-600 text-white text-sm font-extrabold flex items-center justify-center" aria-hidden="true">{(j.company || '?').trim().charAt(0).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300 truncate">{j.company}</p>
                    <h3 className="mt-0.5 text-[15px] font-extrabold leading-snug">
                      <a href={`/jobs/${encodeURIComponent(j.id)}`} className="hover:text-[#1E6BFF] after:absolute after:inset-0 after:content-['']">{j.title}</a>
                    </h3>
                  </div>
                  <ShareJobButton job={j} className="relative z-[1]" />
                </div>
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                  {sal && <span className="inline-flex items-center gap-1"><Ico d={I.money} className="w-3.5 h-3.5" />{sal}</span>}
                  <span className="inline-flex items-center gap-1"><Ico d={I.pin} className="w-3.5 h-3.5" />{j.remote ? 'Remote' : j.country || 'On-site'}</span>
                  {j.createdAt && <span className="inline-flex items-center gap-1"><Ico d={I.clock} className="w-3.5 h-3.5" />{ago(j.createdAt)}</span>}
                </p>
                {(j.skills ?? []).length > 0 && (
                  <p className="mt-3 flex flex-wrap gap-1.5">{j.skills.slice(0, 4).map((s) => <span key={s} className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{s}</span>)}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
