import { BrandMark } from '../Brand';
// Standalone Talent Partner Control Center — a full-screen app (its own shell, the same
// isolated .admin-app / aa- design as the super-admin console) scoped entirely to
// the talent partner's own pipeline: Dashboard, My Jobs, Candidates (every applicant
// across their jobs, searchable + status-filterable), and Post a Job (form + JSON
// import). Every endpoint it calls is caller-scoped on the server, so a talent partner
// only ever sees jobs they posted and the people who applied to them.
import { STATUS_OPTIONS, statusLabel, statusPill } from '../../applicationStatus';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  hasTalentPermission, jobCategoryLabel, JOB_CATEGORIES, profileCompletion,
  type ApiClient, type ApplicationStatus, type DirectoryUser, type Job, type JobApplication,
  type JobAiDraft, type JobCategory, type JobExperience, type JobInput, type JobType, type RecruiterDashboard,
  type TalentPermission, type TalentQuery, type TalentResult,
} from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import '../../admin.css';
import { BarChart, Funnel } from './charts';
import { ColCells, ColHead, ColumnsMenu, useColumns, type ColumnDef } from './columns';
import { ApplyJobsModal, Locked, QueryBuilder, StatusTemplatesEditor, confirmStatusChange, describeQuery, newRule } from './talentTools';
import { CreateFromCvPage } from './CreateFromCv';
import { UserDetailDrawer } from './UserDetail';
import { detectRole } from '../career/ats';
import { confirmDialog } from '../ConfirmDialog';
import { jobsToJson, planJobImport, sampleJobsJson, type JobPlan } from './jobBulk';
import { JobAiAssistant } from './JobAiAssistant';

// ---- Candidate readiness & domain (all computed from REAL profile data) ----
// Readiness is the same 0–100 metric as the member's own profile completion and
// the 70% apply gate, so a talent partner sees exactly the score the candidate sees.
function readinessOf(u: DirectoryUser): number {
  const p = u.profile;
  if (!p) return 0;
  return profileCompletion({
    headline: p.headline, bio: p.bio, location: p.location,
    skills: p.skills, experience: p.experience, education: p.education,
    hasCv: !!(p.cvUrl || p.cvName),
  });
}
/** Best-guess professional domain from the member's headline + skills (via the ATS role detector). */
function domainOf(u: DirectoryUser): { id: string; label: string } {
  const p = u.profile;
  const r = detectRole({ title: p?.headline ?? '', summary: p?.bio ?? '', skills: p?.skills ?? [] });
  return { id: r.id, label: r.label };
}
/** aa-pill variant by readiness band. */
function readyClass(score: number): string {
  return score >= 85 ? 'good' : score >= 70 ? 'recruiter' : score >= 40 ? 'muted' : 'crit';
}

