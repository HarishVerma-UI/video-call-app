import { BrandMark } from '../Brand';
// Standalone Admin Control Center — a full-screen app (its own shell, separate
// from the member chrome) for super-admins. Dashboard of real platform metrics
// plus Users / Connections / Posts / Comments / Jobs / Applications / Logs,
// every management table with checkbox selection and CRUD / bulk actions.
import { STATUS_OPTIONS, statusLabel, statusPill } from '../../applicationStatus';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ROLE_LABEL, TALENT_PERMISSIONS, normalizeRole, jobCategoryLabel, JOB_CATEGORIES, type ApplicationStatus, type MentorSession,
  type AdminApplication, type AdminComment, type AdminConnection, type AdminPost,
  type AdminStats, type AdminUser, type ApiClient, type MentorSessionStatus, type AuditEvent, type AuditCategory, type CvPromptSettings,
  type Job, type JobCategory, type JobExperience, type JobInput, type JobType, type Lead, type LeadStatus, type UserRole,
} from '@vca/shared';
import { NavGroups } from './NavGroups';
import { useAuth } from '../../auth/AuthContext';
import '../../admin.css';
import { AreaChart, BarChart, Donut, Funnel } from './charts';
import { UserDetailDrawer } from './UserDetail';
import { UserEditDrawer } from './UserEditDrawer';
import { CreateFromCvPage } from './CreateFromCv';
import { BulkMailPage } from './BulkMail';
import { MentorsAdminPage } from './MentorsAdmin';
import { confirmDialog } from '../ConfirmDialog';
import { SiteSettingsPage } from './SiteSettingsPage';
import { SessionReportModal } from '../mentors/SessionReport';
import { ColCells, ColHead, ColumnsMenu, useColumns, type ColumnDef } from './columns';
import { StatusTemplatesEditor, confirmStatusChange } from './talentTools';

/** A locked checkbox column for selectable tables. */
function selectCol<T extends { id: string }>(sel: Set<string>, toggle: (id: string) => void, allOn: boolean, toggleAll: () => void, label = 'Select'): ColumnDef<T> {
  return {
    id: 'sel', label: '', locked: true, className: 'aa-cellcheck',
    head: <th key="sel" className="aa-cellcheck"><input type="checkbox" className="aa-check" checked={allOn} onChange={toggleAll} aria-label="Select all" /></th>,
    render: (r) => <span onClick={(e) => e.stopPropagation()}><input type="checkbox" className="aa-check" checked={sel.has(r.id)} onChange={() => toggle(r.id)} aria-label={label} /></span>,
  };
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
function fmtTs(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString('en', { day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
}
function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
function downloadJson(name: string, obj: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

/* ---------- selection hook ---------- */
function useSelection(items: { id: string }[]) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => { setSel(new Set()); }, [items]);
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOn = items.length > 0 && items.every((i) => sel.has(i.id));
  const toggleAll = () => setSel(allOn ? new Set() : new Set(items.map((i) => i.id)));
  const clear = () => setSel(new Set());
  return { sel, toggle, toggleAll, allOn, clear };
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

/* ---------- list-controls hook: search + filters + paging, resets page on change ---------- */
function useListControls(initial: Record<string, string> = {}) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [filters, setFiltersState] = useState<Record<string, string>>(initial);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [debounced, filters]);
  const setFilter = (k: string, v: string) => setFiltersState((f) => ({ ...f, [k]: v }));
  return { search, setSearch, debounced, filters, setFilter, page, setPage };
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
  cog: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  dash: 'M4 4h6v8H4zM14 4h6v5h-6zM14 13h6v7h-6zM4 16h6v4H4z',
  users: 'M9 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 20a5.5 5.5 0 0 1 11 0M16 6.5a3 3 0 0 1 0 6M18 20a4.8 4.8 0 0 0-3-4.4',
  conn: 'M6 8l12 8M6 6a2 2 0 1 0 .1 0M18 18a2 2 0 1 0 .1 0M18 6a2 2 0 1 0 .1 0',
  posts: 'M4 4h16v12H9l-4 3zM7 9h10M7 13h7',
  comments: 'M21 15a3 3 0 0 1-3 3H8l-4 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3z',
  jobs: 'M3 7h18v13H3zM8 7V5h8v2',
  apps: 'M8 3H6a2 2 0 0 0-2 2v14l4-3h10a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2M9 12l2 2 4-4',
  logs: 'M4 5h16M4 10h16M4 15h10M4 20h7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4-4',
  trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13',
  download: 'M12 3v12M8 11l4 4 4-4M5 21h14',
  back: 'M15 18l-6-6 6-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  dot3: 'M5 12h.01M12 12h.01M19 12h.01',
  dot: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2',
  cv: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 18v-6M9 15l3-3 3 3',
  plus: 'M12 5v14M5 12h14',
  eye: 'M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
  mentor: 'M22 10 12 5 2 10l10 5 10-5ZM6 12v5c3 2 9 2 12 0v-5',
  lead: 'M4 4h16v12H5.2L4 17.2V4zM8 9h8M8 12h5',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
};

function roleCls(role?: UserRole | string): string {
  const r = normalizeRole(role || 'member');
  return r === 'super_admin' ? 'admin' : r === 'recruiter' ? 'recruiter' : 'member';
}

/* ================= ONLINE ================= */
/** Who is signed in with the app open right now; refreshes every 20 s. */
function useOnline(): { count: number; users: { userId: string; name: string }[] } | null {
  const { api } = useAuth();
  const [online, setOnline] = useState<{ count: number; users: { userId: string; name: string }[] } | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.adminStats().then((s) => { if (live) setOnline(s.online ?? { count: 0, users: [] }); }).catch(() => {});
    load();
    const t = setInterval(load, 20_000);
    return () => { live = false; clearInterval(t); };
  }, [api]);
  return online;
}

/* ================= DASHBOARD ================= */
/** A 12-point (or fewer) trend line: muted line, the latest point in the accent. Hover a point for its value. */
function Sparkline({ data, labels, name }: { data: number[]; labels: string[]; name: string }) {
  if (data.length < 2) return null;
  const W = 120, H = 34, P = 4;
  const max = Math.max(...data, 1), min = Math.min(...data, 0);
  const x = (i: number) => P + (i * (W - P * 2)) / (data.length - 1);
  const y = (v: number) => H - P - ((v - min) / (max - min || 1)) * (H - P * 2);
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = data.length - 1;
  return (
    <svg className="aa-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${name}: ${data.map((v, i) => `${labels[i]} ${v}`).join(', ')}`}>
      <path d={d} fill="none" stroke="var(--aa-muted)" strokeOpacity=".55" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={x(last)} cy={y(data[last]!)} r="4" fill="var(--aa-accent)" stroke="var(--aa-surface)" strokeWidth="2" />
      {data.map((v, i) => (
        <rect key={i} x={x(i) - (W / data.length) / 2} y={0} width={W / data.length} height={H} fill="transparent">
          <title>{`${labels[i]}: ${fmt(v)}`}</title>
        </rect>
      ))}
    </svg>
  );
}

