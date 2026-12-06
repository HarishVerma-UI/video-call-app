import { BrandMark } from '../Brand';
// Standalone Admin Control Center — a full-screen app (its own shell, separate
// from the member chrome) for super-admins. Dashboard of real platform metrics
// plus Users / Connections / Posts / Comments / Jobs / Applications / Logs,
// every management table with checkbox selection and CRUD / bulk actions.
import { STATUS_OPTIONS, statusLabel, statusPill } from '../../applicationStatus';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  ROLE_LABEL, normalizeRole, jobCategoryLabel, JOB_CATEGORIES,
  type AdminApplication, type AdminComment, type AdminConnection, type AdminPost,
  type AdminStats, type AdminUser, type ApiClient, type MentorSessionStatus, type AuditEvent, type AuditCategory, type CvPromptSettings,
  type Job, type JobCategory, type JobExperience, type JobInput, type JobType, type Lead, type LeadStatus, type UserRole,
} from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import '../../admin.css';
import { AreaChart, BarChart, Donut, Funnel } from './charts';
import { UserDetailDrawer } from './UserDetail';
import { UserEditDrawer } from './UserEditDrawer';
import { CreateFromCvPage } from './CreateFromCv';
import { BulkMailPage } from './BulkMail';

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
function DashboardPage() {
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
  if (!stats) return <div className="aa-skeleton" />;

  const kpis: { label: string; val: number; icon: string; c: string }[] = [
    { label: 'Online now', val: online?.count ?? stats.online?.count ?? 0, icon: ICON.dot, c: '--aa-good' },
    { label: 'Total users', val: stats.totalUsers, icon: ICON.users, c: '--aa-s1' },
    { label: 'Talent Partners & admins', val: (stats.byRole.recruiter || 0) + (stats.byRole.super_admin || 0), icon: ICON.users, c: '--aa-s7' },
    { label: 'Connections', val: counts?.connections ?? 0, icon: ICON.conn, c: '--aa-s3' },
    { label: 'Posts', val: counts?.posts ?? 0, icon: ICON.posts, c: '--aa-s2' },
    { label: 'Comments', val: counts?.comments ?? 0, icon: ICON.comments, c: '--aa-s5' },
    { label: 'Live jobs', val: stats.jobsActive, icon: ICON.jobs, c: '--aa-s4' },
    { label: 'Applications', val: stats.applicationsTotal, icon: ICON.apps, c: '--aa-s6' },
    { label: 'New signups (7d)', val: stats.recentSignups, icon: ICON.users, c: '--aa-accent' },
  ];
  const catPalette = ['--aa-s1', '--aa-s2', '--aa-s3', '--aa-s4', '--aa-s5', '--aa-s6', '--aa-s7', '--aa-accent'];
  const catSegments = JOB_CATEGORIES
    .map((c, i) => ({ name: c.label, value: stats.jobsByCategory[c.value] ?? 0, color: `var(${catPalette[i % catPalette.length]})` }))
    .filter((s) => s.value > 0);

  return (
    <>
      <div className="aa-kpis">
        {kpis.map((k) => (
          <div className="aa-kpi" key={k.label}>
            <div className="aa-kpi__top">
              <span className="aa-kpi__ic" style={{ background: `color-mix(in srgb, var(${k.c}) 14%, transparent)`, color: `var(${k.c})` }}><Ic d={k.icon} size={18} /></span>
            </div>
            <div><div className="aa-kpi__val aa-tnum">{fmt(k.val)}</div><div className="aa-kpi__label">{k.label}</div></div>
          </div>
        ))}
      </div>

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
            { name: 'Hired', value: stats.applicationsByStatus.hired, color: 'var(--aa-good)' },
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
function HeadCheck({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return <th className="aa-cellcheck"><input type="checkbox" className="aa-check" checked={on} onChange={onToggle} aria-label="Select all" /></th>;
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

  const del = async (ids: string[]) => {
    if (!ids.length || busy) return;
    if (!window.confirm(`Delete ${ids.length} user${ids.length > 1 ? 's' : ''}? This also removes their posts, connections and messages.`)) return;
    setBusy(true);
    try { await api.adminBulkDeleteUsers(ids); clear(); reload(); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search candidates by name, email…" />
        <FilterSelect value={role} onChange={(v) => setFilter('role', v)} label="Filter by role"
          options={[['', 'All roles'], ['member', 'Job Seekers'], ['recruiter', 'Talent Partners'], ['super_admin', 'Super Admins']]} />
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr>
              <HeadCheck on={allOn} onToggle={toggleAll} />
              <th>User</th><th>Role</th><th>Headline</th><th>Expected salary</th><th>CV</th><th>Joined</th><th>Last active</th><th></th>
            </tr></thead>
            <tbody>
              {loading && <tr><td colSpan={9} className="aa-empty">Loading…</td></tr>}
              {!loading && users.length === 0 && <tr><td colSpan={9} className="aa-empty">No users match.</td></tr>}
              {(users as AdminUser[]).map((u) => (
                <tr key={u.id} className={sel.has(u.id) ? 'is-sel' : ''} onClick={() => setDetail(u)} style={{ cursor: 'pointer' }}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" className="aa-check" checked={sel.has(u.id)} onChange={() => toggle(u.id)} aria-label={`Select ${u.name}`} /></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(u.name) }}>{initials(u.name)}{onlineIds.has(u.id) && <i className="aa-online__dot" title="Online now" />}</span><div><div className="aa-u__name">{u.name}{onlineIds.has(u.id) && <span className="aa-online__tag">Online</span>}</div><div className="aa-u__mail">{u.email}</div></div></div></td>
                  <td><span className={`aa-pill aa-pill--${roleCls(u.role)}`}>{ROLE_LABEL[normalizeRole(u.role || 'member')]}</span>{u.recruiterApplication?.status === 'pending' && <span className="aa-pill aa-pill--warn" title="Applied as talent partner, awaiting approval" style={{ marginLeft: 6 }}>Talent Partner · pending</span>}</td>
                  <td style={{ color: 'var(--aa-text-2)' }}><div className="aa-trunc" style={{ maxWidth: 200 }}>{u.profile?.headline || '-'}</div></td>
                  <td style={{ color: 'var(--aa-text-2)' }}>{u.profile?.expectedSalary || '-'}</td>
                  <td>{u.profile?.cvUrl ? <a href={u.profile.cvUrl} target="_blank" rel="noreferrer" className="aa-pill aa-pill--good" onClick={(e) => e.stopPropagation()}><Ic d={ICON.download} size={12} /> CV</a> : <span style={{ color: 'var(--aa-muted)' }}>-</span>}</td>
                  <td>{fmtDate(u.createdAt)}</td>
                  <td style={{ color: 'var(--aa-muted)' }}>{u.lastLoginAt ? ago(new Date(u.lastLoginAt).getTime()) : '-'}</td>
                  <td onClick={(e) => e.stopPropagation()}><div className="aa-rowact">
                    <button className="aa-iconbtn" title="View details" onClick={() => setDetail(u)}><Ic d={ICON.eye} size={15} /></button>
                    <button className="aa-iconbtn" title="Edit user" onClick={() => setEdit(u)}><Ic d={ICON.edit} size={15} /></button>
                    <button className="aa-iconbtn aa-iconbtn--danger" title="Delete user" disabled={u.id === user?.id} onClick={() => del([u.id])}><Ic d={ICON.trash} size={15} /></button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? users.length} onPage={setPage} />
      </div>
      {detail && <UserDetailDrawer user={detail} onClose={() => setDetail(null)} />}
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
  const exportSel = () => {
    const rows: (string | number)[][] = [['From', 'To', 'Status', 'Requested', 'Responded']];
    for (const c of conns) if (sel.has(c.pair)) rows.push([c.from.name, c.to.name, c.status, c.createdAt, c.updatedAt]);
    downloadCsv('huddle-connections.csv', rows);
  };
  return (
    <>
      <div className="aa-toolbar">
        <FilterSelect value={status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All connections'], ['accepted', 'Accepted'], ['pending', 'Pending']]} />
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm" onClick={exportSel}><Ic d={ICON.download} size={14} /> Export CSV</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><HeadCheck on={allOn} onToggle={toggleAll} /><th>From</th><th>To</th><th>Status</th><th>Requested</th><th>Responded</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="aa-empty">Loading…</td></tr>}
              {!loading && conns.length === 0 && <tr><td colSpan={6} className="aa-empty">No connections.</td></tr>}
              {(conns as (AdminConnection & { id: string })[]).map((c) => (
                <tr key={c.pair} className={sel.has(c.pair) ? 'is-sel' : ''}>
                  <td><input type="checkbox" className="aa-check" checked={sel.has(c.pair)} onChange={() => toggle(c.pair)} aria-label="Select connection" /></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.from.name) }}>{initials(c.from.name)}</span><span className="aa-u__name">{c.from.name}</span></div></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.to.name) }}>{initials(c.to.name)}</span><span className="aa-u__name">{c.to.name}</span></div></td>
                  <td><span className={`aa-pill aa-pill--${c.status === 'accepted' ? 'good' : 'warn'}`}>{c.status === 'accepted' ? 'Accepted' : 'Pending'}</span></td>
                  <td style={{ color: 'var(--aa-muted)' }}>{fmtDate(c.createdAt)}</td>
                  <td style={{ color: 'var(--aa-muted)' }}>{c.status === 'accepted' ? fmtDate(c.updatedAt) : '-'}</td>
                </tr>
              ))}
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
    if (!ids.length || busy || !window.confirm(`Delete ${ids.length} post${ids.length > 1 ? 's' : ''}?`)) return;
    setBusy(true);
    try { await api.adminBulkDeletePosts(ids); clear(); reload(); } finally { setBusy(false); }
  };
  return (
    <>
      <div className="aa-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search posts by author or text…" /></div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><HeadCheck on={allOn} onToggle={toggleAll} /><th>Author</th><th>Content</th><th>Likes</th><th>Comments</th><th>Posted</th><th></th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="aa-empty">Loading…</td></tr>}
              {!loading && posts.length === 0 && <tr><td colSpan={7} className="aa-empty">No posts match.</td></tr>}
              {(posts as AdminPost[]).map((p) => (
                <tr key={p.id} className={sel.has(p.id) ? 'is-sel' : ''}>
                  <td><input type="checkbox" className="aa-check" checked={sel.has(p.id)} onChange={() => toggle(p.id)} aria-label="Select post" /></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(p.authorName) }}>{initials(p.authorName)}</span><span className="aa-u__name">{p.authorName}</span></div></td>
                  <td><div className="aa-trunc">{p.text || <em style={{ color: 'var(--aa-muted)' }}>photo</em>}</div></td>
                  <td className="aa-tnum">{p.likeCount}</td>
                  <td className="aa-tnum">{p.commentCount}</td>
                  <td style={{ color: 'var(--aa-muted)' }}>{fmtDate(p.createdAt)}</td>
                  <td><div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete post" onClick={() => del([p.id])}><Ic d={ICON.trash} size={15} /></button></div></td>
                </tr>
              ))}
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
    if (!ids.length || busy || !window.confirm(`Delete ${ids.length} comment${ids.length > 1 ? 's' : ''}?`)) return;
    setBusy(true);
    try {
      for (const id of ids) { const c = comments.find((x) => x.id === id); if (c) await api.adminDeleteComment(c.postId, c.id); }
      clear(); reload();
    } finally { setBusy(false); }
  };
  return (
    <>
      <div className="aa-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search comments by author or text…" /></div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><HeadCheck on={allOn} onToggle={toggleAll} /><th>Author</th><th>Comment</th><th>On post</th><th>When</th><th></th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="aa-empty">Loading…</td></tr>}
              {!loading && comments.length === 0 && <tr><td colSpan={6} className="aa-empty">No comments match.</td></tr>}
              {(comments as AdminComment[]).map((c) => (
                <tr key={c.id} className={sel.has(c.id) ? 'is-sel' : ''}>
                  <td><input type="checkbox" className="aa-check" checked={sel.has(c.id)} onChange={() => toggle(c.id)} aria-label="Select comment" /></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(c.name) }}>{initials(c.name)}</span><span className="aa-u__name">{c.name}</span></div></td>
                  <td><div className="aa-trunc" style={{ maxWidth: 240 }}>{c.text}</div></td>
                  <td style={{ color: 'var(--aa-text-2)' }}><div className="aa-trunc" style={{ maxWidth: 200 }}>{c.postAuthor}: {c.postExcerpt}</div></td>
                  <td style={{ color: 'var(--aa-muted)' }}>{c.ts ? ago(c.ts) : '-'}</td>
                  <td><div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete comment" onClick={() => del([c.id])}><Ic d={ICON.trash} size={15} /></button></div></td>
                </tr>
              ))}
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
    if (!ids.length || busy || !window.confirm(`Delete ${ids.length} job${ids.length > 1 ? 's' : ''}?`)) return;
    setBusy(true);
    try { await api.adminBulkDeleteJobs(ids); clear(); reload(); } finally { setBusy(false); }
  };
  const catPill = (c: string) => (c === 'tech' ? 'recruiter' : 'muted');
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search jobs by title or company…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All jobs'], ['live', 'Live'], ['closed', 'Closed']]} />
        <FilterSelect value={filters.category} onChange={(v) => setFilter('category', v)} label="Filter by category"
          options={[['', 'All domains'], ...JOB_CATEGORIES.map((c) => [c.value, c.label] as [string, string])]} />
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm aa-btn--danger" disabled={busy} onClick={() => del([...sel])}><Ic d={ICON.trash} size={14} /> Delete</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><HeadCheck on={allOn} onToggle={toggleAll} /><th>Role</th><th>Category</th><th>Type</th><th>Talent Partner</th><th>Applicants</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={8} className="aa-empty">Loading…</td></tr>}
              {!loading && jobs.length === 0 && <tr><td colSpan={8} className="aa-empty">No jobs match.</td></tr>}
              {(jobs as Job[]).map((j) => (
                <tr key={j.id} className={sel.has(j.id) ? 'is-sel' : ''}>
                  <td><input type="checkbox" className="aa-check" checked={sel.has(j.id)} onChange={() => toggle(j.id)} aria-label="Select job" /></td>
                  <td><div className="aa-u__name">{j.title}</div><div className="aa-u__mail">{j.company}</div></td>
                  <td><span className={`aa-pill aa-pill--${catPill(j.category)}`}>{jobCategoryLabel(j.category)}</span></td>
                  <td style={{ color: 'var(--aa-text-2)' }}>{j.type}</td>
                  <td>{j.postedByName || '-'}</td>
                  <td className="aa-tnum"><b>{j.applicantCount ?? 0}</b></td>
                  <td><span className={`aa-pill aa-pill--${j.active === false ? 'muted' : 'good'}`}><span className="aa-pdot" />{j.active === false ? 'Closed' : 'Live'}</span></td>
                  <td><div className="aa-rowact"><button className="aa-iconbtn aa-iconbtn--danger" title="Delete job" onClick={() => del([j.id])}><Ic d={ICON.trash} size={15} /></button></div></td>
                </tr>
              ))}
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
  const { data, loading } = usePage(() => api.adminListApplications({ page, limit: 25, search: debounced, status: filters.status }), [page, debounced, filters.status]);
  const apps = data?.applications ?? [];
  const { sel, toggle, toggleAll, allOn, clear } = useSelection(apps);
  const exportSel = () => {
    const rows: (string | number)[][] = [['Candidate', 'Role', 'Company', 'Status', 'Applied']];
    for (const a of apps) if (sel.has(a.id)) rows.push([a.userName, a.jobTitle, a.company, a.status, a.createdAt ?? '']);
    downloadCsv('huddle-applications.csv', rows);
  };
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search applications by candidate…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', 'All statuses'], ...STATUS_OPTIONS]} />
      </div>
      <div className="aa-card">
        <BulkBar n={sel.size} onClear={clear}>
          <button className="aa-btn aa-btn--sm" onClick={exportSel}><Ic d={ICON.download} size={14} /> Export CSV</button>
        </BulkBar>
        <div className="aa-table-wrap">
          <table>
            <thead><tr><HeadCheck on={allOn} onToggle={toggleAll} /><th>Candidate</th><th>Role</th><th>Company</th><th>Status</th><th>Applied</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="aa-empty">Loading…</td></tr>}
              {!loading && apps.length === 0 && <tr><td colSpan={6} className="aa-empty">No applications match.</td></tr>}
              {(apps as AdminApplication[]).map((a) => (
                <tr key={a.id} className={sel.has(a.id) ? 'is-sel' : ''}>
                  <td><input type="checkbox" className="aa-check" checked={sel.has(a.id)} onChange={() => toggle(a.id)} aria-label="Select application" /></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(a.userName) }}>{initials(a.userName)}</span><span className="aa-u__name">{a.userName}</span></div></td>
                  <td>{a.jobTitle}</td>
                  <td style={{ color: 'var(--aa-text-2)' }}>{a.company}</td>
                  <td><span className={`aa-pill aa-pill--${statusPill(a.status)}`}>{statusLabel(a.status)}</span></td>
                  <td style={{ color: 'var(--aa-muted)' }}>{fmtDate(a.createdAt)}</td>
                </tr>
              ))}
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
  const exportAll = () => {
    const rows: (string | number)[][] = [['Received', 'Name', 'Company', 'Email', 'Phone', 'Service', 'Roles', 'Message', 'Status', 'Note']];
    for (const l of leads) rows.push([l.at, l.name, l.company, l.email, l.phone, services[l.service] ?? l.service, l.roles, l.message, l.status, l.note]);
    downloadCsv('huddle-talent-requests.csv', rows);
  };
  return (
    <>
      <div className="aa-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, company, email or message…" />
        <FilterSelect value={filters.status} onChange={(v) => setFilter('status', v)} label="Filter by status"
          options={[['', `All (${Object.values(data?.counts ?? {}).reduce((a, b) => a + b, 0)})`], ...LEAD_STATUS.map(([v, l]) => [v, `${l} (${data?.counts?.[v] ?? 0})`] as [string, string])]} />
        <span className="aa-spacer" />
        <button className="aa-btn aa-btn--sm" onClick={exportAll} disabled={!leads.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="admin-leads">
            <thead><tr><th>Company</th><th>Contact</th><th>Service</th><th>Status</th><th>Received</th><th /></tr></thead>
            <tbody>
              {loading && !data && <tr><td colSpan={6} className="aa-empty">Loading…</td></tr>}
              {!loading && leads.length === 0 && <tr><td colSpan={6} className="aa-empty">No talent requests yet. They arrive from the Request Talent form on the home page.</td></tr>}
              {leads.map((l) => (
                <Fragment key={l.id}>
                  <tr>
                    <td><strong>{l.company}</strong>{l.roles && <div style={{ color: 'var(--aa-muted)', fontSize: 12 }}>{l.roles}</div>}</td>
                    <td>{l.name}<div style={{ fontSize: 12 }}><a href={`mailto:${l.email}`}>{l.email}</a>{l.phone && <> · <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}>{l.phone}</a></>}</div></td>
                    <td style={{ color: 'var(--aa-text-2)' }}>{services[l.service] ?? l.service}</td>
                    <td>
                      <select className={`aa-pill aa-pill--${leadPill(l.status)}`} value={l.status} disabled={busy === l.id} aria-label={`Status for ${l.company}`}
                        onChange={(e) => void save(l, { status: e.target.value as LeadStatus })} data-testid="lead-status">
                        {LEAD_STATUS.map(([v, lab]) => <option key={v} value={v}>{lab}</option>)}
                      </select>
                    </td>
                    <td style={{ color: 'var(--aa-muted)' }}>{fmtDate(l.at)}</td>
                    <td><button className="aa-btn aa-btn--sm" onClick={() => setOpen(open === l.id ? null : l.id)} aria-expanded={open === l.id}>{open === l.id ? 'Hide' : 'Details'}</button></td>
                  </tr>
                  {open === l.id && (
                    <tr>
                      <td colSpan={6} style={{ background: 'var(--aa-bg-2, transparent)' }}>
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
  const { data, loading } = usePage(() => api.adminListMentorSessions({ page, limit: 25, search: debounced, status: filters.status }), [page, debounced, filters.status]);
  const rows = data?.sessions ?? [];
  const sum = data?.summary;
  const exportAll = () => {
    const out: (string | number)[][] = [['When', 'Mentor', 'Mentee', 'Track', 'Status', 'Mentee ATS', 'Mentor rating', 'Mentee rating', 'Mentee comment', 'Mentor comment', 'Join link']];
    for (const s of rows) out.push([s.startAt, s.mentorName, s.menteeName, s.categoryLabel, s.status, s.ats ?? '', s.ratings.mentor?.stars ?? '', s.ratings.mentee?.stars ?? '', s.ratings.mentor?.comment ?? '', s.ratings.mentee?.comment ?? '', s.joinUrl]);
    downloadCsv('huddle-mentor-sessions.csv', out);
  };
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
        <button className="aa-btn" onClick={exportAll} disabled={!rows.length}><Ic d={ICON.download} size={14} /> Export CSV</button>
      </div>
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="admin-mentor-sessions">
            <thead><tr><th>When</th><th>Mentor</th><th>Mentee</th><th>Track</th><th>Status</th><th>ATS</th><th>Mentor rated</th><th>Mentee rated</th><th>Meet</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan={9} className="aa-empty">Loading…</td></tr>}
              {!loading && rows.length === 0 && <tr><td colSpan={9} className="aa-empty">No mentor sessions yet.</td></tr>}
              {rows.map((s) => (
                <tr key={s.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(s.startAt)}<div style={{ color: 'var(--aa-muted)', fontSize: 11 }}>{s.durationMin} min{s.reminderSent ? ' · reminded' : ''}</div></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(s.mentorName) }}>{initials(s.mentorName)}</span><span className="aa-u__name">{s.mentorName}</span></div></td>
                  <td><div className="aa-u"><span className="aa-u__av" style={{ background: avColor(s.menteeName) }}>{initials(s.menteeName)}</span><span className="aa-u__name">{s.menteeName}</span></div>{s.goal && <div style={{ color: 'var(--aa-muted)', fontSize: 11, maxWidth: 220 }} title={s.goal}>“{s.goal.length > 60 ? `${s.goal.slice(0, 60)}…` : s.goal}”</div>}</td>
                  <td>{s.categoryLabel}</td>
                  <td><span className={`aa-pill aa-pill--${msPill(s.status)}`}>{msLabel(s.status)}</span>{s.cancelledBy && <div style={{ color: 'var(--aa-muted)', fontSize: 11 }}>by {s.cancelledBy}</div>}</td>
                  <td>{s.ats ?? '–'}</td>
                  <td title={s.ratings.mentor?.comment || undefined} style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>{starsText(s.ratings.mentor)}</td>
                  <td title={s.ratings.mentee?.comment || undefined} style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>{starsText(s.ratings.mentee)}</td>
                  <td><a href={s.joinUrl} target="_blank" rel="noreferrer" style={{ color: 'var(--aa-accent)' }}>Link</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager page={page} limit={data?.limit ?? 25} total={data?.total ?? rows.length} onPage={setPage} />
      </div>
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
    if (!confirm('Reset to the built-in default prompt? Your custom prompt will be removed.')) return;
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
        Changes apply to the next message in every member’s chat. Huddle’s safety and output rules are always added after it, so the CV preview, downloads and public links keep working.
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
type Section = 'dashboard' | 'users' | 'create-from-cv' | 'connections' | 'posts' | 'comments' | 'jobs' | 'create-job' | 'applications' | 'leads' | 'bulk-mail' | 'mentor-sessions' | 'ai-prompt' | 'logs';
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
  { id: 'mentor-sessions', label: 'Mentor Sessions', icon: ICON.mentor, group: 'Mentoring' },
  { id: 'bulk-mail', label: 'Bulk Email', icon: ICON.mail, group: 'Communication' },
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
  'mentor-sessions': ['Mentor Sessions', 'Every 1:1 booking, its status and both ratings'],
  'ai-prompt': ['AI CV Prompt', 'Control how the AI CV Builder talks to members'],
  logs: ['Activity Logs', 'Full audit trail of platform events'],
};

function sectionFromPath(): Section {
  const seg = location.pathname.split('/').filter(Boolean);
  const s = seg[1] as Section;
  return SECTIONS.some((x) => x.id === s) ? s : 'dashboard';
}

export function AdminApp({ exit }: { exit: () => void }) {
  const { user } = useAuth();
  const [section, setSection] = useState<Section>(() => sectionFromPath());
  const [menuOpen, setMenuOpen] = useState(false);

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
      case 'mentor-sessions': return <MentorSessionsPage />;
      case 'ai-prompt': return <AiPromptPage />;
      case 'logs': return <LogsPage />;
      default: return <DashboardPage />;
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
            <div><div className="aa-brand__name">Huddle Admin</div><div className="aa-brand__sub">Control Center</div></div>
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