/* ---------- helpers ---------- */
const AV = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#6250d6', '#008300', '#e34948'];
const avColor = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return AV[h % AV.length]; };
const initials = (n: string) => (n || '?').split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
const fmt = (n: number) => n.toLocaleString('en-US');
const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
function ago(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/* ---------- data-loading hook ---------- */
function usePage<T>(loader: () => Promise<T>, deps: unknown[] = []): { data: T | null; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  useEffect(() => {
    let live = true;
    setLoading(true);
    loaderRef.current().then((d) => { if (live) { setData(d); setLoading(false); } }).catch(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  return { data, loading, reload: () => setTick((t) => t + 1) };
}

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/* ---------- toolbar + pager ---------- */
function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="aa-search">
      <Ic d={ICON.search} size={15} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} spellCheck={false} />
      {value && <button className="aa-iconbtn" style={{ width: 24, height: 24, border: 0, background: 'none' }} onClick={() => onChange('')} aria-label="Clear search"><Ic d="M18 6 6 18M6 6l12 12" size={14} /></button>}
    </div>
  );
}
function FilterSelect({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: [string, string][]; label: string }) {
  return (
    <label className="aa-filter" aria-label={label}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
function Pager({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  const from = total === 0 ? 0 : (page - 1) * limit + 1;
  const to = Math.min(total, page * limit);
  return (
    <div className="aa-tfoot">
      <span>{total === 0 ? 'No results' : `${from}–${to} of ${total}`}</span>
      <div className="aa-pager">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><Ic d="M15 18l-6-6 6-6" size={15} /></button>
        <span className="aa-pager__n">Page {page} / {pages}</span>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page"><Ic d="M9 18l6-6-6-6" size={15} /></button>
      </div>
    </div>
  );
}

/* ---------- small UI bits ---------- */
function Ic({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}
const ICON = {
  dash: 'M4 4h6v8H4zM14 4h6v5h-6zM14 13h6v7h-6zM4 16h6v4H4z',
  jobs: 'M3 7h18v13H3zM8 7V5h8v2',
  apps: 'M8 3H6a2 2 0 0 0-2 2v14l4-3h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2M9 12l2 2 4-4',
  users: 'M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 20a5.5 5.5 0 0 1 11 0M16 6.5a3 3 0 0 1 0 6M18 20a4.8 4.8 0 0 0-3-4.4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4-4',
  edit: 'M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13',
  download: 'M12 3v12M8 11l4 4 4-4M5 21h14',
  back: 'M15 18l-6-6 6-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  plus: 'M12 5v14M5 12h14',
  check: 'M20 6 9 17l-5-5',
  x: 'M18 6 6 18M6 6l12 12',
  reset: 'M3 12a9 9 0 1 0 3-6.7M3 4v4h4',
  eye: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
};

/* ================= DASHBOARD ================= */
function DashboardPage({ goCandidates, goTalent }: { goCandidates: () => void; goTalent: () => void }) {
  const { api } = useAuth();
  const { data } = usePage<RecruiterDashboard>(() => api.recruiterDashboard());
  // Real talent pool: every member, scored with the same readiness metric as the gate.
  const { data: dir } = usePage(() => api.recruiterListUsers({ page: 1, limit: 100, role: 'member' }), []);
  const [detail, setDetail] = useState<DirectoryUser | null>(null);

  const scored = useMemo(
    () => (dir?.users ?? []).map((u) => ({ u, score: readinessOf(u) })).sort((a, b) => b.score - a.score),
    [dir],
  );
  const ready = scored.filter((s) => s.score >= 70);
  const topReady = ready.slice(0, 6);

  if (!data) return <div className="aa-skeleton" />;
  const { funnel } = data;
  const kpis = [
    { label: 'Jobs posted', val: data.jobCount, icon: ICON.jobs, c: '--aa-s4' },
    ...(funnel ? [
      { label: 'Total applicants', val: funnel.total, icon: ICON.apps, c: '--aa-s1' },
      { label: 'In interviews', val: funnel.interview, icon: ICON.users, c: '--aa-s7' },
      { label: 'Selected', val: funnel.hired, icon: ICON.check, c: '--aa-s3' },
    ] : []),
    { label: 'Ready talent (70%+)', val: dir ? ready.length : '-', icon: ICON.check, c: '--aa-good' },
  ];
  return (
    <>
      <div className="aa-kpis">
        {kpis.map((k) => (
          <div className="aa-kpi" key={k.label}>
            <div className="aa-kpi__top">
              <span className="aa-kpi__ic" style={{ background: `color-mix(in srgb, var(${k.c}) 14%, transparent)`, color: `var(${k.c})` }}><Ic d={k.icon} size={18} /></span>
            </div>
            <div><div className="aa-kpi__val aa-tnum">{typeof k.val === 'number' ? fmt(k.val) : k.val}</div><div className="aa-kpi__label">{k.label}</div></div>
          </div>
        ))}
      </div>

      {/* Pre-vetted talent — real members at 70%+ readiness you can source even before posting */}
      <div className="aa-card">
        <div className="aa-card__head">
          <div><h3>Pre-vetted talent ready now</h3><span className="aa-sub">members ready to apply (70%+), source them before you even post a role</span></div>
          <button className="aa-btn aa-btn--sm" onClick={goTalent}>Browse all talent →</button>
        </div>
        {!dir ? <div className="aa-skeleton" /> : topReady.length === 0 ? (
          <div className="aa-empty">No members have reached 70% readiness yet. As members complete their profiles and CVs, they’ll appear here.</div>
        ) : (
          <div className="aa-feed">
            {topReady.map(({ u, score }) => {
              const d = domainOf(u);
              return (
                <div className="aa-feeditem" key={u.id} style={{ cursor: 'pointer' }} onClick={() => setDetail(u)}>
                  <span className="aa-u__av" style={{ background: avColor(u.name) }}>{initials(u.name)}</span>
                  <div className="aa-feed-main">
                    <p><b>{u.name}</b> <span className={`aa-pill aa-pill--${readyClass(score)} aa-tnum`}>{score}% ready</span> <span className="aa-pill aa-pill--muted">{d.label}</span></p>
                    <span className="aa-t">{u.profile?.headline || (u.profile?.skills?.slice(0, 3).join(' · ')) || '-'}{u.profile?.location ? ` · ${u.profile.location}` : ''}</span>
                  </div>
                  {u.profile?.cvUrl && <a href={u.profile.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good" onClick={(e) => e.stopPropagation()}><Ic d={ICON.download} size={12} /> CV</a>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="aa-grid-2">
        {funnel ? (
          <div className="aa-card" data-testid="stats-funnel">
            <div className="aa-card__head"><h3>Applications funnel</h3><span className="aa-sub">across your roles</span></div>
            <Funnel stages={[
              { name: 'Applied', value: funnel.total, color: 'var(--aa-s1)' },
              { name: 'Viewed+', value: funnel.total - funnel.applied - funnel.rejected, color: 'var(--aa-s2, var(--aa-s1))' },
              { name: 'Shortlisted+', value: funnel.shortlisted + funnel.interview + funnel.offer + funnel.hired, color: 'var(--aa-s7)' },
              { name: 'Interview+', value: funnel.interview + funnel.offer + funnel.hired, color: 'var(--aa-s4)' },
              { name: 'Offer+', value: funnel.offer + funnel.hired, color: 'var(--aa-s3)' },
              { name: 'Selected', value: funnel.hired, color: 'var(--aa-good)' },
            ]} />
          </div>
        ) : (
          <div className="aa-card">
            <div className="aa-card__head"><h3>Hiring stats</h3></div>
            <Locked what="Stats"> You’ll then see your applicant funnel, KPIs and applications per week here.</Locked>
          </div>
        )}
        <div className="aa-card">
          <div className="aa-card__head"><h3>Recent applicants</h3><button className="aa-btn aa-btn--sm" onClick={goCandidates}>View all →</button></div>
          <div className="aa-feed">
            {data.recentApplicants.length === 0 ? <div className="aa-empty">No applications yet. Post a job to start receiving candidates.</div> :
              data.recentApplicants.map((a) => (
                <div className="aa-feeditem" key={a.id}>
                  <span className="aa-u__av" style={{ background: avColor(a.userName) }}>{initials(a.userName)}</span>
                  <div className="aa-feed-main">
                    <p><b>{a.userName}</b> applied{a.job ? <> to <b>{a.job.title}</b></> : ''}</p>
                    <span className="aa-t">{a.createdAt ? ago(new Date(a.createdAt).getTime()) : ''} · <span className={`aa-pill aa-pill--${statusPill(a.status)}`}>{statusLabel(a.status)}</span></span>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
      {data.weekly && data.weekly.length > 0 && (
        <div className="aa-card" data-testid="stats-weekly">
          <div className="aa-card__head"><h3>Applications per week</h3><span className="aa-sub">last 8 weeks, your roles</span></div>
          <BarChart data={data.weekly.map((w) => w.count)} labels={data.weekly.map((w) => new Date(w.weekStart).toLocaleDateString('en', { day: 'numeric', month: 'short' }))} />
        </div>
      )}
      {detail && <UserDetailDrawer user={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

/* ================= MY JOBS ================= */
function JobsPage({ goCreate }: { goCreate: () => void }) {
  const { api } = useAuth();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 250);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [debounced]);
  const { data, loading, reload } = usePage(() => api.recruiterJobs({ page, limit: 25, q: debounced }), [page, debounced]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Job | null>(null);
  const [flash, setFlash] = useState('');
  const jobs = data?.jobs ?? [];
  const defs = useMemo<ColumnDef<Job>[]>(() => [
    { id: 'role', label: 'Role', locked: true, render: (j) => <><div className="aa-u__name">{j.title}</div><div className="aa-u__mail">{j.company}</div></>, csv: (j) => j.title },
    { id: 'company', label: 'Company', default: false, render: (j) => j.company, csv: (j) => j.company },
    { id: 'category', label: 'Category', render: (j) => <span className={`aa-pill aa-pill--${j.category === 'tech' ? 'recruiter' : 'muted'}`}>{jobCategoryLabel(j.category)}</span>, csv: (j) => jobCategoryLabel(j.category) },
    { id: 'type', label: 'Type', render: (j) => <span style={{ color: 'var(--aa-text-2)' }}>{j.type}</span>, csv: (j) => j.type },
    { id: 'location', label: 'Location', default: false, render: (j) => `${j.country || '-'}${j.remote ? ' · Remote' : ''}`, csv: (j) => j.country ?? '' },
    { id: 'experience', label: 'Experience', default: false, render: (j) => j.experience, csv: (j) => j.experience },
    { id: 'salary', label: 'Salary', default: false, render: (j) => (j.salaryMin || j.salaryMax ? `${j.salaryCurrency ?? ''}${j.salaryMin ?? ''}–${j.salaryMax ?? ''}` : '-'), csv: (j) => `${j.salaryMin ?? ''}-${j.salaryMax ?? ''}` },
    { id: 'skills', label: 'Skills', default: false, render: (j) => (j.skills ?? []).slice(0, 4).join(', ') || '-', csv: (j) => (j.skills ?? []).join(', ') },
    { id: 'applicants', label: 'Applicants', render: (j) => <b className="aa-tnum">{j.applicantCount ?? 0}</b>, csv: (j) => j.applicantCount ?? 0 },
    { id: 'status', label: 'Status', render: (j) => <span className={`aa-pill aa-pill--${j.active === false ? 'muted' : 'good'}`}><span className="aa-pdot" />{j.active === false ? 'Closed' : 'Live'}</span>, csv: (j) => (j.active === false ? 'Closed' : 'Live') },
    { id: 'posted', label: 'Posted', render: (j) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(j.createdAt)}</span>, csv: (j) => j.createdAt ?? '' },
    { id: 'actions', label: '', locked: true, render: (j) => <div className="aa-rowact"><button className="aa-iconbtn" title="Edit job" aria-label={`Edit ${j.title}`} data-testid="job-edit" onClick={() => setEditing(j)}><Ic d={ICON.edit} size={15} /></button><button className="aa-iconbtn aa-iconbtn--danger" title="Delete job" disabled={busy} onClick={() => del(j)}><Ic d={ICON.trash} size={15} /></button></div> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [busy]);
  const cols = useColumns('partner.jobs', defs);
  const del = async (j: Job) => {
    if (busy || !(await confirmDialog({ title: 'Delete this job?', message: `“${j.title}” and its applications will be removed. This cannot be undone.`, danger: true }))) return;
    setBusy(true);
    try { await api.recruiterDeleteJob(j.id); reload(); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search your jobs by title or company…" />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-my-jobs.csv', cols.csvRows(jobs))} disabled={!jobs.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
        <button className="aa-btn aa-btn--primary aa-btn--sm" onClick={goCreate}><Ic d={ICON.plus} size={14} /> Post a job</button>
      </div>
      {flash && <p className="aa-msg aa-msg--ok" role="status" data-testid="job-flash">{flash}</p>}
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && jobs.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">{!debounced.trim() ? 'You haven’t posted any jobs yet.' : 'No jobs match your search.'}</td></tr>}
              {jobs.map((j) => <tr key={j.id}><ColCells cols={cols} row={j} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? jobs.length} onPage={setPage} />
      </div>
      {editing && <EditJobDrawer job={editing} onClose={() => setEditing(null)} onSaved={(j) => { setEditing(null); setFlash(`Saved changes to “${j.title}”.`); reload(); }} />}
    </>
  );
}

/** Edit one of my jobs in a side panel; applications to it are kept. */
function EditJobDrawer({ job, onClose, onSaved }: { job: Job; onClose: () => void; onSaved: (j: Job) => void }) {
  const { api } = useAuth();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="aa-drawer" role="dialog" aria-modal="true" aria-label={`Edit ${job.title}`} data-testid="job-edit-drawer">
      <div className="aa-drawer__scrim" onClick={onClose} />
      <aside className="aa-drawer__panel aa-drawer__panel--wide">
        <header className="aa-drawer__head">
          <div className="aa-drawer__who">
            <div className="aa-drawer__name">Edit job</div>
            <div className="aa-drawer__mail">{job.title} · {job.company}</div>
          </div>
          <button className="aa-iconbtn" onClick={onClose} aria-label="Close"><Ic d={ICON.x} size={18} /></button>
        </header>
        <div className="aa-drawer__body">
          <JobForm api={api} job={job} onCreated={onClose} onSaved={onSaved} onCancel={onClose} />
        </div>
      </aside>
    </div>
  );
}

/* ================= CANDIDATES (every applicant across my jobs) ================= */
function CandidatesPage() {
  const { api } = useAuth();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [status, setStatus] = useState<ApplicationStatus | ''>('');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [debounced, status]);
  const { data, loading, reload } = usePage(() => api.recruiterAllApplicants({ page, limit: 25, search: debounced, status }), [page, debounced, status]);
  const applicants = data?.applicants ?? [];
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState('');

  const setStatusOf = async (a: JobApplication, s: ApplicationStatus) => {
    if (busyId || s === a.status) return;
    const choice = await confirmStatusChange(api, a, s);
    if (!choice) { reload(); return; }
    setBusyId(a.id);
    try {
      await api.recruiterSetApplicationStatus(a.id, s, choice);
      setFlash(`${a.userName}: ${statusLabel(s)}${choice.notify ? ', email sent' : ', no email'}.`);
      reload();
    } catch (e) { setFlash(e instanceof Error ? e.message : 'Couldn’t change the status.'); }
    finally { setBusyId(null); }
  };
  // Opening the CV counts as "viewed" (once), which tells the candidate.
  const openedCv = (a: JobApplication) => {
    if (a.status !== 'applied') return;
    api.recruiterMarkViewed(a.id).then((r) => { if (r.changed) reload(); }).catch(() => {});
  };

  const defs = useMemo<ColumnDef<JobApplication>[]>(() => [
    {
      id: 'candidate', label: 'Candidate', locked: true, csv: (a) => a.userName,
      render: (a) => (
        <div className="aa-u">
          <span className="aa-u__av" style={{ background: avColor(a.userName) }}>{initials(a.userName)}</span>
          <div>
            <div className="aa-u__name">{a.userName}{a.guest && <span className="aa-pill aa-pill--muted" style={{ marginLeft: 6 }} title="Applied from the public site without an account">Quick Apply</span>}</div>
            <div className="aa-u__mail">
              {a.guest
                ? <><a href={`mailto:${a.guest.email}`}>{a.guest.email}</a>{a.guest.phone && <> · <a href={`tel:${a.guest.phone.replace(/[^\d+]/g, '')}`}>{a.guest.phone}</a></>}</>
                : (a.profile?.headline || (a.profile?.skills?.length ? a.profile.skills.slice(0, 3).join(' · ') : '-'))}
            </div>
            {a.cvUrl && <a href={a.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good" data-testid="applicant-cv" onClick={() => openedCv(a)}><Ic d={ICON.download} size={12} /> {a.cvName || 'CV'}</a>}
          </div>
        </div>
      ),
    },
    { id: 'headline', label: 'Headline', default: false, render: (a) => a.profile?.headline || '-', csv: (a) => a.profile?.headline ?? '' },
    { id: 'email', label: 'Email', default: false, render: (a) => a.guest?.email || '-', csv: (a) => a.guest?.email ?? '' },
    { id: 'location', label: 'Location', default: false, render: (a) => a.profile?.location || '-', csv: (a) => a.profile?.location ?? '' },
    { id: 'skills', label: 'Skills', default: false, render: (a) => (a.profile?.skills ?? []).slice(0, 5).join(', ') || '-', csv: (a) => (a.profile?.skills ?? []).join(', ') },
    { id: 'job', label: 'Applied for', render: (a) => (a.job ? <><div className="aa-u__name">{a.job.title}</div><div className="aa-u__mail">{a.job.company}</div></> : '-'), csv: (a) => (a.job ? `${a.job.title} (${a.job.company})` : '') },
    { id: 'addedBy', label: 'Added by', render: (a) => (a.addedBy ? <span className="aa-pill aa-pill--recruiter" data-testid="added-by">{a.addedBy.name}</span> : <span style={{ color: 'var(--aa-muted)' }}>Self</span>), csv: (a) => a.addedBy?.name ?? 'Self' },
    { id: 'note', label: 'Note', default: false, render: (a) => <div className="aa-trunc" style={{ maxWidth: 220 }} title={a.note}>{a.note || '-'}</div>, csv: (a) => a.note },
    { id: 'status', label: 'Status', render: (a) => <span className={`aa-pill aa-pill--${statusPill(a.status)}`}>{statusLabel(a.status)}</span>, csv: (a) => statusLabel(a.status) },
    { id: 'applied', label: 'Applied', render: (a) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(a.createdAt)}</span>, csv: (a) => a.createdAt ?? '' },
    {
      id: 'review', label: 'Review', locked: true,
      render: (a) => (
        <select className="aa-status-select" aria-label={`Status for ${a.userName}`} value={a.status} disabled={busyId === a.id}
          onChange={(e) => void setStatusOf(a, e.target.value as ApplicationStatus)} data-testid="applicant-status">
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [busyId]);
  const cols = useColumns('partner.candidates', defs);

  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search candidates by name…" />
        <FilterSelect value={status} onChange={(v) => setStatus(v as ApplicationStatus | '')} label="Filter by status"
          options={[['', 'All statuses'], ...STATUS_OPTIONS]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-candidates.csv', cols.csvRows(applicants))} disabled={applicants.length === 0}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      {flash && <p className="aa-msg aa-msg--ok" role="status" data-testid="status-flash">{flash}</p>}
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && !data && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && applicants.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No candidates match. Applications to your jobs appear here.</td></tr>}
              {applicants.map((a) => <tr key={a.id}><ColCells cols={cols} row={a} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? applicants.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= TALENT POOL (job seekers; never staff accounts) ================= */
type PoolRow = { u: DirectoryUser; score: number; dom: { id: string; label: string }; years?: number };
const YEARS = (u: DirectoryUser) => {
  // Same idea as the server: span of the jobs, overlaps once (rough, for the page view).
  const ms = (u.profile?.experience ?? []).map((e) => [Date.parse(e.start || ''), e.end && !/present|current/i.test(e.end) ? Date.parse(e.end) : Date.now()] as const).filter(([a, b]) => a && b && b >= a);
  if (!ms.length) return 0;
  return Math.round(((Math.max(...ms.map((x) => x[1])) - Math.min(...ms.map((x) => x[0]))) / (365.25 * 864e5)) * 10) / 10;
};

function usePoolColumns(tableId: string, { select, onDetail, onForward }: {
  select?: { has: (id: string) => boolean; toggle: (id: string) => void };
  onDetail: (u: DirectoryUser) => void;
  onForward?: (u: DirectoryUser) => void;
}) {
  const defs = useMemo<ColumnDef<PoolRow>[]>(() => [
    ...(select ? [{ id: 'sel', label: '', locked: true, render: (r: PoolRow) => <input type="checkbox" className="aa-check" aria-label={`Select ${r.u.name}`} checked={select.has(r.u.id)} onChange={() => select.toggle(r.u.id)} onClick={(e) => e.stopPropagation()} data-testid="pool-select" /> }] : []),
    { id: 'person', label: 'Person', locked: true, csv: (r) => r.u.name, render: (r) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(r.u.name) }}>{initials(r.u.name)}</span><div><div className="aa-u__name">{r.u.name}</div><div className="aa-u__mail">{r.u.email}</div></div></div> },
    { id: 'email', label: 'Email', default: false, render: (r) => r.u.email, csv: (r) => r.u.email ?? '' },
    { id: 'readiness', label: 'Readiness', csv: (r) => r.score, render: (r) => <span className={`aa-pill aa-pill--${readyClass(r.score)} aa-tnum`} title="Ready to apply: the same 0 to 100 score as the 70% apply rule">{r.score}%</span> },
    { id: 'domain', label: 'Domain', render: (r) => <span className="aa-pill aa-pill--muted">{r.dom.label}</span>, csv: (r) => r.dom.label },
    { id: 'headline', label: 'Headline', render: (r) => <div className="aa-trunc" style={{ maxWidth: 190, color: 'var(--aa-text-2)' }}>{r.u.profile?.headline || '-'}</div>, csv: (r) => r.u.profile?.headline ?? '' },
    { id: 'experience', label: 'Experience', default: false, render: (r) => `${r.years ?? YEARS(r.u)} yrs`, csv: (r) => r.years ?? YEARS(r.u) },
    { id: 'location', label: 'Location', render: (r) => <span style={{ color: 'var(--aa-text-2)' }}>{r.u.profile?.location || '-'}</span>, csv: (r) => r.u.profile?.location ?? '' },
    { id: 'mobile', label: 'Mobile', default: false, render: (r) => r.u.profile?.mobile || '-', csv: (r) => r.u.profile?.mobile ?? '' },
    { id: 'salary', label: 'Expected salary', default: false, render: (r) => r.u.profile?.expectedSalary || '-', csv: (r) => r.u.profile?.expectedSalary ?? '' },
    { id: 'education', label: 'Education', default: false, render: (r) => r.u.profile?.education?.[0] ? `${r.u.profile.education[0].degree || ''} ${r.u.profile.education[0].school || ''}`.trim() : '-', csv: (r) => (r.u.profile?.education ?? []).map((e) => `${e.degree} ${e.school}`.trim()).join('; ') },
    {
      id: 'skills', label: 'Top skills', csv: (r) => (r.u.profile?.skills ?? []).join(', '),
      render: (r) => (r.u.profile?.skills?.length ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxWidth: 230 }}>
          {r.u.profile.skills.slice(0, 4).map((sk) => <span key={sk} className="aa-pill aa-pill--muted" style={{ fontSize: 11 }}>{sk}</span>)}
          {r.u.profile.skills.length > 4 && <span className="aa-note">+{r.u.profile.skills.length - 4}</span>}
        </div>
      ) : '-'),
    },
    { id: 'joined', label: 'Joined', default: false, render: (r) => fmtDate(r.u.createdAt), csv: (r) => r.u.createdAt ?? '' },
    { id: 'cv', label: 'CV', csv: (r) => (r.u.profile?.cvUrl ? 'yes' : 'no'), render: (r) => (r.u.profile?.cvUrl ? <a href={r.u.profile.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good" onClick={(e) => e.stopPropagation()}><Ic d={ICON.download} size={12} /> CV</a> : <span style={{ color: 'var(--aa-muted)' }}>-</span>) },
    {
      id: 'actions', label: '', locked: true,
      render: (r) => (
        <div className="aa-rowact" onClick={(e) => e.stopPropagation()}>
          {onForward && <button className="aa-btn aa-btn--sm" onClick={() => onForward(r.u)} data-testid="pool-forward">Put forward</button>}
          <button className="aa-iconbtn" title="View details" onClick={() => onDetail(r.u)}><Ic d={ICON.eye} size={15} /></button>
        </div>
      ),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [select, onForward]);
  return useColumns(tableId, defs);
}

function PoolTable({ rows, cols, loading, empty, onRow }: { rows: PoolRow[]; cols: ReturnType<typeof usePoolColumns>; loading: boolean; empty: string; onRow: (u: DirectoryUser) => void }) {
  return (
    <div className="aa-table-wrap">
      <table>
        <thead><tr><ColHead cols={cols} /></tr></thead>
        <tbody>
          {loading && !rows.length && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
          {!loading && rows.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">{empty}</td></tr>}
          {rows.map((r) => <tr key={r.u.id} onClick={() => onRow(r.u)} style={{ cursor: 'pointer' }}><ColCells cols={cols} row={r} /></tr>)}
        </tbody>
      </table>
    </div>
  );
}

function PeoplePage({ can }: { can: (p: TalentPermission) => boolean }) {
  const canQuery = can('talent.search');
  const canCreate = can('talent.create');
  // Until the partner picks, follow the permission (it can arrive after the first render).
  const [picked, setMode] = useState<'query' | 'browse' | null>(null);
  const mode = picked ?? (canQuery ? 'query' : 'browse');
  return (
    <>
      {canQuery ? (
        <div className="aa-toolbar">
          <div className="aa-seg">
            <button className={mode === 'query' ? 'is-on' : ''} onClick={() => setMode('query')} data-testid="pool-mode-query">Query builder</button>
            <button className={mode === 'browse' ? 'is-on' : ''} onClick={() => setMode('browse')}>Browse</button>
          </div>
        </div>
      ) : <Locked what="the Query builder"> It searches every member by skills, experience, location and more, and saves your searches.</Locked>}
      {mode === 'query' && canQuery ? <QueryPool canCreate={canCreate} /> : <BrowsePool canCreate={canCreate} />}
    </>
  );
}

function QueryPool({ canCreate }: { canCreate: boolean }) {
  const { api } = useAuth();
  const [q, setQ] = useState<TalentQuery>(() => ({ match: 'all', sort: 'readiness', rules: [newRule('skills'), newRule('experience')] }));
  const [res, setRes] = useState<{ users: TalentResult[]; total: number; page: number; limit: number } | null>(null);
  const [page, setPage] = useState(1);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState('');
  const [detail, setDetail] = useState<DirectoryUser | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [forward, setForward] = useState<{ id: string; name: string }[] | null>(null);
  const [flash, setFlash] = useState('');
  const run = async (p = 1) => {
    setRunning(true); setErr('');
    try { setRes(await api.talentSearch({ ...q, page: p, limit: 50 })); setPage(p); setSel(new Set()); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Search failed.'); }
    finally { setRunning(false); }
  };
  const rows: PoolRow[] = useMemo(() => (res?.users ?? []).map((u) => ({ u, score: u.readiness, years: u.years, dom: domainOf(u) })), [res]);
  const select = useMemo(() => (canCreate ? { has: (id: string) => sel.has(id), toggle: (id: string) => setSel((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; }) } : undefined), [canCreate, sel]);
  const onForward = useMemo(() => (canCreate ? (u: DirectoryUser) => setForward([{ id: u.id, name: u.name }]) : undefined), [canCreate]);
  const cols = usePoolColumns('partner.query', { select, onDetail: setDetail, onForward });
  const exportAll = async () => {
    if (!res) return;
    // Every match, not only this page (up to 2,000).
    const all: PoolRow[] = [];
    for (let p = 1; p <= Math.min(20, Math.ceil(res.total / 100)); p++) {
      const r = await api.talentSearch({ ...q, page: p, limit: 100 });
      all.push(...r.users.map((u) => ({ u, score: u.readiness, years: u.years, dom: domainOf(u) })));
    }
    downloadCsv('huddle-talent-query.csv', cols.csvRows(all));
  };
  return (
    <>
      <QueryBuilder api={api} value={q} onChange={setQ} onRun={() => void run(1)} running={running} />
      {err && <p className="aa-msg" role="alert">{err}</p>}
      {flash && <p className="aa-msg aa-msg--ok" role="status">{flash}</p>}
      {res && (
        <>
          <div className="aa-toolbar">
            <span className="aa-note" data-testid="qb-total"><b>{res.total}</b> {res.total === 1 ? 'person matches' : 'people match'}: {describeQuery(q) || 'everyone'}</span>
            <span className="aa-spacer" />
            {canCreate && sel.size > 0 && (
              <button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => setForward(rows.filter((r) => sel.has(r.u.id)).map((r) => ({ id: r.u.id, name: r.u.name })))} data-testid="pool-forward-selected">
                Put {sel.size} forward for jobs
              </button>
            )}
            <ColumnsMenu cols={cols} />
            <button className="aa-btn aa-btn--sm" onClick={() => void exportAll()} disabled={!res.total}><Ic d={ICON.download} size={14} /> Export CSV</button>
          </div>
          <div className="aa-card">
            <PoolTable rows={rows} cols={cols} loading={running} empty="Nobody matches these rules. Try ANY rule, or fewer rules." onRow={setDetail} />
            <Pager page={page} limit={res.limit} total={res.total} onPage={(p) => void run(p)} />
          </div>
        </>
      )}
      {detail && <UserDetailDrawer user={detail} onClose={() => setDetail(null)} />}
      {forward && <ApplyJobsModal api={api} candidates={forward} onClose={() => setForward(null)} onDone={(m) => { setFlash(m); setSel(new Set()); }} />}
    </>
  );
}

function BrowsePool({ canCreate }: { canCreate: boolean }) {
  const { api } = useAuth();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [minReady, setMinReady] = useState('');   // '', '70', '80', '90'
  const [skill, setSkill] = useState('');
  const [domain, setDomain] = useState('');        // ATS role id
  // Server pages of 50 (name/email search on the server); readiness/skill/domain are
  // computed in the browser and filter the page shown. The Query builder searches everyone.
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [debounced]);
  const { data, loading } = usePage(() => api.recruiterListUsers({ page, limit: 50, search: debounced, role: 'member' }), [page, debounced]);
  const [detail, setDetail] = useState<DirectoryUser | null>(null);
  const [forward, setForward] = useState<{ id: string; name: string }[] | null>(null);
  const [flash, setFlash] = useState('');
  const onForward = useMemo(() => (canCreate ? (u: DirectoryUser) => setForward([{ id: u.id, name: u.name }]) : undefined), [canCreate]);
  const cols = usePoolColumns('partner.pool', { onDetail: setDetail, onForward });

  const all = data?.users ?? [];
  const scored = useMemo(
    () => all.map((u) => ({ u, score: readinessOf(u), dom: domainOf(u) })).sort((a, b) => b.score - a.score),
    [all],
  );
  const domainOpts = useMemo(() => {
    const seen = new Map<string, string>();
    for (const s of scored) if (!seen.has(s.dom.id)) seen.set(s.dom.id, s.dom.label);
    return [['', 'All domains'], ...Array.from(seen, ([id, label]) => [id, label] as [string, string])] as [string, string][];
  }, [scored]);
  const skillQ = skill.trim().toLowerCase();
  const rows = scored.filter(({ u, score, dom }) => {
    if (minReady && score < Number(minReady)) return false;
    if (domain && dom.id !== domain) return false;
    if (skillQ && !(u.profile?.skills ?? []).some((sk) => sk.toLowerCase().includes(skillQ))) return false;
    return true;
  });

  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, email…" />
        <FilterSelect value={minReady} onChange={setMinReady} label="Readiness"
          options={[['', 'Any readiness'], ['70', '70%+ ready'], ['80', '80%+ ready'], ['90', '90%+ ready']]} />
        <FilterSelect value={domain} onChange={setDomain} label="Domain" options={domainOpts} />
      </div>
      <div className="aa-toolbar" style={{ marginTop: -6 }}>
        <SearchBox value={skill} onChange={setSkill} placeholder="Filter by skill (e.g. React, Figma, SQL, CRM)…" />
        <span className="aa-spacer" />
        <span className="aa-note">{loading ? 'Loading…' : (minReady || domain || skillQ) ? `${rows.length} of ${all.length} on this page match` : `${data?.total ?? all.length} people`}</span>
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-talent.csv', cols.csvRows(rows))} disabled={!rows.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      {flash && <p className="aa-msg aa-msg--ok" role="status">{flash}</p>}
      <div className="aa-card">
        <PoolTable rows={rows} cols={cols} loading={loading} empty="No people match these filters." onRow={setDetail} />
        <Pager page={page} limit={data?.limit ?? 50} total={data?.total ?? all.length} onPage={setPage} />
      </div>
      {detail && <UserDetailDrawer user={detail} onClose={() => setDetail(null)} />}
      {forward && <ApplyJobsModal api={api} candidates={forward} onClose={() => setForward(null)} onDone={setFlash} />}
    </>
  );
}

/* ================= POST A JOB (form + JSON import) ================= */
const CATS: [string, string][] = JOB_CATEGORIES.map((c) => [c.value, c.label]);
const JTYPES: [string, string][] = [['full-time', 'Full-time'], ['part-time', 'Part-time'], ['contract', 'Contract'], ['internship', 'Internship']];
const EXPS: [string, string][] = [['entry', 'Entry'], ['mid', 'Mid'], ['senior', 'Senior'], ['lead', 'Lead']];
const EMPTY_JOB = {
  title: '', company: '', category: 'tech', type: 'full-time', experience: 'mid',
  country: '', remote: false, salaryMin: '', salaryMax: '', salaryCurrency: '₹',
  description: '', requirements: '', skills: '', applyUrl: '', source: '', active: true,
};
/** The form as a job. For an edit, empty fields are sent as '' so clearing a field really clears it. */
function buildJobInput(f: typeof EMPTY_JOB, edit = false): JobInput {
  const opt = (v: string) => v.trim() || (edit ? '' : undefined);
  return {
    title: f.title.trim(),
    company: f.company.trim(),
    category: f.category as JobCategory,
    type: f.type as JobType,
    experience: f.experience as JobExperience,
    country: opt(f.country),
    remote: f.remote,
    salaryMin: f.salaryMin ? Number(f.salaryMin) : null,
    salaryMax: f.salaryMax ? Number(f.salaryMax) : null,
    salaryCurrency: f.salaryCurrency.trim() || undefined,
    description: opt(f.description),
    requirements: f.requirements.split('\n').map((s) => s.trim()).filter(Boolean),
    skills: f.skills.split(',').map((s) => s.trim()).filter(Boolean),
    applyUrl: opt(f.applyUrl),
    source: opt(f.source),
    active: f.active,
  };
}
function jobToForm(j: Job): typeof EMPTY_JOB {
  return {
    title: j.title ?? '', company: j.company ?? '', category: j.category ?? 'tech', type: j.type ?? 'full-time', experience: j.experience ?? 'mid',
    country: j.country ?? '', remote: !!j.remote, salaryMin: j.salaryMin != null ? String(j.salaryMin) : '', salaryMax: j.salaryMax != null ? String(j.salaryMax) : '',
    salaryCurrency: j.salaryCurrency ?? '', description: j.description ?? '', requirements: (j.requirements ?? []).join('\n'), skills: (j.skills ?? []).join(', '),
    applyUrl: j.applyUrl ?? '', source: j.source ?? '', active: j.active !== false,
  };
}
function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}><span>{label}</span>{children}</label>;
}

/** The AI draft as job form fields. */
function draftToForm(d: JobAiDraft): Partial<typeof EMPTY_JOB> {
  return {
    title: d.title, company: d.company, category: d.category, type: d.type, experience: d.experience,
    country: d.country, remote: d.remote,
    salaryMin: d.salaryMin != null ? String(d.salaryMin) : '', salaryMax: d.salaryMax != null ? String(d.salaryMax) : '',
    ...(d.salaryCurrency ? { salaryCurrency: d.salaryCurrency } : {}),
    description: d.description, requirements: d.requirements.join('\n'), skills: d.skills.join(', '),
  };
}
function formToDraft(f: typeof EMPTY_JOB): Partial<JobAiDraft> {
  const i = buildJobInput(f);
  return { ...i, country: i.country ?? '', description: i.description ?? '', salaryCurrency: i.salaryCurrency ?? '' } as Partial<JobAiDraft>;
}

function CreateJobPage({ goJobs }: { goJobs: () => void }) {
  const [mode, setMode] = useState<'form' | 'ai' | 'import'>('form');
  const { api } = useAuth();
  const [fill, setFill] = useState<{ v: number; values: Partial<typeof EMPTY_JOB> } | null>(null);
  const [current, setCurrent] = useState<typeof EMPTY_JOB>({ ...EMPTY_JOB });
  return (
    <>
      <div className="aa-toolbar">
        <div className="aa-seg">
          <button className={mode === 'form' ? 'is-on' : ''} onClick={() => setMode('form')}>Single job</button>
          <button className={mode === 'ai' ? 'is-on' : ''} onClick={() => setMode('ai')} data-testid="job-mode-ai">✦ Write with AI</button>
          <button className={mode === 'import' ? 'is-on' : ''} onClick={() => setMode('import')} data-testid="job-mode-json">Bulk JSON (add or update)</button>
        </div>
      </div>
      {mode === 'form' ? <JobForm onCreated={goJobs} api={api} />
        : mode === 'ai' ? (
          <div className="aa-jobwrap">
            <JobAiAssistant api={api} draft={formToDraft(current)} onDraft={(d) => setFill((x) => ({ v: (x?.v ?? 0) + 1, values: draftToForm(d) }))} />
            <JobForm onCreated={goJobs} api={api} fill={fill} onChange={setCurrent} />
          </div>
        ) : <JobImport api={api} />}
    </>
  );
}

function JobForm({ onCreated, api, job, onSaved, onCancel, fill, onChange }: {
  onCreated: () => void; api: ApiClient;
  /** Editing this job instead of posting a new one. */
  job?: Job; onSaved?: (j: Job) => void; onCancel?: () => void;
  /** Values to put in the form (the AI assistant's draft); a new `v` applies them. */
  fill?: { v: number; values: Partial<typeof EMPTY_JOB> } | null;
  onChange?: (f: typeof EMPTY_JOB) => void;
}) {
  const [f, setF] = useState(() => (job ? jobToForm(job) : { ...EMPTY_JOB }));
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (!fill) return;
    setF((cur) => ({ ...cur, ...fill.values }));
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [fill]);
  useEffect(() => { onChange?.(f); }, [f, onChange]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof EMPTY_JOB, v: string | boolean) => setF((cur) => ({ ...cur, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.title.trim() || !f.company.trim()) { setMsg({ ok: false, text: 'Title and company are required.' }); return; }
    if (f.salaryMin && f.salaryMax && Number(f.salaryMin) > Number(f.salaryMax)) { setMsg({ ok: false, text: 'Salary min is more than salary max.' }); return; }
    if (job) {
      const n = job.applicantCount ?? 0;
      const closing = job.active !== false && !f.active;
      const ok = await confirmDialog({
        title: 'Save changes to this job?',
        message: `“${f.title.trim()}” updates right away for everyone who sees it.${n ? ` ${n} application${n === 1 ? '' : 's'} stay as they are.` : ''}${closing ? ' It will be closed, so no one new can apply.' : ''}`,
        confirmLabel: 'Save changes',
      });
      if (!ok) return;
      setBusy(true); setMsg(null);
      try {
        const { job: saved } = await api.recruiterUpdateJob(job.id, buildJobInput(f, true));
        onSaved?.(saved);
      } catch (err) {
        setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not save the job.' });
      } finally { setBusy(false); }
      return;
    }
    setBusy(true); setMsg(null);
    try {
      const { job } = await api.recruiterCreateJob(buildJobInput(f));
      setMsg({ ok: true, text: `Posted “${job.title}” at ${job.company}.` });
      setF({ ...EMPTY_JOB });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not post the job.' });
    } finally { setBusy(false); }
  };
  return (
    <form className={`aa-form${job ? '' : ' aa-card'}${flash ? ' is-filled' : ''}`} onSubmit={submit} data-testid={job ? 'job-edit-form' : 'job-form'}>
      <div className="aa-form__grid">
        <Field label="Job title *"><input data-testid="job-title" value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Senior Angular Developer" required /></Field>
        <Field label="Company *"><input data-testid="job-company" value={f.company} onChange={(e) => set('company', e.target.value)} placeholder="Infosys" required /></Field>
        <Field label="Category"><select value={f.category} onChange={(e) => set('category', e.target.value)}>{CATS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Type"><select value={f.type} onChange={(e) => set('type', e.target.value)}>{JTYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Experience"><select value={f.experience} onChange={(e) => set('experience', e.target.value)}>{EXPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Location"><input value={f.country} onChange={(e) => set('country', e.target.value)} placeholder="Bengaluru, IN" /></Field>
        <Field label="Salary min"><input type="number" value={f.salaryMin} onChange={(e) => set('salaryMin', e.target.value)} placeholder="3000000" /></Field>
        <Field label="Salary max"><input type="number" value={f.salaryMax} onChange={(e) => set('salaryMax', e.target.value)} placeholder="5000000" /></Field>
        <Field label="Currency"><input value={f.salaryCurrency} onChange={(e) => set('salaryCurrency', e.target.value)} placeholder="₹" /></Field>
      </div>
      <Field label="Description" wide><textarea rows={4} value={f.description} onChange={(e) => set('description', e.target.value)} placeholder="About the role…" /></Field>
      <Field label="Requirements (one per line)" wide><textarea rows={3} value={f.requirements} onChange={(e) => set('requirements', e.target.value)} placeholder={'5+ years with Angular\nStrong TypeScript'} /></Field>
      <Field label="Skills (comma separated)" wide><input value={f.skills} onChange={(e) => set('skills', e.target.value)} placeholder="Angular, TypeScript, RxJS" /></Field>
      <div className="aa-form__grid">
        <Field label="External apply URL"><input value={f.applyUrl} onChange={(e) => set('applyUrl', e.target.value)} placeholder="https://company.com/careers/123" /></Field>
        <Field label="Source"><input value={f.source} onChange={(e) => set('source', e.target.value)} placeholder="Company site" /></Field>
      </div>
      <label className="aa-checkline"><input type="checkbox" className="aa-check" checked={f.remote} onChange={(e) => set('remote', e.target.checked)} /> Remote-friendly</label>
      <label className="aa-checkline"><input type="checkbox" className="aa-check" checked={f.active} onChange={(e) => set('active', e.target.checked)} data-testid="job-active" /> {job ? 'Live (people can apply)' : 'Publish immediately (live)'}</label>
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`}>{msg.text}</p>}
      <div className="aa-form__actions">
        {job && <button type="button" className="aa-btn" onClick={onCancel} disabled={busy}>Cancel</button>}
        {msg?.ok && <button type="button" className="aa-btn" onClick={onCreated}>View my jobs →</button>}
        <button type="submit" className="aa-btn aa-btn--primary" disabled={busy} data-testid="job-save">{job ? (busy ? 'Saving…' : 'Save changes') : (busy ? 'Posting…' : 'Post job')}</button>
      </div>
    </form>
  );
}

/** Post new jobs and update existing ones from one JSON array (items with "id" update that job). */
function JobImport({ api }: { api: ApiClient }) {
  const [raw, setRaw] = useState('');
  const [mine, setMine] = useState<Job[] | null>(null);
  const [plan, setPlan] = useState<JobPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number; failed: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [showHelp, setShowHelp] = useState(false);

  /** Every job I can update (all pages). */
  const loadMine = async () => {
    if (mine) return mine;
    const { jobs } = await api.recruiterJobs();
    setMine(jobs);
    return jobs;
  };
  const edit = (v: string) => { setRaw(v); setPlan(null); setResult(null); setErr(''); };
  const useSample = async () => {
    if (raw.trim() && !(await confirmDialog({ title: 'Replace what you pasted?', message: 'The box will be filled with sample JSON.', confirmLabel: 'Use sample' }))) return;
    try { edit(sampleJobsJson(await loadMine())); } catch { edit(sampleJobsJson([])); }
  };
  const exportMine = async () => {
    setErr('');
    try {
      const jobs = await loadMine();
      if (!jobs.length) { setErr('You haven’t posted any jobs yet.'); return; }
      const text = jobsToJson(jobs);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = 'huddlex-my-jobs.json';
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn’t load your jobs.'); }
  };
  const editMine = async () => {
    try {
      const jobs = await loadMine();
      if (!jobs.length) { setErr('You haven’t posted any jobs yet.'); return; }
      if (raw.trim() && !(await confirmDialog({ title: 'Replace what you pasted?', message: `The box will be filled with your ${jobs.length} job${jobs.length === 1 ? '' : 's'}.`, confirmLabel: 'Load my jobs' }))) return;
      edit(jobsToJson(jobs));
    } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn’t load your jobs.'); }
  };
  const loadFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_000_000) { setErr('That file is over 2 MB.'); return; }
    void file.text().then(edit);
  };
  const verify = async () => {
    setErr(''); setResult(null); setPlan(null);
    let jobs: Job[];
    try { jobs = await loadMine(); } catch (e) { setErr(e instanceof Error ? e.message : 'Couldn’t load your jobs.'); return; }
    const p = planJobImport(raw, jobs);
    if ('error' in p) setErr(p.error); else setPlan(p);
  };
  const total = plan ? plan.creates.length + plan.updates.length : 0;
  const run = async () => {
    if (!plan || !total || busy) return;
    const parts = [plan.creates.length ? `post ${plan.creates.length} new job${plan.creates.length === 1 ? '' : 's'}` : '', plan.updates.length ? `update ${plan.updates.length} of your jobs` : ''].filter(Boolean).join(' and ');
    if (!(await confirmDialog({ title: 'Apply this JSON?', message: `This will ${parts}. Changes are live right away.${plan.invalid.length ? ` ${plan.invalid.length} item${plan.invalid.length === 1 ? ' is' : 's are'} skipped.` : ''}`, confirmLabel: 'Apply' }))) return;
    setBusy(true); setErr('');
    let created = 0, updated = 0;
    const failed: string[] = [];
    for (const c of plan.creates) {
      try { await api.recruiterCreateJob(c.input as JobInput); created++; } catch (e) { failed.push(`Item #${c.index + 1}: ${e instanceof Error ? e.message : 'failed'}`); }
    }
    for (const u of plan.updates) {
      try { await api.recruiterUpdateJob(u.id, u.input); updated++; } catch (e) { failed.push(`Item #${u.index + 1}: ${e instanceof Error ? e.message : 'failed'}`); }
    }
    setResult({ created, updated, failed }); setPlan(null); setMine(null); setBusy(false);
    if (!failed.length) setRaw('');
  };
  return (
    <div className="aa-card aa-form" data-testid="job-import">
      <p className="aa-form__hint">
        Paste a JSON array. Items <b>without</b> <code>"id"</code> are posted as new jobs (they need <code>title</code> and <code>company</code>).
        Items <b>with</b> the <code>"id"</code> of one of your jobs update that job, and only the fields you include change.
        {' '}<button type="button" className="aa-linkbtn" onClick={() => setShowHelp((v) => !v)} aria-expanded={showHelp}>{showHelp ? 'Hide fields' : 'Show fields'}</button>
      </p>
      {showHelp && (
        <ul className="aa-import-list aa-import-help" data-testid="job-import-help">
          <li><b>id</b>: one of your jobs, to update it (use “Edit my jobs as JSON” to get the ids)</li>
          <li><b>title</b>, <b>company</b>: text, required for new jobs</li>
          <li><b>category</b>: tech, data, design, product, sales, marketing, hr, finance, operations, support, non-tech</li>
          <li><b>type</b>: full-time, part-time, contract, internship · <b>experience</b>: entry, mid, senior, lead</li>
          <li><b>country</b>, <b>description</b>, <b>source</b>, <b>salaryCurrency</b>: text · <b>applyUrl</b>: https:// link to apply on the company’s site</li>
          <li><b>salaryMin</b>, <b>salaryMax</b>: numbers (or null) · <b>remote</b>, <b>active</b>: true or false</li>
          <li><b>requirements</b>, <b>skills</b>: lists of text, e.g. ["Angular", "TypeScript"]</li>
        </ul>
      )}
      <div className="aa-import-tools">
        <button type="button" className="aa-btn aa-btn--sm" onClick={() => void useSample()} data-testid="job-import-sample">Use sample JSON</button>
        <button type="button" className="aa-btn aa-btn--sm" onClick={() => void editMine()} data-testid="job-import-mine">Edit my jobs as JSON</button>
        <button type="button" className="aa-btn aa-btn--sm" onClick={() => void exportMine()}><Ic d={ICON.download} size={14} /> Download my jobs (.json)</button>
        <label className="aa-btn aa-btn--sm">Open a .json file<input type="file" accept="application/json,.json" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      <textarea className="aa-json" rows={14} value={raw} onChange={(e) => edit(e.target.value)} spellCheck={false} data-testid="job-import-json" aria-label="Jobs JSON"
        placeholder={'[\n  { "title": "Senior Angular Developer", "company": "Acme Software", "skills": ["Angular", "TypeScript"] },\n  { "id": "<one of your job ids>", "active": false }\n]'} />
      {err && <p className="aa-msg" role="alert">{err}</p>}
      {plan && (
        <div className="aa-import-preview" data-testid="job-import-preview">
          <p>
            <b className="aa-up">{plan.creates.length}</b> new · <b className="aa-up">{plan.updates.length}</b> update{plan.updates.length === 1 ? '' : 's'}
            {plan.invalid.length > 0 ? <> · <b className="aa-down">{plan.invalid.length} skipped</b></> : ' · all good'}
          </p>
          {plan.invalid.length > 0 && <ul className="aa-import-errs">{plan.invalid.slice(0, 10).map((x) => <li key={x.index}>Item #{x.index + 1}: {x.why}</li>)}{plan.invalid.length > 10 && <li>…and {plan.invalid.length - 10} more</li>}</ul>}
          {plan.creates.length > 0 && <><h4 className="aa-import-h">New jobs</h4><ul className="aa-import-list">{plan.creates.slice(0, 8).map((c) => <li key={c.index}><b>{c.label}</b></li>)}{plan.creates.length > 8 && <li>…and {plan.creates.length - 8} more</li>}</ul></>}
          {plan.updates.length > 0 && <><h4 className="aa-import-h">Updates</h4><ul className="aa-import-list">{plan.updates.slice(0, 8).map((u) => <li key={u.index}><b>{u.label}</b>: {u.changed.join(', ')}</li>)}{plan.updates.length > 8 && <li>…and {plan.updates.length - 8} more</li>}</ul></>}
        </div>
      )}
      {result && (
        <div className={`aa-msg${result.failed.length ? '' : ' aa-msg--ok'}`} role="status" data-testid="job-import-result">
          Posted {result.created} new job{result.created === 1 ? '' : 's'} and updated {result.updated}.{result.failed.length ? ` ${result.failed.length} failed:` : ''}
          {result.failed.length > 0 && <ul className="aa-import-errs">{result.failed.slice(0, 8).map((f) => <li key={f}>{f}</li>)}</ul>}
        </div>
      )}
      <div className="aa-form__actions">
        <button className="aa-btn" onClick={() => void verify()} disabled={!raw.trim() || busy} data-testid="job-import-verify">Check JSON</button>
        <button className="aa-btn aa-btn--primary" onClick={() => void run()} disabled={!total || busy} data-testid="job-import-run">{busy ? 'Working…' : total ? `Apply ${total} change${total === 1 ? '' : 's'}` : 'Apply'}</button>
      </div>
    </div>
  );
}

/* ================= SHELL ================= */
type Section = 'dashboard' | 'jobs' | 'create-job' | 'candidates' | 'people' | 'add-candidate' | 'templates';
const SECTIONS: { id: Section; label: string; icon: string; group: string; needs?: TalentPermission }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: ICON.dash, group: 'Overview' },
  { id: 'jobs', label: 'My Jobs', icon: ICON.jobs, group: 'Hiring' },
  { id: 'create-job', label: 'Post a Job', icon: ICON.plus, group: 'Hiring' },
  { id: 'candidates', label: 'Candidates', icon: ICON.apps, group: 'Hiring' },
  { id: 'people', label: 'Talent Pool', icon: ICON.users, group: 'Talent' },
  { id: 'add-candidate', label: 'Add candidate', icon: 'M15 19a6 6 0 0 0-12 0M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6', group: 'Talent', needs: 'talent.create' },
  { id: 'templates', label: 'Email templates', icon: 'M4 6h16v12H4zM4 7l8 6 8-6', group: 'Settings', needs: 'talent.templates' },
];
const TITLES: Record<Section, [string, string]> = {
  dashboard: ['Dashboard', 'Your hiring pipeline at a glance'],
  jobs: ['My Jobs', 'Every role you’ve posted'],
  'create-job': ['Post a Job', 'Post one job, or add and update many with JSON'],
  candidates: ['Candidates', 'Everyone who applied to your roles'],
  people: ['Talent Pool', 'Find job seekers by skills, experience, readiness and more'],
  'add-candidate': ['Add candidate', 'Create a job seeker from a CV and put them forward for jobs'],
  templates: ['Email templates', 'The emails candidates get when you change their status'],
};

function sectionFromPath(): Section {
  const seg = location.pathname.split('/').filter(Boolean);
  const s = seg[1] as Section;
  return SECTIONS.some((x) => x.id === s) ? s : 'dashboard';
}

export function RecruiterApp({ exit }: { exit: () => void }) {
  const { user, api } = useAuth();
  const can = useCallback((p: TalentPermission) => hasTalentPermission(user, p), [user]);
  const allowed = useMemo(() => SECTIONS.filter((s) => !s.needs || can(s.needs)), [can]);
  const [section, setSection] = useState<Section>(() => sectionFromPath());
  const [menuOpen, setMenuOpen] = useState(false);
  // The menu is a slide-over only on narrow screens: close it (and its dimming layer) when
  // the window widens or zooms out, and on Escape, so it can't come back over the page later.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const mq = window.matchMedia('(min-width: 861px)');
    const onWide = () => { if (mq.matches) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    onWide();
    mq.addEventListener('change', onWide);
    window.addEventListener('keydown', onKey);
    return () => { mq.removeEventListener('change', onWide); window.removeEventListener('keydown', onKey); };
  }, [menuOpen]);
  const [forward, setForward] = useState<{ id: string; name: string }[] | null>(null);

  useEffect(() => {
    const onPop = () => setSection(sectionFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((s: Section) => {
    const path = s === 'dashboard' ? '/recruiter' : `/recruiter/${s}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    setSection(s);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, []);

  const body = (() => {
    switch (section) {
      case 'jobs': return <JobsPage goCreate={() => go('create-job')} />;
      case 'create-job': return <CreateJobPage goJobs={() => go('jobs')} />;
      case 'candidates': return <CandidatesPage />;
      case 'people': return <PeoplePage can={can} />;
      case 'add-candidate': return can('talent.create')
        ? <CreateFromCvPage mode="partner" goUsers={() => go('people')} onPutForward={(u) => setForward([{ id: u.id, name: u.name }])} />
        : <Locked what="Create candidates" />;
      case 'templates': return can('talent.templates')
        ? <StatusTemplatesEditor api={api} scope="recruiter" partnerName={user?.name ?? ''} />
        : <Locked what="Custom email templates" />;
      default: return <DashboardPage goCandidates={() => go('candidates')} goTalent={() => go('people')} />;
    }
  })();

  const grouped = useMemo(() => {
    const out: { group: string; items: typeof SECTIONS }[] = [];
    for (const s of allowed) {
      let g = out.find((x) => x.group === s.group);
      if (!g) { g = { group: s.group, items: [] }; out.push(g); }
      g.items.push(s);
    }
    return out;
  }, [allowed]);

  return (
    <div className="admin-app">
      <div className="aa-shell">
        <aside className={`aa-side${menuOpen ? ' is-open' : ''}`} aria-label="Talent Partner sections">
          <div className="aa-brand">
            <span className="aa-brand__mark"><BrandMark className="aa-brand__x" /></span>
            <div><div className="aa-brand__name">Huddle Talent Partner</div><div className="aa-brand__sub">Talent Center</div></div>
          </div>
          <nav className="aa-nav">
            {grouped.map((g) => (
              <div key={g.group}>
                <div className="aa-nav__label">{g.group}</div>
                {g.items.map((s) => (
                  <button key={s.id} className={`aa-nav__item${section === s.id ? ' is-on' : ''}`} onClick={() => go(s.id)} aria-current={section === s.id ? 'true' : undefined}>
                    <Ic d={s.icon} size={18} /><span>{s.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <button className="aa-exit" onClick={exit}><Ic d={ICON.back} size={16} /> Back to Huddle</button>
          <div className="aa-side__foot">
            <span className="aa-avatar">{initials(user?.name || 'R')}</span>
            <div className="aa-side__who"><strong>{user?.name}</strong><span>Talent Partner</span></div>
          </div>
        </aside>
        <div className={`aa-scrim${menuOpen ? ' is-show' : ''}`} onClick={() => setMenuOpen(false)} />

        <div className="aa-main">
          <header className="aa-topbar">
            <button className="aa-hamburger" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Ic d={ICON.menu} size={20} /></button>
            <div><div className="aa-topbar__title">{TITLES[section][0]}</div><div className="aa-topbar__sub">{TITLES[section][1]}</div></div>
            <span className="aa-spacer" />
            {section !== 'create-job' && <button className="aa-btn aa-btn--primary" onClick={() => go('create-job')}><Ic d={ICON.plus} size={15} /> Post a job</button>}
          </header>
          <div className="aa-content">{body}</div>
          {forward && <ApplyJobsModal api={api} candidates={forward} onClose={() => setForward(null)} />}
        </div>
      </div>
    </div>
  );
}