function DashboardPage({ go }: { go: (s: Section) => void }) {
  const { api } = useAuth();
  const { data: stats } = usePage<AdminStats>(() => api.adminStats());
  const online = useOnline();
  const { data: audit } = usePage(() => api.adminAudit({ limit: 6 }));
  const { data: counts } = usePage(async () => {
    const [p, c, cn] = await Promise.all([
      api.adminListPosts({ limit: 1 }), api.adminListComments({ limit: 1 }), api.adminListConnections({ limit: 1 }),
    ]);
    return { posts: p.total, comments: c.total, connections: cn.total };
  });
  const { data: mentorRows } = usePage(() => api.adminMentors().then((r) => r.mentors).catch(() => []));
  if (!stats) return <div className="aa-skeleton" />;

  const k = stats.kpis;
  const pct = (n: number | null | undefined) => (n == null ? '–' : `${n}%`);
  type Tile = { label: string; val: string | number; sub?: string; icon: string; c: string; to?: Section; testId?: string };
  const groups: { title: string; tiles: Tile[] }[] = [
    { title: 'People', tiles: [
      { label: 'Online now', val: online?.count ?? stats.online?.count ?? 0, sub: 'with huddlex open', icon: ICON.dot, c: '--aa-good' },
      { label: 'Total users', val: stats.totalUsers, sub: `+${stats.recentSignups} this week${k ? ` · +${k.signups30d} in 30 days` : ''}`, icon: ICON.users, c: '--aa-s1', to: 'users', testId: 'kpi-users' },
      { label: 'Active today', val: k?.activeToday ?? '–', sub: k ? `${k.active30d} active in 30 days` : undefined, icon: ICON.spark, c: '--aa-s3', to: 'users' },
      { label: 'Job-ready profiles', val: k?.jobReady ?? '–', sub: k?.withCv != null ? `${k.withCv} with a CV` : '70%+ complete', icon: ICON.cv, c: '--aa-s4', to: 'users' },
      { label: 'Talent partners', val: stats.byRole.recruiter || 0, sub: `${stats.byRole.super_admin || 0} admin${stats.byRole.super_admin === 1 ? '' : 's'}`, icon: ICON.users, c: '--aa-s7', to: 'users' },
      { label: 'Mentors', val: k?.mentors ?? '–', icon: ICON.mentor, c: '--aa-s5', to: 'mentors' },
    ] },
    { title: 'Hiring', tiles: [
      { label: 'Live jobs', val: stats.jobsActive, sub: `of ${stats.jobsTotal}${k?.jobsNew7d != null ? ` · ${k.jobsNew7d} new this week` : ''}`, icon: ICON.jobs, c: '--aa-s4', to: 'jobs', testId: 'kpi-jobs' },
      { label: 'Applications', val: stats.applicationsTotal, sub: k?.applications7d != null ? `${k.applications7d} this week` : undefined, icon: ICON.apps, c: '--aa-s6', to: 'applications' },
      { label: 'Candidates applying', val: k?.applicants ?? '–', sub: 'unique people', icon: ICON.users, c: '--aa-s1', to: 'applications' },
      { label: 'Selected rate', val: pct(k?.hireRate), sub: `${stats.applicationsByStatus.hired} selected`, icon: ICON.apps, c: '--aa-good', to: 'applications' },
      { label: 'Talent requests', val: k?.leads?.total ?? '–', sub: k?.leads ? `${k.leads.open} open` : undefined, icon: ICON.lead, c: '--aa-s2', to: 'leads' },
      { label: 'Jobs on other sites', val: k?.jobsExternal ?? '–', sub: 'apply on the company site', icon: ICON.jobs, c: '--aa-s7', to: 'jobs' },
    ] },
    { title: 'Mentoring & community', tiles: [
      { label: 'Mentor sessions', val: k?.sessions?.total ?? '–', sub: k?.sessions ? `${k.sessions.upcoming} upcoming · ${k.sessions.completed} done` : undefined, icon: ICON.mentor, c: '--aa-s5', to: 'mentor-sessions' },
      { label: 'Mentor rating', val: k?.sessions?.avgRating != null ? `${k.sessions.avgRating} ★` : '–', sub: 'average from mentees', icon: ICON.spark, c: '--aa-s2', to: 'mentor-sessions' },
      { label: 'Live calls', val: stats.activeCalls.rooms, sub: `${stats.activeCalls.participants} people in calls`, icon: ICON.dot, c: '--aa-good' },
      { label: 'Connections', val: counts?.connections ?? '–', icon: ICON.conn, c: '--aa-s3', to: 'connections' },
      { label: 'Posts', val: counts?.posts ?? '–', icon: ICON.posts, c: '--aa-s2', to: 'posts' },
      { label: 'Comments', val: counts?.comments ?? '–', icon: ICON.comments, c: '--aa-s5', to: 'comments' },
    ] },
  ];
  // Headline: this week, with the trend where there is real history behind it.
  const growth = stats.userGrowth;
  const monthlyNew = growth.map((m, i) => Math.max(0, m.total - (i ? growth[i - 1]!.total : m.total)));
  const heroes: { label: string; val: number | string; sub: string; to?: Section; spark?: { data: number[]; labels: string[] }; testId: string }[] = [
    { label: 'New members', val: stats.recentSignups, sub: 'last 7 days', to: 'users', testId: 'hero-signups',
      spark: growth.length > 2 ? { data: monthlyNew.slice(1), labels: growth.slice(1).map((m) => m.label) } : undefined },
    { label: 'Active members', val: stats.recentLogins, sub: 'signed in, last 7 days', to: 'logs', testId: 'hero-logins',
      spark: { data: stats.dailyActivity.map((d) => d.count), labels: stats.dailyActivity.map((d) => d.day) } },
    { label: 'New jobs', val: k?.jobsNew7d ?? '–', sub: `${fmt(stats.jobsActive)} live now`, to: 'jobs', testId: 'hero-jobs' },
    { label: 'Applications', val: k?.applications7d ?? '–', sub: `${fmt(stats.applicationsTotal)} all time`, to: 'applications', testId: 'hero-apps' },
  ];
  // What an admin should look at next (only things with a count).
  const unpriced = (mentorRows ?? []).filter((m) => !m.price).length;
  const unverified = (mentorRows ?? []).filter((m) => !m.verified).length;
  type Todo = { n: number; text: string; to: Section; tone: 'warn' | 'info' };
  const todo = ([
    { n: stats.applicationsByStatus.applied, text: 'applications waiting for a first look', to: 'applications', tone: 'warn' },
    { n: k?.leads?.open ?? 0, text: 'open talent requests from companies', to: 'leads', tone: 'warn' },
    { n: k?.sessions?.upcoming ?? 0, text: 'mentor sessions coming up', to: 'mentor-sessions', tone: 'info' },
    { n: unpriced, text: `mentor${unpriced === 1 ? '' : 's'} without a price`, to: 'mentors', tone: 'warn' },
    { n: unverified, text: `mentor${unverified === 1 ? '' : 's'} not verified yet`, to: 'mentors', tone: 'info' },
  ] as Todo[]).filter((t) => t.n > 0);

  const catPalette = ['--aa-s1', '--aa-s2', '--aa-s3', '--aa-s4', '--aa-s5', '--aa-s6', '--aa-s7', '--aa-accent'];
  const catSegments = JOB_CATEGORIES
    .map((c, i) => ({ name: c.label, value: stats.jobsByCategory[c.value] ?? 0, color: `var(${catPalette[i % catPalette.length]})` }))
    .filter((s) => s.value > 0);

  return (
    <>
      <div className="aa-dash-top">
        <section className="aa-card aa-heroes" aria-label="This week">
          <div className="aa-card__head"><h3>This week</h3><span className="aa-sub">updated {new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span></div>
          <div className="aa-heroes__row">
            {heroes.map((h) => (
              <button type="button" key={h.label} className="aa-hero" onClick={() => h.to && go(h.to)} data-testid={h.testId}>
                <span className="aa-hero__label">{h.label}</span>
                <span className="aa-hero__val aa-tnum">{typeof h.val === 'number' ? fmt(h.val) : h.val}</span>
                <span className="aa-hero__sub">{h.sub}</span>
                {h.spark && <span className="aa-hero__spark"><Sparkline data={h.spark.data} labels={h.spark.labels} name={h.label} /><small>{h.label === 'New members' ? 'new per month' : 'sign-ins per day'}</small></span>}
              </button>
            ))}
          </div>
        </section>
        <section className="aa-card aa-todo" aria-label="Needs attention" data-testid="admin-todo">
          <div className="aa-card__head"><h3>Needs attention</h3></div>
          {todo.length === 0 ? <div className="aa-empty">All clear. Nothing is waiting on you.</div> : (
            <ul>
              {todo.map((t) => (
                <li key={t.text}>
                  <button type="button" onClick={() => go(t.to)} className={`aa-todo__item aa-todo__item--${t.tone}`}>
                    <b className="aa-tnum">{fmt(t.n)}</b><span>{t.text}</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {groups.map((g) => (
        <section className="aa-kgroup" key={g.title} aria-label={g.title}>
          <h2 className="aa-kgroup__title">{g.title}</h2>
          <div className="aa-ktiles">
            {g.tiles.map((t) => {
              const inner = (
                <>
                  <span className="aa-ktile__ic" style={{ background: `color-mix(in srgb, var(${t.c}) 14%, transparent)`, color: `var(${t.c})` }}><Ic d={t.icon} size={16} /></span>
                  <span className="aa-ktile__label">{t.label}</span>
                  <span className="aa-ktile__val aa-tnum">{typeof t.val === 'number' ? fmt(t.val) : t.val}</span>
                  {t.sub && <span className="aa-ktile__sub">{t.sub}</span>}
                </>
              );
              return t.to
                ? <button type="button" className="aa-ktile" key={t.label} onClick={() => go(t.to!)} data-testid={t.testId} title={`Open ${t.label.toLowerCase()}`}>{inner}</button>
                : <div className="aa-ktile" key={t.label} data-testid={t.testId}>{inner}</div>;
            })}
          </div>
        </section>
      ))}

      <div className="aa-card" data-testid="admin-online">
        <div className="aa-card__head"><h3><span className="aa-live-dot" aria-hidden="true" /> Online now</h3><span className="aa-sub">{(online ?? stats.online)?.count ?? 0} signed in with huddle open · updates every 20 s</span></div>
        {((online ?? stats.online)?.users.length ?? 0) === 0 ? <div className="aa-empty">Nobody else is online right now.</div> : (
          <div className="aa-online">
            {(online ?? stats.online)!.users.map((u) => (
              <span className="aa-online__u" key={u.userId}><span className="aa-u__av aa-u__av--sm" style={{ background: avColor(u.name) }}>{initials(u.name)}<i className="aa-online__dot" /></span>{u.name || 'Member'}</span>
            ))}
          </div>
        )}
      </div>

      <div className="aa-grid-3">
        <div className="aa-card">
          <div className="aa-card__head"><h3>User growth</h3><span className="aa-sub">cumulative · last 12 months</span></div>
          <div className="aa-chart-body"><AreaChart data={stats.userGrowth.map((m) => m.total)} labels={stats.userGrowth.map((m) => m.label)} /></div>
        </div>
        <div className="aa-card">
          <div className="aa-card__head"><h3>Jobs by domain</h3><span className="aa-sub">{stats.jobsTotal} total</span></div>
          <Donut segments={catSegments} />
        </div>
      </div>

      <div className="aa-grid-2">
        <div className="aa-card">
          <div className="aa-card__head"><h3>Daily activity</h3><span className="aa-sub">logins · last 7 days</span></div>
          <div className="aa-chart-body"><BarChart data={stats.dailyActivity.map((d) => d.count)} labels={stats.dailyActivity.map((d) => d.day)} color="var(--aa-s3)" /></div>
        </div>
        <div className="aa-card">
          <div className="aa-card__head"><h3>Applications funnel</h3><span className="aa-sub">by status</span></div>
          <Funnel stages={[
            { name: 'Applied', value: stats.applicationsByStatus.applied, color: 'var(--aa-s1)' },
            { name: 'Shortlisted', value: stats.applicationsByStatus.shortlisted, color: 'var(--aa-s7)' },
            { name: 'Interview', value: stats.applicationsByStatus.interview, color: 'var(--aa-s4)' },
            { name: 'Offer', value: stats.applicationsByStatus.offer, color: 'var(--aa-s3)' },
            { name: 'Selected', value: stats.applicationsByStatus.hired, color: 'var(--aa-good)' },
            { name: 'Not selected', value: stats.applicationsByStatus.rejected, color: 'var(--aa-crit)' },
          ]} />
        </div>
      </div>

      <div className="aa-card">
        <div className="aa-card__head"><h3>Recent activity</h3></div>
        <div className="aa-feed">
          {!audit ? <div className="aa-empty">Loading…</div> : audit.events.length === 0 ? <div className="aa-empty">No activity recorded yet.</div> :
            audit.events.map((e) => (
              <div className="aa-feeditem" key={e.id}>
                <span className="aa-feed-dot" style={{ background: 'var(--aa-accent-soft)', color: 'var(--aa-accent)' }}><Ic d={ICON.logs} size={16} /></span>
                <div className="aa-feed-main"><p><b>{e.actorName}</b> {e.action}{e.target ? <>: <b>{e.target}</b></> : ''}</p><span className="aa-t">{ago(e.ts)}</span></div>
              </div>
            ))}
        </div>
      </div>
    </>
  );
}

/* ================= shared table pieces ================= */
function BulkBar({ n, children, onClear }: { n: number; children: ReactNode; onClear: () => void }) {
  if (n === 0) return null;
  return (
    <div className="aa-bulkbar">
      <span>{n} selected</span>
      <span className="aa-spacer" />
      {children}
      <button className="aa-btn aa-btn--sm" onClick={onClear}>Clear</button>
    </div>
  );
}

/* ================= USERS ================= */
function UsersPage() {
  const { api, user } = useAuth();
  const { search, setSearch, debounced, filters, setFilter, page, setPage } = useListControls({ role: '' });
  const role = filters.role as UserRole | '';
  const { data, loading, reload } = usePage(() => api.adminListUsers({ page, limit: 25, search: debounced, role }), [page, debounced, role]);
  const users = data?.users ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(users);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<AdminUser | null>(null);
  const [edit, setEdit] = useState<AdminUser | null>(null);
  const online = useOnline();
  const onlineIds = useMemo(() => new Set(online?.users.map((u) => u.userId) ?? []), [online]);
  const defs = useMemo<ColumnDef<AdminUser>[]>(() => [
    selectCol<AdminUser>(sel, toggle, allOn, toggleAll),
    { id: 'user', label: 'User', locked: true, csv: (u) => u.name, render: (u) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(u.name) }}>{initials(u.name)}{onlineIds.has(u.id) && <i className="aa-online__dot" title="Online now" />}</span><div><div className="aa-u__name">{u.name}{onlineIds.has(u.id) && <span className="aa-online__tag">Online</span>}</div><div className="aa-u__mail">{u.email}</div></div></div> },
    { id: 'email', label: 'Email', default: false, render: (u) => u.email, csv: (u) => u.email ?? '' },
    { id: 'role', label: 'Role', csv: (u) => ROLE_LABEL[normalizeRole(u.role || 'member')], render: (u) => <><span className={`aa-pill aa-pill--${roleCls(u.role)}`}>{ROLE_LABEL[normalizeRole(u.role || 'member')]}</span>{u.recruiterApplication?.status === 'pending' && <span className="aa-pill aa-pill--warn" title="Applied as talent partner, awaiting approval" style={{ marginLeft: 6 }}>Talent Partner · pending</span>}</> },
    { id: 'permissions', label: 'Partner permissions', default: false, csv: (u) => (u.permissions ?? []).join(' '), render: (u) => (normalizeRole(u.role) === 'recruiter' ? (u.permissions?.length ? TALENT_PERMISSIONS.filter((p) => u.permissions!.includes(p.id)).map((p) => p.label).join(', ') : 'Basic') : '-') },
    { id: 'headline', label: 'Headline', csv: (u) => u.profile?.headline ?? '', render: (u) => <div className="aa-trunc" style={{ maxWidth: 200, color: 'var(--aa-text-2)' }}>{u.profile?.headline || '-'}</div> },
    { id: 'mobile', label: 'Phone', default: false, render: (u) => u.profile?.mobile || '-', csv: (u) => u.profile?.mobile ?? '' },
    { id: 'location', label: 'Location', default: false, render: (u) => u.profile?.location || '-', csv: (u) => u.profile?.location ?? '' },
    { id: 'skills', label: 'Skills', default: false, render: (u) => (u.profile?.skills ?? []).slice(0, 5).join(', ') || '-', csv: (u) => (u.profile?.skills ?? []).join(', ') },
    { id: 'salary', label: 'Expected salary', csv: (u) => u.profile?.expectedSalary ?? '', render: (u) => <span style={{ color: 'var(--aa-text-2)' }}>{u.profile?.expectedSalary || '-'}</span> },
    { id: 'cv', label: 'CV', csv: (u) => (u.profile?.cvUrl ? 'yes' : 'no'), render: (u) => (u.profile?.cvUrl ? <a href={u.profile.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good" onClick={(e) => e.stopPropagation()}><Ic d={ICON.download} size={12} /> CV</a> : <span style={{ color: 'var(--aa-muted)' }}>-</span>) },
    { id: 'joined', label: 'Joined', render: (u) => fmtDate(u.createdAt), csv: (u) => u.createdAt ?? '' },
    { id: 'last', label: 'Last active', csv: (u) => u.lastLoginAt ?? '', render: (u) => <span style={{ color: 'var(--aa-muted)' }}>{u.lastLoginAt ? ago(new Date(u.lastLoginAt).getTime()) : '-'}</span> },
    {
      id: 'actions', label: '', locked: true,
      render: (u) => (
        <div className="aa-rowact" onClick={(e) => e.stopPropagation()}>
          <button className="aa-iconbtn" title="View details" onClick={() => setDetail(u)}><Ic d={ICON.eye} size={15} /></button>
          <button className="aa-iconbtn" title="Edit user" onClick={() => setEdit(u)}><Ic d={ICON.edit} size={15} /></button>
          <button className="aa-iconbtn aa-iconbtn--danger" title="Delete user" disabled={u.id === user?.id} onClick={() => del([u.id])}><Ic d={ICON.trash} size={15} /></button>
        </div>
      ),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn, onlineIds, user?.id, busy]);
  const cols = useColumns('admin.users', defs);

  const del = async (ids: string[]) => {
    if (!ids.length || busy) return;
    if (!(await confirmDialog({ title: `Delete ${ids.length} user${ids.length > 1 ? 's' : ''}?`, message: 'This also removes their posts, connections and messages. It cannot be undone.', danger: true }))) return;
    setBusy(true);
    try { await api.adminBulkDeleteUsers(ids); clear(); reload(); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search candidates by name, email…" />
        <FilterSelect value={role} onChange={(v) => setFilter('role', v)} label="Filter by role"
          options={[['', 'All roles'], ['member', 'Job Seekers'], ['recruiter', 'Talent Partners'], ['super_admin', 'Super Admins']]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-users.csv', cols.csvRows(sel.size ? users.filter((u) => sel.has(u.id)) : users))} disabled={!users.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && users.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No users match.</td></tr>}
              {(users as AdminUser[]).map((u) => (
                <tr key={u.id} className={sel.has(u.id) ? 'is-sel' : ''} onClick={() => setDetail(u)} style={{ cursor: 'pointer' }}><ColCells cols={cols} row={u} /></tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? users.length} onPage={setPage} />
      </div>
      {detail && <UserDetailDrawer user={detail} onClose={() => setDetail(null)} loadActivity={() => api.adminUserActivity(detail.id)} />}
      {edit && <UserEditDrawer user={edit} onClose={() => setEdit(null)} onSaved={(u) => { setEdit(u); reload(); }} />}
    </>
  );
}

/* ================= CONNECTIONS ================= */
function ConnectionsPage() {
  const { api } = useAuth();
  const { filters, setFilter, page, setPage } = useListControls({ status: '' });
  const status = filters.status as 'pending' | 'accepted' | '';
  const { data, loading } = usePage(() => api.adminListConnections({ page, limit: 25, status }), [page, status]);
  const conns = (data?.connections ?? []).map((c) => ({ ...c, id: c.pair }));
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(conns);
  type Conn = AdminConnection & { id: string };
  const defs = useMemo<ColumnDef<Conn>[]>(() => [
    selectCol<Conn>(sel, toggle, allOn, toggleAll, 'Select connection'),
    { id: 'from', label: 'From', locked: true, csv: (c) => c.from.name, render: (c) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.from.name) }}>{initials(c.from.name)}</span><span className="aa-u__name">{c.from.name}</span></div> },
    { id: 'to', label: 'To', csv: (c) => c.to.name, render: (c) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.to.name) }}>{initials(c.to.name)}</span><span className="aa-u__name">{c.to.name}</span></div> },
    { id: 'status', label: 'Status', csv: (c) => c.status, render: (c) => <span className={`aa-pill aa-pill--${c.status === 'accepted' ? 'good' : 'warn'}`}>{c.status === 'accepted' ? 'Accepted' : 'Pending'}</span> },
    { id: 'requested', label: 'Requested', csv: (c) => c.createdAt, render: (c) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(c.createdAt)}</span> },
    { id: 'responded', label: 'Responded', csv: (c) => (c.status === 'accepted' ? c.updatedAt : ''), render: (c) => <span style={{ color: 'var(--aa-muted)' }}>{c.status === 'accepted' ? fmtDate(c.updatedAt) : '-'}</span> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn]);
  const cols = useColumns('admin.connections', defs);
  const exportSel = () => downloadCsv('huddle-connections.csv', cols.csvRows(conns.filter((c) => sel.has(c.id))));
  return (
    <>
      <div className="aa-toolbar">
        <FilterSelect value={status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All connections'], ['accepted', 'Accepted'], ['pending', 'Pending']]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm" onClick={exportSel}><Ic d={ICON.download} size={14} /> Export CSV</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && conns.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No connections.</td></tr>}
              {(conns as Conn[]).map((c) => <tr key={c.pair} className={sel.has(c.pair) ? 'is-sel' : ''}><ColCells cols={cols} row={c} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? conns.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= POSTS ================= */
function PostsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, page, setPage } = useListControls();
  const { data, loading, reload } = usePage(() => api.adminListPosts({ page, limit: 25, search: debounced }), [page, debounced]);
  const posts = data?.posts ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(posts);
  const [busy, setBusy] = useState(false);
  const del = async (ids: string[]) => {
    if (!ids.length || busy || !(await confirmDialog({ title: `Delete ${ids.length} post${ids.length > 1 ? 's' : ''}?`, message: 'This cannot be undone.', danger: true }))) return;
    setBusy(true);
    try { await api.adminBulkDeletePosts(ids); clear(); reload(); } finally { setBusy(false); }
  };
  const defs = useMemo<ColumnDef<AdminPost>[]>(() => [
    selectCol<AdminPost>(sel, toggle, allOn, toggleAll, 'Select post'),
    { id: 'author', label: 'Author', locked: true, csv: (p) => p.authorName, render: (p) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(p.authorName) }}>{initials(p.authorName)}</span><span className="aa-u__name">{p.authorName}</span></div> },
    { id: 'content', label: 'Content', csv: (p) => p.text, render: (p) => <div className="aa-trunc">{p.text || <em style={{ color: 'var(--aa-muted)' }}>photo</em>}</div> },
    { id: 'likes', label: 'Likes', csv: (p) => p.likeCount, render: (p) => <span className="aa-tnum">{p.likeCount}</span> },
    { id: 'comments', label: 'Comments', csv: (p) => p.commentCount, render: (p) => <span className="aa-tnum">{p.commentCount}</span> },
    { id: 'posted', label: 'Posted', csv: (p) => p.createdAt ?? '', render: (p) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(p.createdAt)}</span> },
    { id: 'actions', label: '', locked: true, render: (p) => <div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete post" onClick={() => del([p.id])}><Ic d={ICON.trash} size={15} /></button></div> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn, busy]);
  const cols = useColumns('admin.posts', defs);
  return (
    <>
      <div className="aa-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search posts by author or text…" /><span className="aa-spacer" /><ColumnsMenu cols={cols} /></div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && posts.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No posts match.</td></tr>}
              {(posts as AdminPost[]).map((p) => <tr key={p.id} className={sel.has(p.id) ? 'is-sel' : ''}><ColCells cols={cols} row={p} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? posts.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= COMMENTS ================= */
function CommentsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, page, setPage } = useListControls();
  const { data, loading, reload } = usePage(() => api.adminListComments({ page, limit: 25, search: debounced }), [page, debounced]);
  const comments = data?.comments ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(comments);
  const [busy, setBusy] = useState(false);
  const del = async (ids: string[]) => {
    if (!ids.length || busy || !(await confirmDialog({ title: `Delete ${ids.length} comment${ids.length > 1 ? 's' : ''}?`, message: 'This cannot be undone.', danger: true }))) return;
    setBusy(true);
    try {
      for (const id of ids) { const c = comments.find((x) => x.id === id); if (c) await api.adminDeleteComment(c.postId, c.id); }
      clear(); reload();
    } finally { setBusy(false); }
  };
  const defs = useMemo<ColumnDef<AdminComment>[]>(() => [
    selectCol<AdminComment>(sel, toggle, allOn, toggleAll, 'Select comment'),
    { id: 'author', label: 'Author', locked: true, csv: (c) => c.name, render: (c) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.name) }}>{initials(c.name)}</span><span className="aa-u__name">{c.name}</span></div> },
    { id: 'comment', label: 'Comment', csv: (c) => c.text, render: (c) => <div className="aa-trunc" style={{ maxWidth: 240 }}>{c.text}</div> },
    { id: 'post', label: 'On post', csv: (c) => `${c.postAuthor}: ${c.postExcerpt}`, render: (c) => <div className="aa-trunc" style={{ maxWidth: 200, color: 'var(--aa-text-2)' }}>{c.postAuthor}: {c.postExcerpt}</div> },
    { id: 'when', label: 'When', csv: (c) => (c.ts ? new Date(c.ts).toISOString() : ''), render: (c) => <span style={{ color: 'var(--aa-muted)' }}>{c.ts ? ago(c.ts) : '-'}</span> },
    { id: 'actions', label: '', locked: true, render: (c) => <div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete comment" onClick={() => del([c.id])}><Ic d={ICON.trash} size={15} /></button></div> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn, busy, comments]);
  const cols = useColumns('admin.comments', defs);
  return (
    <>
      <div className="aa-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search comments by author or text…" /><span className="aa-spacer" /><ColumnsMenu cols={cols} /></div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && comments.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No comments match.</td></tr>}
              {(comments as AdminComment[]).map((c) => <tr key={c.id} className={sel.has(c.id) ? 'is-sel' : ''}><ColCells cols={cols} row={c} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? comments.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= JOBS ================= */
function JobsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, filters, setFilter, page, setPage } = useListControls({ status: '', category: '' });
  const { data, loading, reload } = usePage(() => api.adminListJobs({ page, limit: 25, search: debounced, status: filters.status, category: filters.category }), [page, debounced, filters.status, filters.category]);
  const jobs = data?.jobs ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(jobs);
  const [busy, setBusy] = useState(false);
  const del = async (ids: string[]) => {
    if (!ids.length || busy || !(await confirmDialog({ title: `Delete ${ids.length} job${ids.length > 1 ? 's' : ''}?`, message: 'Their applications are removed too. This cannot be undone.', danger: true }))) return;
    setBusy(true);
    try { await api.adminBulkDeleteJobs(ids); clear(); reload(); } finally { setBusy(false); }
  };
  const catPill = (c: string) => (c === 'tech' ? 'recruiter' : 'muted');
  const defs = useMemo<ColumnDef<Job>[]>(() => [
    selectCol<Job>(sel, toggle, allOn, toggleAll, 'Select job'),
    { id: 'role', label: 'Role', locked: true, csv: (j) => j.title, render: (j) => <><div className="aa-u__name">{j.title}</div><div className="aa-u__mail">{j.company}</div></> },
    { id: 'company', label: 'Company', default: false, render: (j) => j.company, csv: (j) => j.company },
    { id: 'category', label: 'Category', csv: (j) => jobCategoryLabel(j.category), render: (j) => <span className={`aa-pill aa-pill--${catPill(j.category)}`}>{jobCategoryLabel(j.category)}</span> },
    { id: 'type', label: 'Type', csv: (j) => j.type, render: (j) => <span style={{ color: 'var(--aa-text-2)' }}>{j.type}</span> },
    { id: 'location', label: 'Location', default: false, render: (j) => `${j.country || '-'}${j.remote ? ' · Remote' : ''}`, csv: (j) => j.country ?? '' },
    { id: 'experience', label: 'Experience', default: false, render: (j) => j.experience, csv: (j) => j.experience },
    { id: 'salary', label: 'Salary', default: false, render: (j) => (j.salaryMin || j.salaryMax ? `${j.salaryCurrency ?? ''}${j.salaryMin ?? ''}–${j.salaryMax ?? ''}` : '-'), csv: (j) => `${j.salaryMin ?? ''}-${j.salaryMax ?? ''}` },
    { id: 'apply', label: 'Applies on', default: false, render: (j) => (j.applyUrl ? 'Company site' : 'huddlex'), csv: (j) => j.applyUrl || 'huddlex' },
    { id: 'partner', label: 'Talent Partner', render: (j) => j.postedByName || '-', csv: (j) => j.postedByName ?? '' },
    { id: 'applicants', label: 'Applicants', csv: (j) => j.applicantCount ?? 0, render: (j) => <b className="aa-tnum">{j.applicantCount ?? 0}</b> },
    { id: 'status', label: 'Status', csv: (j) => (j.active === false ? 'Closed' : 'Live'), render: (j) => <span className={`aa-pill aa-pill--${j.active === false ? 'muted' : 'good'}`}><span className="aa-pdot" />{j.active === false ? 'Closed' : 'Live'}</span> },
    { id: 'posted', label: 'Posted', default: false, render: (j) => fmtDate(j.createdAt), csv: (j) => j.createdAt ?? '' },
    { id: 'actions', label: '', locked: true, render: (j) => <div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete job" onClick={() => del([j.id])}><Ic d={ICON.trash} size={15} /></button></div> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn, busy]);
  const cols = useColumns('admin.jobs', defs);
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search jobs by title or company…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All jobs'], ['live', 'Live'], ['closed', 'Closed']]} />
        <FilterSelect value={filters.category} onChange={(v) => setFilter('category', v)} label="Filter by category"
          options={[['', 'All domains'], ...JOB_CATEGORIES.map((c) => [c.value, c.label] as [string, string])]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-jobs.csv', cols.csvRows(sel.size ? jobs.filter((j) => sel.has(j.id)) : jobs))} disabled={!jobs.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && jobs.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No jobs match.</td></tr>}
              {(jobs as Job[]).map((j) => <tr key={j.id} className={sel.has(j.id) ? 'is-sel' : ''}><ColCells cols={cols} row={j} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? jobs.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= APPLICATIONS ================= */
function ApplicationsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, filters, setFilter, page, setPage } = useListControls({ status: '' });
  const { data, loading, reload } = usePage(() => api.adminListApplications({ page, limit: 25, search: debounced, status: filters.status }), [page, debounced, filters.status]);
  const apps = data?.applications ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(apps);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [flash, setFlash] = useState('');
  const setStatusOf = async (a: AdminApplication, s: ApplicationStatus) => {
    if (busyId || s === a.status) return;
    const choice = await confirmStatusChange(api, { ...a, job: a.job ?? ({ title: a.jobTitle, company: a.company } as Job) }, s);
    if (!choice) { reload(); return; }
    setBusyId(a.id);
    try {
      await api.adminSetApplicationStatus(a.id, s, choice);
      setFlash(`${a.userName}: ${statusLabel(s)}${choice.notify ? ', email sent' : ', no email'}.`);
      reload();
    } catch (e) { setFlash(e instanceof Error ? e.message : 'Couldn’t change the status.'); }
    finally { setBusyId(null); }
  };
  const defs = useMemo<ColumnDef<AdminApplication>[]>(() => [
    selectCol<AdminApplication>(sel, toggle, allOn, toggleAll, 'Select application'),
    { id: 'candidate', label: 'Candidate', locked: true, csv: (a) => a.userName, render: (a) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(a.userName) }}>{initials(a.userName)}</span><div><span className="aa-u__name">{a.userName}</span>{a.guest && <div className="aa-u__mail">{a.guest.email}</div>}</div></div> },
    { id: 'role', label: 'Role', csv: (a) => a.jobTitle, render: (a) => a.jobTitle },
    { id: 'company', label: 'Company', csv: (a) => a.company, render: (a) => <span style={{ color: 'var(--aa-text-2)' }}>{a.company}</span> },
    { id: 'domain', label: 'Domain', default: false, csv: (a) => jobCategoryLabel(a.jobCategory as JobCategory), render: (a) => jobCategoryLabel(a.jobCategory as JobCategory) },
    { id: 'addedBy', label: 'Added by', default: false, csv: (a) => a.addedBy?.name ?? 'Self', render: (a) => a.addedBy?.name ?? 'Self' },
    { id: 'cv', label: 'CV', default: false, csv: (a) => a.cvName ?? '', render: (a) => (a.cvUrl ? <a href={a.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good"><Ic d={ICON.download} size={12} /> {a.cvName || 'CV'}</a> : '-') },
    { id: 'note', label: 'Note', default: false, csv: (a) => a.note, render: (a) => <div className="aa-trunc" style={{ maxWidth: 220 }} title={a.note}>{a.note || '-'}</div> },
    { id: 'status', label: 'Status', csv: (a) => statusLabel(a.status), render: (a) => <span className={`aa-pill aa-pill--${statusPill(a.status)}`}>{statusLabel(a.status)}</span> },
    { id: 'applied', label: 'Applied', csv: (a) => a.createdAt ?? '', render: (a) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(a.createdAt)}</span> },
    {
      id: 'change', label: 'Change status', locked: true,
      render: (a) => (
        <select className="aa-status-select" aria-label={`Status for ${a.userName}`} value={a.status} disabled={busyId === a.id}
          onChange={(e) => void setStatusOf(a, e.target.value as ApplicationStatus)} data-testid="admin-app-status">
          {STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ),
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [sel, allOn, busyId]);
  const cols = useColumns('admin.applications', defs);
  const exportSel = () => downloadCsv('huddle-applications.csv', cols.csvRows(apps.filter((a) => sel.has(a.id))));
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search applications by candidate…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All statuses'], ...STATUS_OPTIONS]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={() => downloadCsv('huddle-applications.csv', cols.csvRows(apps))} disabled={!apps.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      {flash && <p className="aa-msg aa-msg--ok" role="status">{flash}</p>}
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm" onClick={exportSel}><Ic d={ICON.download} size={14} /> Export CSV</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && !data && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && apps.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No applications match.</td></tr>}
              {(apps as AdminApplication[]).map((a) => <tr key={a.id} className={sel.has(a.id) ? 'is-sel' : ''}><ColCells cols={cols} row={a} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? apps.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= LEADS (Request Talent enquiries) ================= */
const LEAD_STATUS: [LeadStatus, string, string][] = [
  ['new', 'New', 'warn'], ['contacted', 'Contacted', 'recruiter'], ['qualified', 'Qualified', 'admin'], ['won', 'Won', 'good'], ['lost', 'Lost', 'muted'],
];
const leadPill = (s: LeadStatus) => LEAD_STATUS.find((x) => x[0] === s)?.[2] ?? 'muted';

function LeadsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, filters, setFilter, page, setPage } = useListControls({ status: '' });
  const { data, loading, reload } = usePage(() => api.adminEnquiries({ page, limit: 25, search: debounced, status: filters.status }), [page, debounced, filters.status]);
  const leads = data?.leads ?? [];
  const services = data?.services ?? {};
  const [open, setOpen] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const save = async (l: Lead, patch: { status?: LeadStatus; note?: string }) => {
    setBusy(l.id);
    try { await api.updateEnquiry(l.id, patch); reload(); } finally { setBusy(null); }
  };
  const defs = useMemo<ColumnDef<Lead>[]>(() => [
    { id: 'company', label: 'Company', locked: true, csv: (l) => l.company, render: (l) => <><strong>{l.company}</strong>{l.roles && <div style={{ color: 'var(--aa-muted)', fontSize: 12 }}>{l.roles}</div>}</> },
    { id: 'contact', label: 'Contact', csv: (l) => l.name, render: (l) => <>{l.name}<div style={{ fontSize: 12 }}><a href={`mailto:${l.email}`}>{l.email}</a>{l.phone && <> · <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a></>}</div></> },
    { id: 'email', label: 'Email', default: false, render: (l) => l.email, csv: (l) => l.email },
    { id: 'phone', label: 'Phone', default: false, render: (l) => l.phone || '-', csv: (l) => l.phone },
    { id: 'service', label: 'Service', csv: (l) => services[l.service] ?? l.service, render: (l) => <span style={{ color: 'var(--aa-text-2)' }}>{services[l.service] ?? l.service}</span> },
    { id: 'message', label: 'Message', default: false, csv: (l) => l.message, render: (l) => <div className="aa-trunc" style={{ maxWidth: 240 }} title={l.message}>{l.message}</div> },
    { id: 'note', label: 'Internal note', default: false, csv: (l) => l.note, render: (l) => <div className="aa-trunc" style={{ maxWidth: 200 }}>{l.note || '-'}</div> },
    {
      id: 'status', label: 'Status', csv: (l) => l.status,
      render: (l) => (
        <select className={`aa-pill aa-pill--${leadPill(l.status)}`} value={l.status} disabled={busy === l.id} aria-label={`Status for ${l.company}`}
          onChange={(e) => void save(l, { status: e.target.value as LeadStatus })} data-testid="lead-status">
          {LEAD_STATUS.map(([v, lab]) => <option key={v} value={v}>{lab}</option>)}
        </select>
      ),
    },
    { id: 'received', label: 'Received', csv: (l) => l.at, render: (l) => <span style={{ color: 'var(--aa-muted)' }}>{fmtDate(l.at)}</span> },
    { id: 'details', label: '', locked: true, render: (l) => <button className="aa-btn aa-btn--sm" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>{open === l.id ? 'Hide' : 'Details'}</button> },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [services, busy, open]);
  const cols = useColumns('admin.leads', defs);
  const exportAll = () => downloadCsv('huddle-talent-requests.csv', cols.csvRows(leads));
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, company, email or message…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', `All (${Object.values(data?.counts ?? {}).reduce((a, b) => a + b, 0)})`], ...LEAD_STATUS.map(([v, l]) => [v, `${l} (${data?.counts?.[v] ?? 0})`] as [string, string])]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={exportAll} disabled={!leads.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="admin-leads">
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && !data && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && leads.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No talent requests yet. They arrive from the Request Talent form on the home page.</td></tr>}
              {leads.map((l) => (
                <Fragment key={l.id}>
                  <tr><ColCells cols={cols} row={l} /></tr>
                  {open === l.id && (
                    <tr>
                      <td colSpan={cols.visible.length} style={{ background: 'var(--aa-bg-2, transparent)' }}>
                        <p style={{ whiteSpace: 'pre-wrap', margin: '4px 0 10px' }}>{l.message}</p>
                        <label style={{ display: 'grid', gap: 6, fontSize: 12 }}>
                          Internal note
                          <textarea rows={2} value={notes[l.id] ?? l.note} onChange={(e) => setNotes((n) => ({ ...n, [l.id]: e.target.value }))} style={{ width: '100%' }} />
                        </label>
                        <div className="aa-form__actions" style={{ marginTop: 8 }}>
                          <button className="aa-btn aa-btn--primary aa-btn--sm" disabled={busy === l.id || (notes[l.id] ?? l.note) === l.note} onClick={() => void save(l, { note: notes[l.id] ?? '' })}>Save note</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? leads.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= MENTOR SESSIONS ================= */
const MS_STATUS: [MentorSessionStatus, string, string][] = [
  ['pending', 'Awaiting mentor', 'warn'], ['confirmed', 'Confirmed', 'recruiter'], ['completed', 'Done', 'good'],
  ['declined', 'Declined', 'crit'], ['cancelled', 'Cancelled', 'crit'], ['expired', 'Expired', 'muted'],
];
const msLabel = (s: MentorSessionStatus) => MS_STATUS.find((x) => x[0] === s)?.[1] ?? s;
const msPill = (s: MentorSessionStatus) => MS_STATUS.find((x) => x[0] === s)?.[2] ?? 'muted';
const starsText = (r: { stars: number; comment: string } | null) => (r ? `${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}` : '–');
function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '–' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function MentorSessionsPage() {
  const { api } = useAuth();
  const { search, setSearch, debounced, filters, setFilter, page, setPage } = useListControls({ status: '' });
  const { data, loading, reload } = usePage(() => api.adminListMentorSessions({ page, limit: 25, search: debounced, status: filters.status }), [page, debounced, filters.status]);
  const rows = data?.sessions ?? [];
  const sum = data?.summary;
  const [viewing, setViewing] = useState('');
  const [busy, setBusy] = useState('');
  const removeReport = useCallback(async (s: MentorSession) => {
    const ok = await confirmDialog({ title: 'Delete this session report?', message: `The AI report and the call transcript of ${s.mentorName} & ${s.menteeName} will be deleted for everyone. It can’t be undone. Emails already sent stay in their inboxes.`, confirmLabel: 'Delete report', danger: true });
    if (!ok) return;
    setBusy(s.id);
    try { await api.adminDeleteSessionReport(s.id); reload(); } finally { setBusy(''); }
  }, [api, reload]);
  const rewrite = useCallback(async (s: MentorSession) => {
    setBusy(s.id);
    try { await api.rewriteSessionReport(s.id); reload(); } catch { /* shown as failed in the row */ } finally { setBusy(''); }
  }, [api, reload]);
  const defs = useMemo<ColumnDef<MentorSession>[]>(() => [
    { id: 'when', label: 'When', locked: true, csv: (s) => s.startAt, render: (s) => <div style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(s.startAt)}<div style={{ color: 'var(--aa-muted)', fontSize: 11 }}>{s.durationMin} min{s.reminderSent ? ' · reminded' : ''}</div></div> },
    { id: 'mentor', label: 'Mentor', csv: (s) => s.mentorName, render: (s) => <div className="aa-u"><span className="aa-u__av" style={{ background: avColor(s.mentorName) }}>{initials(s.mentorName)}</span><span className="aa-u__name">{s.mentorName}</span></div> },
    { id: 'mentee', label: 'Mentee', csv: (s) => s.menteeName, render: (s) => <><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(s.menteeName) }}>{initials(s.menteeName)}</span><span className="aa-u__name">{s.menteeName}</span></div>{s.goal && <div style={{ color: 'var(--aa-muted)', fontSize: 11, maxWidth: 220 }} title={s.goal}>“{s.goal.length > 60 ? `${s.goal.slice(0, 60)}…` : s.goal}”</div>}</> },
    { id: 'track', label: 'Track', csv: (s) => s.categoryLabel, render: (s) => s.categoryLabel },
    { id: 'status', label: 'Status', csv: (s) => s.status, render: (s) => <><span className={`aa-pill aa-pill--${msPill(s.status)}`}>{msLabel(s.status)}</span>{s.cancelledBy && <div style={{ color: 'var(--aa-muted)', fontSize: 11 }}>by {s.cancelledBy}</div>}</> },
    { id: 'ats', label: 'ATS', csv: (s) => s.ats ?? '', render: (s) => s.ats ?? '–' },
    { id: 'mentorRated', label: 'Mentor rated', csv: (s) => s.ratings.mentor?.stars ?? '', render: (s) => <span title={s.ratings.mentor?.comment || undefined} style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>{starsText(s.ratings.mentor)}</span> },
    { id: 'menteeRated', label: 'Mentee rated', csv: (s) => s.ratings.mentee?.stars ?? '', render: (s) => <span title={s.ratings.mentee?.comment || undefined} style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>{starsText(s.ratings.mentee)}</span> },
    { id: 'mentorComment', label: 'Mentor comment', default: false, csv: (s) => s.ratings.mentor?.comment ?? '', render: (s) => s.ratings.mentor?.comment || '-' },
    { id: 'menteeComment', label: 'Mentee comment', default: false, csv: (s) => s.ratings.mentee?.comment ?? '', render: (s) => s.ratings.mentee?.comment || '-' },
    { id: 'meet', label: 'Meet', csv: (s) => s.joinUrl, render: (s) => <a href={s.joinUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--aa-accent)' }}>Link</a> },
    { id: 'report', label: 'Report', csv: (s) => s.report?.status ?? '', render: (s) => {
      const st = s.report?.status;
      if (s.status !== 'completed') return <span style={{ color: 'var(--aa-muted)' }}>–</span>;
      return (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }} data-testid="admin-session-report">
          {st === 'ready' && <button className="aa-btn aa-btn--sm" onClick={() => setViewing(s.id)}>View</button>}
          {st === 'pending' && <span style={{ color: 'var(--aa-muted)', fontSize: 12 }}>Writing…</span>}
          {st === 'skipped' && <span style={{ color: 'var(--aa-muted)', fontSize: 12 }} title={s.report?.reason}>No transcript</span>}
          {(st === 'failed' || (!st && (s.transcriptLines ?? 0) > 0)) && <button className="aa-btn aa-btn--sm" disabled={busy === s.id} onClick={() => void rewrite(s)}>Write report</button>}
          {(st === 'ready' || st === 'failed' || (s.transcriptLines ?? 0) > 0) && <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy === s.id} onClick={() => void removeReport(s)} aria-label={`Delete the report of ${s.mentorName} & ${s.menteeName}`}>Delete</button>}
          {!st && !(s.transcriptLines ?? 0) && <span style={{ color: 'var(--aa-muted)', fontSize: 12 }}>None</span>}
        </div>
      );
    } },
  ], [busy, removeReport, rewrite]);
  const cols = useColumns('admin.mentorSessions', defs);
  const exportAll = () => downloadCsv('huddle-mentor-sessions.csv', cols.csvRows(rows));
  const stat = (label: string, val: string | number, c: string) => (
    <div className="aa-card aa-kpi" key={label}><div className="aa-kpi__label">{label}</div><div className="aa-kpi__val" style={{ color: `var(${c})` }}>{val}</div></div>
  );
  return (
    <>
      <div className="aa-ms-stats" data-testid="admin-mentor-summary">
        {stat('Total sessions', sum?.total ?? '…', '--aa-s1')}
        {stat('Awaiting mentor', sum?.byStatus.pending ?? 0, '--aa-s4')}
        {stat('Confirmed', sum?.byStatus.confirmed ?? 0, '--aa-s3')}
        {stat('Done', sum?.byStatus.completed ?? 0, '--aa-s6')}
        {stat('Avg mentor rating', sum?.avgMentorRating != null ? `${sum.avgMentorRating} ★` : '–', '--aa-s7')}
        {stat('Avg mentee rating', sum?.avgMenteeRating != null ? `${sum.avgMenteeRating} ★` : '–', '--aa-s2')}
      </div>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by mentor, mentee or track…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All statuses'], ...MS_STATUS.map(([v, l]) => [v, l] as [string, string])]} />
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
        <button className="aa-btn aa-btn--sm" onClick={exportAll} disabled={!rows.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="admin-mentor-sessions">
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {!loading && rows.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No mentor sessions yet.</td></tr>}
              {rows.map((s) => <tr key={s.id}><ColCells cols={cols} row={s} /></tr>)}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? rows.length} onPage={setPage} />
      </div>
      {viewing && <SessionReportModal sessionId={viewing} onClose={() => setViewing('')} />}
    </>
  );
}

/* ================= LOGS ================= */
const LOG_CATS: { id: AuditCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'auth', label: 'Auth' }, { id: 'content', label: 'Content' }, { id: 'jobs', label: 'Jobs' }, { id: 'admin', label: 'Admin' }, { id: 'system', label: 'System' },
];
const CAT_COLOR: Record<string, string> = { auth: '--aa-s1', content: '--aa-s3', jobs: '--aa-s4', admin: '--aa-s7', system: '--aa-s6' };
function LogsPage() {
  const { api } = useAuth();
  const [cat, setCat] = useState<AuditCategory | 'all'>('all');
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [cat]);
  const { data, loading } = usePage(() => api.adminAudit({ page, limit: 30, category: cat === 'all' ? undefined : cat }), [cat, page]);
  const events = data?.events ?? [];
  const exportLog = () => downloadCsv('huddle-audit.csv', [['Time', 'Actor', 'Action', 'Target', 'Category'], ...events.map((e) => [fmtTs(e.ts), e.actorName, e.action, e.target, e.category])]);
  return (
    <>
      <div className="aa-toolbar">
        <div className="aa-seg">{LOG_CATS.map((c) => <button key={c.id} className={cat === c.id ? 'is-on' : ''} onClick={() => setCat(c.id)}>{c.label}</button>)}</div>
        <span className="aa-spacer" />
        <button className="aa-btn aa-btn--sm" onClick={exportLog} disabled={events.length === 0}><Ic d={ICON.download} size={14} /> Export log</button>
      </div>
      <div className="aa-card">
        <div className="aa-logstream">
          {loading && <div className="aa-empty">Loading…</div>}
          {!loading && events.length === 0 && <div className="aa-empty">No events recorded in this category yet.</div>}
          {(events as AuditEvent[]).map((e) => {
            const c = CAT_COLOR[e.category] || '--aa-s1';
            return (
              <div className="aa-logrow" key={e.id}>
                <span className="aa-log-time">{fmtTs(e.ts)}</span>
                <span className="aa-log-ic" style={{ background: `color-mix(in srgb, var(${c}) 14%, transparent)`, color: `var(${c})` }}><Ic d={ICON.logs} size={16} /></span>
                <span className="aa-log-text"><b>{e.actorName}</b> {e.action}{e.target ? <span className="aa-meta"> · {e.target}</span> : ''}{e.meta ? <span className="aa-meta"> · {e.meta}</span> : ''}</span>
                <span className="aa-log-tag" style={{ background: `color-mix(in srgb, var(${c}) 14%, transparent)`, color: `var(${c})` }}>{e.category}</span>
              </div>
            );
          })}
        </div>
        <Pager page={page} limit={data?.limit ?? 30} total={data?.total ?? events.length} onPage={setPage} />
      </div>
    </>
  );
}

/* ================= CREATE JOB (form + JSON import) ================= */
const CATS: [string, string][] = JOB_CATEGORIES.map((c) => [c.value, c.label]);
const JTYPES: [string, string][] = [['full-time', 'Full-time'], ['part-time', 'Part-time'], ['contract', 'Contract'], ['internship', 'Internship']];
const EXPS: [string, string][] = [['entry', 'Entry'], ['mid', 'Mid'], ['senior', 'Senior'], ['lead', 'Lead']];

const EMPTY_JOB = {
  title: '', company: '', category: 'tech', type: 'full-time', experience: 'mid',
  country: '', remote: false, salaryMin: '', salaryMax: '', salaryCurrency: '₹',
  description: '', requirements: '', skills: '', applyUrl: '', source: '', active: true,
};

function buildJobInput(f: typeof EMPTY_JOB): JobInput {
  return {
    title: f.title.trim(),
    company: f.company.trim(),
    category: f.category as JobCategory,
    type: f.type as JobType,
    experience: f.experience as JobExperience,
    country: f.country.trim() || undefined,
    remote: f.remote,
    salaryMin: f.salaryMin ? Number(f.salaryMin) : null,
    salaryMax: f.salaryMax ? Number(f.salaryMax) : null,
    salaryCurrency: f.salaryCurrency.trim() || undefined,
    description: f.description.trim() || undefined,
    requirements: f.requirements.split('\n').map((s) => s.trim()).filter(Boolean),
    skills: f.skills.split(',').map((s) => s.trim()).filter(Boolean),
    applyUrl: f.applyUrl.trim() || undefined,
    source: f.source.trim() || undefined,
    active: f.active,
  };
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}><span>{label}</span>{children}</label>;
}

function CreateJobPage({ goJobs }: { goJobs: () => void }) {
  const { api } = useAuth();
  const [mode, setMode] = useState<'form' | 'import'>('form');
  return (
    <>
      <div className="aa-toolbar">
        <div className="aa-seg">
          <button className={mode === 'form' ? 'is-on' : ''} onClick={() => setMode('form')}>Single job</button>
          <button className={mode === 'import' ? 'is-on' : ''} onClick={() => setMode('import')}>Import JSON</button>
        </div>
      </div>
      {mode === 'form' ? <JobForm onCreated={goJobs} api={api} /> : <JobImport api={api} />}
    </>
  );
}

function JobForm({ onCreated, api }: { onCreated: () => void; api: ApiClient }) {
  const [f, setF] = useState({ ...EMPTY_JOB });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof EMPTY_JOB, v: string | boolean) => setF((cur) => ({ ...cur, [k]: v }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.title.trim() || !f.company.trim()) { setMsg({ ok: false, text: 'Title and company are required.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const { job } = await api.adminCreateJob(buildJobInput(f));
      setMsg({ ok: true, text: `Created “${job.title}” at ${job.company}.` });
      setF({ ...EMPTY_JOB });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not create the job.' });
    } finally { setBusy(false); }
  };
  return (
    <form className="aa-card aa-form" onSubmit={submit}>
      <div className="aa-form__grid">
        <Field label="Job title *"><input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Senior Angular Developer" required /></Field>
        <Field label="Company *"><input value={f.company} onChange={(e) => set('company', e.target.value)} placeholder="Infosys" required /></Field>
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
      <label className="aa-checkline"><input type="checkbox" className="aa-check" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> Publish immediately (live)</label>
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`}>{msg.text}</p>}
      <div className="aa-form__actions">
        {msg?.ok && <button type="button" className="aa-btn" onClick={onCreated}>View all jobs →</button>}
        <button type="submit" className="aa-btn aa-btn--primary" disabled={busy}>{busy ? 'Creating…' : 'Create job'}</button>
      </div>
    </form>
  );
}

function JobImport({ api }: { api: ApiClient }) {
  const [raw, setRaw] = useState('');
  const [parsed, setParsed] = useState<{ valid: JobInput[]; invalid: { i: number; why: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; skipped: number } | null>(null);
  const [err, setErr] = useState('');

  const verify = () => {
    setErr(''); setResult(null); setParsed(null);
    let data: unknown;
    try { data = JSON.parse(raw); } catch { setErr('That isn’t valid JSON. Paste an array of job objects.'); return; }
    const arr = Array.isArray(data) ? data : [data];
    const valid: JobInput[] = [];
    const invalid: { i: number; why: string }[] = [];
    arr.forEach((item, i) => {
      if (!item || typeof item !== 'object') { invalid.push({ i, why: 'not an object' }); return; }
      const o = item as Record<string, unknown>;
      if (!o.title || typeof o.title !== 'string') { invalid.push({ i, why: 'missing "title"' }); return; }
      if (!o.company || typeof o.company !== 'string') { invalid.push({ i, why: 'missing "company"' }); return; }
      valid.push(o as unknown as JobInput);
    });
    setParsed({ valid, invalid });
  };
  const doImport = async () => {
    if (!parsed?.valid.length || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await api.adminImportJobs(parsed.valid, { dedupe: true });
      setResult(r); setParsed(null); setRaw('');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Import failed.'); } finally { setBusy(false); }
  };
  return (
    <div className="aa-card aa-form">
      <p className="aa-form__hint">Paste a JSON array of jobs (each needs at least <code>title</code> and <code>company</code>). Verify first, then import, duplicates are skipped.</p>
      <textarea className="aa-json" rows={12} value={raw} onChange={(e) => { setRaw(e.target.value); setParsed(null); setResult(null); }} spellCheck={false}
        placeholder={'[\n  {\n    "title": "Senior Angular Developer",\n    "company": "Infosys",\n    "category": "tech",\n    "country": "Bengaluru, IN",\n    "skills": ["Angular", "TypeScript"],\n    "applyUrl": "https://..."\n  }\n]'} />
      {err && <p className="aa-msg">{err}</p>}
      {parsed && (
        <div className="aa-import-preview">
          <p><b className="aa-up">{parsed.valid.length}</b> valid{parsed.invalid.length > 0 ? <> · <b className="aa-down">{parsed.invalid.length} invalid</b></> : ' · all good'}</p>
          {parsed.invalid.length > 0 && <ul className="aa-import-errs">{parsed.invalid.slice(0, 8).map((x) => <li key={x.i}>Item #{x.i + 1}: {x.why}</li>)}</ul>}
          <ul className="aa-import-list">{parsed.valid.slice(0, 6).map((j, i) => <li key={i}><b>{j.title}</b> · {j.company}</li>)}{parsed.valid.length > 6 && <li>…and {parsed.valid.length - 6} more</li>}</ul>
        </div>
      )}
      {result && <p className="aa-msg aa-msg--ok">Imported {result.created} job{result.created !== 1 ? 's' : ''}{result.skipped ? `, skipped ${result.skipped} duplicate${result.skipped !== 1 ? 's' : ''}` : ''}.</p>}
      <div className="aa-form__actions">
        <button className="aa-btn" onClick={verify} disabled={!raw.trim()}>Verify JSON</button>
        <button className="aa-btn aa-btn--primary" onClick={doImport} disabled={!parsed?.valid.length || busy}>{busy ? 'Importing…' : `Import ${parsed?.valid.length ?? ''} jobs`}</button>
      </div>
    </div>
  );
}

/* ================= AI CV PROMPT ================= */
/** Edit the AI CV builder's master prompt. Fixed honesty + output rules are always appended. */
function AiPromptPage() {
  const { api } = useAuth();
  const [data, setData] = useState<CvPromptSettings | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showFixed, setShowFixed] = useState(false);
  const adopt = (d: CvPromptSettings) => { setData(d); setText(d.prompt); };
  useEffect(() => { api.adminCvPrompt().then(adopt).catch((e) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not load the prompt.' })); }, [api]);

  const dirty = !!data && text.trim() !== data.prompt.trim();
  const tooLong = !!data && text.length > data.maxChars;
  const save = async () => {
    setBusy(true); setMsg(null);
    try { adopt(await api.adminSaveCvPrompt(text)); setMsg({ ok: true, text: 'Saved. The next AI CV chat message uses this prompt.' }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Save failed.' }); }
    finally { setBusy(false); }
  };
  const reset = async () => {
    if (!(await confirmDialog({ title: 'Reset to the default prompt?', message: 'Your custom prompt will be removed.', confirmLabel: 'Reset', danger: true }))) return;
    setBusy(true); setMsg(null);
    try { adopt(await api.adminResetCvPrompt()); setMsg({ ok: true, text: 'Reset to the default prompt.' }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Reset failed.' }); }
    finally { setBusy(false); }
  };

  if (!data) return <div className="aa-card">{msg ? <p className="aa-msg">{msg.text}</p> : <div className="aa-empty">Loading…</div>}</div>;
  return (
    <div className="aa-card aa-form" data-testid="ai-prompt-page">
      <div className="aa-card__head">
        <h3>AI CV Builder: master prompt</h3>
        <span className="aa-sub">
          {data.isDefault ? 'Using the built-in default' : `Custom · edited ${data.updatedAt ? fmtDate(data.updatedAt) : ''}${data.updatedBy ? ` by ${data.updatedBy}` : ''}`}
        </span>
      </div>
      <p className="aa-form__hint">
        This is how the AI CV Co-Pilot behaves: its persona, how it interviews members, the suggestion chips and how it writes bullets.
        Changes apply to the next message in every member’s chat. huddlex’s safety and output rules are always added after it, so the CV preview, downloads and public links keep working.
      </p>
      <textarea className="aa-json aa-prompt" rows={22} value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} spellCheck data-testid="ai-prompt-text" />
      <div className="aa-prompt__meta">
        <span className={tooLong ? 'aa-down' : ''}>{text.length.toLocaleString('en')} / {data.maxChars.toLocaleString('en')} characters</span>
        {dirty && <span>Unsaved changes</span>}
      </div>
      <button type="button" className="aa-btn aa-btn--sm aa-prompt__toggle" onClick={() => setShowFixed((v) => !v)} aria-expanded={showFixed}>
        {showFixed ? 'Hide' : 'Show'} the fixed rules added after your prompt
      </button>
      {showFixed && <pre className="aa-prompt__fixed" data-testid="ai-prompt-fixed">{data.fixedRules}</pre>}
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status">{msg.text}</p>}
      <div className="aa-form__actions">
        <button className="aa-btn" onClick={() => { setText(data.defaultPrompt); setMsg(null); }} disabled={busy || text === data.defaultPrompt} title="Load the default text into the editor (not saved until you press Save)">Load default</button>
        {!data.isDefault && <button className="aa-btn aa-btn--danger" onClick={() => void reset()} disabled={busy}>Reset to default</button>}
        <button className="aa-btn" onClick={() => { setText(data.prompt); setMsg(null); }} disabled={busy || !dirty}>Discard changes</button>
        <button className="aa-btn aa-btn--primary" onClick={() => void save()} disabled={busy || !dirty || tooLong || text.trim().length < 50} data-testid="ai-prompt-save">{busy ? 'Saving…' : 'Save prompt'}</button>
      </div>
    </div>
  );
}

/* ================= SHELL ================= */
type Section = 'dashboard' | 'users' | 'create-from-cv' | 'connections' | 'posts' | 'comments' | 'jobs' | 'create-job' | 'applications' | 'leads' | 'bulk-mail' | 'status-mail' | 'mentors' | 'mentor-sessions' | 'ai-prompt' | 'site-settings' | 'logs';
const SECTIONS: { id: Section; label: string; icon: string; group: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: ICON.dash, group: 'Overview' },
  { id: 'users', label: 'Users', icon: ICON.users, group: 'People & social' },
  { id: 'create-from-cv', label: 'Create from CV', icon: ICON.cv, group: 'People & social' },
  { id: 'connections', label: 'Connections', icon: ICON.conn, group: 'People & social' },
  { id: 'posts', label: 'Posts', icon: ICON.posts, group: 'People & social' },
  { id: 'comments', label: 'Comments', icon: ICON.comments, group: 'People & social' },
  { id: 'jobs', label: 'Jobs', icon: ICON.jobs, group: 'Jobs & hiring' },
  { id: 'create-job', label: 'Post a Job', icon: ICON.plus, group: 'Jobs & hiring' },
  { id: 'applications', label: 'Applications', icon: ICON.apps, group: 'Jobs & hiring' },
  { id: 'leads', label: 'Talent Requests', icon: ICON.lead, group: 'Jobs & hiring' },
  { id: 'mentors', label: 'Mentors & prices', icon: ICON.mentor, group: 'Mentoring' },
  { id: 'mentor-sessions', label: 'Mentor Sessions', icon: ICON.mentor, group: 'Mentoring' },
  { id: 'bulk-mail', label: 'Bulk Email', icon: ICON.mail, group: 'Communication' },
  { id: 'status-mail', label: 'Status emails', icon: ICON.mail, group: 'Communication' },
  { id: 'site-settings', label: 'Site settings', icon: ICON.cog, group: 'System' },
  { id: 'ai-prompt', label: 'AI CV Prompt', icon: ICON.spark, group: 'System' },
  { id: 'logs', label: 'Activity Logs', icon: ICON.logs, group: 'System' },
];
const TITLES: Record<Section, [string, string]> = {
  dashboard: ['Dashboard', 'Platform activity at a glance'],
  users: ['Users', 'Every registered account'],
  'create-from-cv': ['Create from CV', 'Upload a CV to create a member’s account and profile; they sign in with an email code'],
  connections: ['Connections', 'Requests and accepted connections'],
  posts: ['Posts', 'Home-feed posts across the network'],
  comments: ['Comments', 'Comments on posts'],
  jobs: ['Jobs', 'Every job on the board'],
  'create-job': ['Post a Job', 'Create a job or import several from JSON'],
  applications: ['Applications', 'Candidate applications across roles'],
  leads: ['Talent Requests', 'Request Talent enquiries from companies: your lead list'],
  'bulk-mail': ['Bulk Email', 'Email users or an uploaded list, with opens, clicks and unsubscribes tracked'],
  'status-mail': ['Status emails', 'What candidates get when their application moves (sent from the no-reply address)'],
  mentors: ['Mentors & prices', 'Set what each mentor charges per session; mentors are emailed when it changes'],
  'mentor-sessions': ['Mentor Sessions', 'Every 1:1 booking, its status and both ratings'],
  'ai-prompt': ['AI CV Prompt', 'Control how the AI CV Builder talks to members'],
  'site-settings': ['Site settings', 'Turn sections of the app on or off for everyone'],
  logs: ['Activity Logs', 'Full audit trail of platform events'],
};

function sectionFromPath(): Section {
  const seg = location.pathname.split('/').filter(Boolean);
  const s = seg[1] as Section;
  return SECTIONS.some((x) => x.id === s) ? s : 'dashboard';
}

export function AdminApp({ exit }: { exit: () => void }) {
  const { user, api } = useAuth();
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

  useEffect(() => {
    const onPop = () => setSection(sectionFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((s: Section) => {
    const path = s === 'dashboard' ? '/admin' : `/admin/${s}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    setSection(s);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  }, []);

  const body = (() => {
    switch (section) {
      case 'users': return <UsersPage />;
      case 'create-from-cv': return <CreateFromCvPage goUsers={() => go('users')} />;
      case 'connections': return <ConnectionsPage />;
      case 'posts': return <PostsPage />;
      case 'comments': return <CommentsPage />;
      case 'jobs': return <JobsPage />;
      case 'create-job': return <CreateJobPage goJobs={() => go('jobs')} />;
      case 'applications': return <ApplicationsPage />;
      case 'leads': return <LeadsPage />;
      case 'bulk-mail': return <BulkMailPage />;
      case 'status-mail': return <StatusTemplatesEditor api={api} scope="admin" />;
      case 'mentors': return <MentorsAdminPage />;
      case 'mentor-sessions': return <MentorSessionsPage />;
      case 'ai-prompt': return <AiPromptPage />;
      case 'site-settings': return <SiteSettingsPage />;
      case 'logs': return <LogsPage />;
      default: return <DashboardPage go={go} />;
    }
  })();

  const grouped = useMemo(() => {
    const out: { group: string; items: typeof SECTIONS }[] = [];
    for (const s of SECTIONS) {
      let g = out.find((x) => x.group === s.group);
      if (!g) { g = { group: s.group, items: [] }; out.push(g); }
      g.items.push(s);
    }
    return out;
  }, []);

  return (
    <div className="admin-app">
      <div className="aa-shell">
        <aside className={`aa-side${menuOpen ? ' is-open' : ''}`} aria-label="Admin sections">
          <div className="aa-brand">
            <span className="aa-brand__mark"><BrandMark className="aa-brand__x" /></span>
            <div><div className="aa-brand__name">huddlex Admin</div><div className="aa-brand__sub">Control Center</div></div>
          </div>
          <NavGroups storeKey="huddle:admin.nav" groups={grouped} current={section} onGo={go} icon={(d) => <Ic d={d} size={18} />} />
          <button className="aa-exit" onClick={exit}><Ic d={ICON.back} size={16} /> Back to huddlex</button>
          <div className="aa-side__foot">
            <span className="aa-avatar">{initials(user?.name || 'A')}</span>
            <div className="aa-side__who"><strong>{user?.name}</strong><span>Super Admin</span></div>
          </div>
        </aside>
        <div className={`aa-scrim${menuOpen ? ' is-show' : ''}`} onClick={() => setMenuOpen(false)} />

        <div className="aa-main">
          <header className="aa-topbar">
            <button className="aa-hamburger" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Ic d={ICON.menu} size={20} /></button>
            <div><div className="aa-topbar__title">{TITLES[section][0]}</div><div className="aa-topbar__sub">{TITLES[section][1]}</div></div>
            <span className="aa-spacer" />
            {section === 'dashboard' && <DashboardExport />}
          </header>
          <div className="aa-content">{body}</div>
        </div>
      </div>
    </div>
  );
}

function DashboardExport() {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const s = await api.adminStats();
      downloadJson(`huddle-platform-report-${new Date().toISOString().slice(0, 10)}.json`, {
        generatedAt: new Date().toISOString(), totalUsers: s.totalUsers, byRole: s.byRole,
        jobs: { total: s.jobsTotal, active: s.jobsActive, byCategory: s.jobsByCategory },
        applications: { total: s.applicationsTotal, byStatus: s.applicationsByStatus }, userGrowth: s.userGrowth,
      });
    } finally { setBusy(false); }
  };
  return <button className="aa-btn aa-btn--primary" onClick={run} disabled={busy}><Ic d={ICON.download} size={15} /> Export report</button>;
}
