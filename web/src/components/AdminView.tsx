import { ApiError, ROLE_LABEL, JOB_CATEGORIES, type ActiveRoom, type Ad, type AdminStats, type AdminUser, type ApplicationStatus, type AuthUser, type Job, type JobApplication, type JobInput, type RecruiterSummary, type UserRole } from '@vca/shared';
import { STATUS_OPTIONS } from '../applicationStatus';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { BriefcaseIcon, CloseIcon, PencilIcon, PlusIcon, ShieldIcon, TrashIcon, VideoIcon, PeopleIcon, UserIcon } from './Icons';
import { Line } from './Line';
import { Avatar } from './RoomBadge';
import { uploadFile } from '../upload';
import { confirmDialog } from './ConfirmDialog';

type Draft = { name: string; email: string; password: string; role: UserRole };
const ADMIN_DIRECTORY_PAGE_SIZE = 50;

const fmtUptime = (sec: number) => {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
};
const ago = (iso: string) => {
  const diff = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (diff < 1) return 'Just now';
  if (diff < 60) return `${diff} minutes ago`;
  if (diff < 1440) return `${Math.floor(diff / 60)} hours ago`;
  return `${Math.floor(diff / 1440)} days ago`;
};

/* ─── mini chart ──────────────────────────────────────── */

function MiniChart({ data }: { data: { day: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  const W = 280;
  const H = 120;
  const pad = { t: 10, b: 22, l: 32, r: 10 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;

  const points = data.map((d, i) => {
    const x = pad.l + (i / Math.max(1, data.length - 1)) * iw;
    const y = pad.t + ih - (d.count / max) * ih;
    return { x, y, ...d };
  });

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${path} L${points[points.length - 1].x.toFixed(1)},${pad.t + ih} L${points[0].x.toFixed(1)},${pad.t + ih} Z`;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <svg className="admin-chart" viewBox={`0 0 ${W} ${H}`} aria-label="Daily activity chart">
      {gridLines.map((v) => {
        const y = pad.t + ih - (v / max) * ih;
        return (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y} y2={y} className="admin-chart__grid" />
            <text x={pad.l - 6} y={y + 3} className="admin-chart__label" textAnchor="end">{v}</text>
          </g>
        );
      })}
      <path d={area} className="admin-chart__area" />
      <path d={path} className="admin-chart__line" />
      {points.map((p) => (
        <circle key={p.day} cx={p.x} cy={p.y} r={3.5} className="admin-chart__dot">
          <title>{p.day}: {p.count}</title>
        </circle>
      ))}
      {points.map((p) => (
        <text key={p.day} x={p.x} y={H - 4} className="admin-chart__xlabel" textAnchor="middle">{p.day}</text>
      ))}
    </svg>
  );
}

/* ─── stat card ────────────────────────────────────────── */

function StatCard({ label, value, sub, accent }: { label: string; value: string | number; sub?: string; accent?: string }) {
  return (
    <div className="admin-stat">
      <span className="admin-stat__label">{label}</span>
      <span className="admin-stat__value" style={accent ? { color: accent } : undefined}>{value}</span>
      {sub && <span className="admin-stat__sub">{sub}</span>}
    </div>
  );
}

/* ─── user form dialog ─────────────────────────────────── */

function UserForm({ editing, selfId, onClose, onSaved }: { editing: AuthUser | null; selfId: string; onClose: () => void; onSaved: (u: AuthUser, verb: string) => void }) {
  const { api } = useAuth();
  const isNew = !editing;
  const isSelf = !!editing && editing.id === selfId;
  const [d, setD] = useState<Draft>({ name: editing?.name ?? '', email: editing?.email ?? '', password: '', role: (editing?.role as UserRole) ?? 'member' });
  const [err, setErr] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr({});
    setMsg(null);
    try {
      if (!editing) {
        const { user } = await api.adminCreateUser({ name: d.name.trim(), email: d.email.trim(), password: d.password, role: d.role });
        onSaved(user, 'created');
      } else {
        const patch: { name?: string; email?: string; role?: UserRole; password?: string } = { name: d.name.trim(), email: d.email.trim(), role: d.role };
        if (d.password) patch.password = d.password;
        const { user } = await api.adminUpdateUser(editing.id, patch);
        onSaved(user, 'updated');
      }
    } catch (ex) {
      const ae = ex instanceof ApiError ? ex : null;
      setErr(ae?.fields ?? {});
      setMsg(ae?.message ?? 'Could not save this user.');
      setBusy(false);
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={isNew ? 'Add user' : 'Edit user'} onClick={onClose}>
      <form className="modal__card card" onClick={(e: MouseEvent) => e.stopPropagation()} onSubmit={submit} noValidate>
        <header className="card__head">
          <div>
            <h2>{isNew ? 'Add user' : 'Edit user'}</h2>
            <p>{isNew ? 'Create an account people can sign in with.' : 'Update this account’s details.'}</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <CloseIcon width={20} height={20} />
          </button>
        </header>
        <div className="card__grid">
          <Line name="name" label="Name" type="text" autoComplete="off" value={d.name} onChange={(v) => setD({ ...d, name: v })} error={err.name} />
          <Line name="email" label="Email" type="email" autoComplete="off" value={d.email} onChange={(v) => setD({ ...d, email: v })} error={err.email} />
        </div>
        <Line
          name="password"
          label={isNew ? 'Password' : 'New password (leave blank to keep)'}
          type="password"
          autoComplete="new-password"
          value={d.password}
          onChange={(v) => setD({ ...d, password: v })}
          error={err.password}
        />
        <div className={`line${err.role ? ' line--error' : ''}`}>
          <label htmlFor="admin-role">Role</label>
          <div className="line__row">
            <select
              id="admin-role"
              className="admin__select"
              value={d.role}
              disabled={isSelf}
              onChange={(e: ChangeEvent<HTMLSelectElement>) => setD({ ...d, role: e.target.value as UserRole })}
              data-testid="user-role"
            >
              <option value="member">Job Seeker</option>
              <option value="recruiter">Talent Partner</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>
          <span className="line__rule" />
          {isSelf && <p className="line__hint">You can’t change your own role.</p>}
          {err.role && <p className="line__error">{err.role}</p>}
        </div>
        {msg && <p className="form-msg" role="alert">{msg}</p>}
        <div className="modal__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy} data-testid="save-user">
            {busy ? 'Saving…' : isNew ? 'Create user' : 'Save changes'}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ─── user row with "..." menu ─────────────────────────── */

function UserRow({ u, isSelf, onEdit, onDelete }: { u: AdminUser; isSelf: boolean; onEdit: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: globalThis.MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('click', close, true);
    return () => document.removeEventListener('click', close, true);
  }, [open]);

  return (
    <tr className="admin-dir__row">
      <td>
        <div className="admin-user__identity">
          <Avatar id={u.id} name={u.name || u.email || '?'} size={38} />
          <div className="admin-dir__info">
            <strong>{u.name || '-'}</strong>
            <span>{u.email || 'No email'}</span>
          </div>
        </div>
      </td>
      <td><span className={`pill pill--role-${u.role ?? 'member'}`}>{ROLE_LABEL[(u.role ?? 'member') as UserRole] ?? u.role}</span></td>
      <td>{u.profile?.headline || u.profile?.experience[0]?.title || '-'}</td>
      <td>{u.profile?.location || '-'}</td>
      <td>{u.profile?.expectedSalary || '-'}</td>
      <td>
        {u.profile?.experience.length ? (
          <ul className="admin-user__details">
            {u.profile.experience.map((entry, index) => (
              <li key={`${entry.title}-${entry.company}-${index}`}>
                <strong>{entry.title || 'Role'}</strong>
                {entry.company && <span> · {entry.company}</span>}
                {(entry.start || entry.end) && <small>{[entry.start, entry.end].filter(Boolean).join(' – ')}</small>}
              </li>
            ))}
          </ul>
        ) : '-'}
      </td>
      <td>
        {u.profile?.education.length ? (
          <ul className="admin-user__details">
            {u.profile.education.map((entry, index) => (
              <li key={`${entry.school}-${entry.degree}-${index}`}>
                <strong>{entry.degree || 'Education'}</strong>
                {entry.school && <span> · {entry.school}</span>}
                {entry.year && <small>{entry.year}</small>}
              </li>
            ))}
          </ul>
        ) : '-'}
      </td>
      <td>{u.profile?.skills.length ? u.profile.skills.join(', ') : '-'}</td>
      <td>
        {u.profile?.cvUrl ? (
          <a className="btn btn--secondary btn--small" href={u.profile.cvUrl} target="_blank" rel="noreferrer" aria-label={`Download CV for ${u.name || u.email}`}>
            Download{u.profile.cvName ? ` ${u.profile.cvName}` : ' CV'}
          </a>
        ) : '-'}
      </td>
      <td>{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '-'}</td>
      <td>{u.lastLoginAt ? ago(u.lastLoginAt) : 'Never'}</td>
      <td>
        <div className="admin-dir__menu" ref={ref}>
          <button className="icon-btn admin-dir__dots" onClick={() => setOpen(!open)} aria-label="Actions" title="Actions">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
          </button>
          {open && (
            <div className="admin-dir__dropdown">
              <button onClick={() => { setOpen(false); onEdit(); }}><PencilIcon width={14} height={14} /> Edit</button>
              <button className="admin-dir__danger" onClick={() => { setOpen(false); onDelete(); }} disabled={isSelf}>
                <TrashIcon width={14} height={14} /> Delete
              </button>
            </div>
          )}
        </div>
      </td>
    </tr>
  );
}

/* ─── ads manager ──────────────────────────────────────── */

function AdForm({ editing, onClose, onSaved }: { editing: Ad | null; onClose: () => void; onSaved: () => void }) {
  const { api } = useAuth();
  const [title, setTitle] = useState(editing?.title ?? '');
  const [body, setBody] = useState(editing?.body ?? '');
  const [linkUrl, setLinkUrl] = useState(editing?.linkUrl ?? '');
  const [active, setActive] = useState(editing?.active ?? true);
  const [imageKey, setImageKey] = useState<string | null>(editing?.imageKey ?? null);
  const [preview, setPreview] = useState<string | null>(editing?.imageUrl ?? null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const onImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      const key = await uploadFile(api, 'post', file);
      setImageKey(key);
      setPreview(URL.createObjectURL(file));
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setErr('A title is required.'); return; }
    setBusy(true);
    setErr(null);
    try {
      const payload = { title: title.trim(), body: body.trim(), linkUrl: linkUrl.trim(), imageKey, active };
      if (editing) await api.adminUpdateAd(editing.id, payload);
      else await api.adminCreateAd(payload);
      onSaved();
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Could not save the ad.');
      setBusy(false);
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={editing ? 'Edit ad' : 'New ad'} onClick={onClose}>
      <form className="modal__card card" onClick={(e: MouseEvent) => e.stopPropagation()} onSubmit={submit} noValidate>
        <header className="card__head">
          <div>
            <h2>{editing ? 'Edit ad' : 'New ad'}</h2>
            <p>Ads appear in the member feed sidebar.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon width={20} height={20} /></button>
        </header>
        <Line name="ad-title" label="Title" type="text" autoComplete="off" value={title} onChange={setTitle} />
        <div className="line">
          <label htmlFor="ad-body">Body</label>
          <div className="line__row">
            <textarea id="ad-body" className="pp-textarea" rows={2} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <span className="line__rule" />
        </div>
        <Line name="ad-link" label="Link URL (optional): https://…" type="text" autoComplete="off" value={linkUrl} onChange={setLinkUrl} />
        <div className="line">
          <label>Image (optional)</label>
          {preview && <img src={preview} alt="" className="admin-ads__thumb" />}
          <div className="line__row">
            <button type="button" className="btn btn--secondary btn--small" onClick={() => fileInput.current?.click()} disabled={uploading}>
              {uploading ? 'Uploading…' : preview ? 'Change image' : 'Upload image'}
            </button>
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void onImage(e)} />
          </div>
          <span className="line__rule" />
        </div>
        <label className="admin-ads__active"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active (visible in the feed)</label>
        {err && <p className="form-msg" role="alert">{err}</p>}
        <div className="modal__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy || uploading}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Create ad'}</button>
        </div>
      </form>
    </div>
  );
}

function AdsManager() {
  const { api } = useAuth();
  const [ads, setAds] = useState<Ad[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ad | null>(null);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(() => {
    api.adminListAds().then(({ ads }) => setAds(ads)).catch(() => setAds([]));
  }, [api]);
  useEffect(() => load(), [load]);

  const toggle = async (ad: Ad) => {
    setErr(null);
    try { await api.adminUpdateAd(ad.id, { active: !ad.active }); load(); } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'Could not update the ad.'); }
  };
  const remove = async (ad: Ad) => {
    if (!(await confirmDialog({ title: 'Delete this ad?', message: `“${ad.title}” will be removed.`, danger: true }))) return;
    setErr(null);
    try { await api.adminDeleteAd(ad.id); load(); } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'Could not delete the ad.'); }
  };

  return (
    <div className="card admin-dash__ads" id="ads">
      <header className="card__head">
        <h2>Ads Manager</h2>
        <button className="btn btn--primary btn--small" onClick={() => { setEditing(null); setShowForm(true); }} data-testid="add-ad">
          <PlusIcon width={16} height={16} /> New Ad
        </button>
      </header>
      {err && <p className="form-msg" role="alert">{err}</p>}
      {ads === null ? (
        <div className="skeleton-list" aria-hidden="true"><i /></div>
      ) : ads.length === 0 ? (
        <p className="card__empty">No ads yet. Create one to show it in the member feed.</p>
      ) : (
        <ul className="admin-ads__list">
          {ads.map((ad) => (
            <li key={ad.id} className={`admin-ads__item${ad.active ? '' : ' is-hidden'}`}>
              {ad.imageUrl && <img src={ad.imageUrl} alt="" className="admin-ads__thumb" />}
              <div className="admin-ads__text">
                <strong>{ad.title}</strong>
                {ad.body && <span>{ad.body}</span>}
                {ad.linkUrl && <a href={ad.linkUrl} target="_blank" rel="noreferrer">{ad.linkUrl}</a>}
              </div>
              <div className="admin-ads__actions">
                <button className="link-btn" onClick={() => void toggle(ad)} title={ad.active ? 'Click to hide' : 'Click to show'}>{ad.active ? 'Active' : 'Hidden'}</button>
                <button className="link-btn" onClick={() => { setEditing(ad); setShowForm(true); }} aria-label="Edit ad"><PencilIcon width={14} height={14} /></button>
                <button className="link-btn admin-dir__danger" onClick={() => void remove(ad)} aria-label="Delete ad"><TrashIcon width={14} height={14} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showForm && <AdForm editing={editing} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); }} />}
    </div>
  );
}

/* ─── platform intelligence: jobs-by-domain + talent partner directory ─── */

function JobsByDomain({ stats }: { stats: AdminStats | null }) {
  if (!stats) return <div className="card admin-domain"><div className="skeleton-list" aria-hidden="true"><i /></div></div>;
  const cats = JOB_CATEGORIES
    .map((c) => ({ label: c.label, value: c.value, n: stats.jobsByCategory[c.value] ?? 0 }))
    .filter((c) => c.n > 0);
  const total = Math.max(1, cats.reduce((sum, c) => sum + c.n, 0));
  const s = stats.applicationsByStatus;
  const bar = (label: string, n: number, cls: string) => (
    <div className="admin-domain__row">
      <div className="admin-domain__top"><span>{label}</span><strong>{n}</strong></div>
      <div className="admin-domain__bar"><span className={`admin-domain__fill admin-domain__fill--${cls}`} style={{ width: `${(n / total) * 100}%` }} /></div>
    </div>
  );
  return (
    <div className="card admin-domain">
      <header className="card__head"><h2>Jobs by domain &amp; moderation</h2></header>
      <div className="admin-domain__bars">
        {cats.map((c) => bar(c.label, c.n, c.value === 'tech' ? 'tech' : 'nontech'))}
      </div>
      <div className="admin-domain__mod">
        <span><b>{s.applied}</b> applied</span>
        <span><b>{s.shortlisted}</b> shortlisted</span>
        <span><b>{s.rejected}</b> not selected</span>
      </div>
    </div>
  );
}

function RecruitersDirectory() {
  const { api } = useAuth();
  const [recs, setRecs] = useState<RecruiterSummary[] | null>(null);
  useEffect(() => {
    api.adminListRecruiters().then(({ recruiters }) => setRecs(recruiters)).catch(() => setRecs([]));
  }, [api]);
  return (
    <div className="card admin-recs" id="recruiters">
      <header className="card__head"><h2><BriefcaseIcon width={18} height={18} /> Talent Partner directory</h2></header>
      {recs === null ? (
        <div className="skeleton-list" aria-hidden="true"><i /></div>
      ) : recs.length === 0 ? (
        <p className="card__empty">No talent partners yet. Set a job seeker’s role to “Talent Partner” to let them post jobs and source candidates.</p>
      ) : (
        <div className="admin-recs__list">
          {recs.map((r) => (
            <div key={r.id} className="admin-rec">
              <Avatar id={r.id} name={r.name} size={38} />
              <div className="admin-rec__info"><strong>{r.name || '-'}</strong><span>{r.email}</span></div>
              <span className="admin-rec__stat"><b>{r.jobCount}</b> job{r.jobCount !== 1 ? 's' : ''}</span>
              <span className="admin-rec__stat"><b>{r.applicantCount}</b> applicant{r.applicantCount !== 1 ? 's' : ''}</span>
              <span className={`pill pill--role-${r.role ?? 'member'}`}>{ROLE_LABEL[(r.role ?? 'member') as UserRole] ?? r.role}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── jobs manager ─────────────────────────────────────── */

const JOB_TYPES: { v: Job['type']; l: string }[] = [
  { v: 'full-time', l: 'Full-time' },
  { v: 'part-time', l: 'Part-time' },
  { v: 'contract', l: 'Contract' },
  { v: 'internship', l: 'Internship' },
];
const JOB_EXPS: { v: Job['experience']; l: string }[] = [
  { v: 'entry', l: 'Entry level' },
  { v: 'mid', l: 'Mid level' },
  { v: 'senior', l: 'Senior' },
  { v: 'lead', l: 'Lead / Principal' },
];

function JobForm({ editing, onClose, onSaved }: { editing: Job | null; onClose: () => void; onSaved: () => void }) {
  const { api } = useAuth();
  const [f, setF] = useState<JobInput>({
    title: editing?.title ?? '',
    company: editing?.company ?? '',
    category: editing?.category ?? 'tech',
    country: editing?.country ?? '',
    type: editing?.type ?? 'full-time',
    experience: editing?.experience ?? 'mid',
    salaryMin: editing?.salaryMin ?? null,
    salaryMax: editing?.salaryMax ?? null,
    salaryCurrency: editing?.salaryCurrency ?? 'USD',
    remote: editing?.remote ?? false,
    description: editing?.description ?? '',
    active: editing?.active ?? true,
    applyUrl: editing?.applyUrl ?? '',
    source: editing?.source ?? '',
  });
  const [requirements, setRequirements] = useState((editing?.requirements ?? []).join('\n'));
  const [skills, setSkills] = useState((editing?.skills ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const upd = <K extends keyof JobInput>(k: K, v: JobInput[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const numOrNull = (s: string) => (s.trim() === '' ? null : Number(s.replace(/[^\d.]/g, '')) || null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setFields({});
    try {
      const input: JobInput = {
        ...f,
        title: f.title.trim(),
        company: (f.company ?? '').trim(),
        requirements: requirements.split('\n').map((s) => s.trim()).filter(Boolean),
        skills: skills.split(',').map((s) => s.trim()).filter(Boolean),
      };
      if (editing) await api.adminUpdateJob(editing.id, input);
      else await api.adminCreateJob(input);
      onSaved();
    } catch (ex) {
      const ae = ex instanceof ApiError ? ex : null;
      setFields(ae?.fields ?? {});
      setErr(ae?.message ?? 'Could not save this job.');
      setBusy(false);
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={editing ? 'Edit job' : 'Post a job'} onClick={onClose}>
      <form className="modal__card card job-form" onClick={(e: MouseEvent) => e.stopPropagation()} onSubmit={submit} noValidate>
        <header className="card__head">
          <div>
            <h2>{editing ? 'Edit job' : 'Post a job'}</h2>
            <p>Published jobs appear instantly on the Jobs tab.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon width={20} height={20} /></button>
        </header>
        <div className="card__grid">
          <Line name="job-title" label="Title" type="text" autoComplete="off" value={f.title} onChange={(v) => upd('title', v)} error={fields.title} />
          <Line name="job-company" label="Company" type="text" autoComplete="off" value={f.company ?? ''} onChange={(v) => upd('company', v)} error={fields.company} />
        </div>
        <div className="job-form__row">
          <label className="admin__field"><span>Category</span>
            <select className="admin__select" value={f.category} onChange={(e) => upd('category', e.target.value as Job['category'])}>
              {JOB_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
          <label className="admin__field"><span>Type</span>
            <select className="admin__select" value={f.type} onChange={(e) => upd('type', e.target.value as Job['type'])}>
              {JOB_TYPES.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          </label>
          <label className="admin__field"><span>Experience</span>
            <select className="admin__select" value={f.experience} onChange={(e) => upd('experience', e.target.value as Job['experience'])}>
              {JOB_EXPS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
            </select>
          </label>
        </div>
        <div className="job-form__row">
          <Line name="job-country" label="Country" type="text" autoComplete="off" value={f.country ?? ''} onChange={(v) => upd('country', v)} />
          <Line name="job-cur" label="Currency" type="text" autoComplete="off" value={f.salaryCurrency ?? ''} onChange={(v) => upd('salaryCurrency', v)} />
          <Line name="job-min" label="Salary min" type="text" autoComplete="off" value={f.salaryMin == null ? '' : String(f.salaryMin)} onChange={(v) => upd('salaryMin', numOrNull(v))} />
          <Line name="job-max" label="Salary max" type="text" autoComplete="off" value={f.salaryMax == null ? '' : String(f.salaryMax)} onChange={(v) => upd('salaryMax', numOrNull(v))} />
        </div>
        <div className="line">
          <label htmlFor="job-desc">Description</label>
          <div className="line__row"><textarea id="job-desc" className="pp-textarea" rows={4} maxLength={8000} value={f.description ?? ''} onChange={(e) => upd('description', e.target.value)} /></div>
          <span className="line__rule" />
        </div>
        <div className="line">
          <label htmlFor="job-reqs">Requirements (one per line)</label>
          <div className="line__row"><textarea id="job-reqs" className="pp-textarea" rows={3} value={requirements} onChange={(e) => setRequirements(e.target.value)} /></div>
          <span className="line__rule" />
        </div>
        <Line name="job-skills" label="Skills (comma separated)" type="text" autoComplete="off" value={skills} onChange={setSkills} />
        <div className="job-form__row">
          <Line name="job-apply" label="Apply URL (optional, opens the company’s site)" type="text" autoComplete="off" value={f.applyUrl ?? ''} onChange={(v) => upd('applyUrl', v)} error={fields.applyUrl} />
          <Line name="job-source" label="Source (optional)" type="text" autoComplete="off" value={f.source ?? ''} onChange={(v) => upd('source', v)} />
        </div>
        <div className="job-form__toggles">
          <label className="admin-ads__active"><input type="checkbox" checked={!!f.remote} onChange={(e) => upd('remote', e.target.checked)} /> Remote</label>
          <label className="admin-ads__active"><input type="checkbox" checked={f.active !== false} onChange={(e) => upd('active', e.target.checked)} /> Active (visible on the Jobs tab)</label>
        </div>
        {err && <p className="form-msg" role="alert">{err}</p>}
        <div className="modal__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy} data-testid="save-job">{busy ? 'Saving…' : editing ? 'Save changes' : 'Publish job'}</button>
        </div>
      </form>
    </div>
  );
}

function ApplicantsModal({ job, onClose }: { job: Job; onClose: () => void }) {
  const { api } = useAuth();
  const [applicants, setApplicants] = useState<JobApplication[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.adminJobApplicants(job.id).then(({ applicants }) => setApplicants(applicants)).catch(() => setApplicants([]));
  }, [api, job.id]);

  const setStatus = async (a: JobApplication, status: ApplicationStatus) => {
    setErr(null);
    try {
      await api.adminSetApplicationStatus(a.id, status);
      setApplicants((cur) => cur?.map((x) => (x.id === a.id ? { ...x, status } : x)) ?? cur);
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Could not update status.');
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Applicants for ${job.title}`} onClick={onClose}>
      <div className="modal__card card" onClick={(e: MouseEvent) => e.stopPropagation()}>
        <header className="card__head">
          <div><h2>Applicants</h2><p>{job.title} · {job.company}</p></div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon width={20} height={20} /></button>
        </header>
        {err && <p className="form-msg" role="alert">{err}</p>}
        {applicants === null ? (
          <div className="skeleton-list" aria-hidden="true"><i /></div>
        ) : applicants.length === 0 ? (
          <p className="card__empty">No applicants yet.</p>
        ) : (
          <div className="admin-dir__list">
            {applicants.map((a) => (
              <div key={a.id} className="job-applicant">
                <Avatar id={a.userId} name={a.profile?.name || a.userName || '?'} size={38} />
                <div className="job-applicant__info">
                  <strong>{a.profile?.name || a.userName}</strong>
                  {a.profile?.headline && <span>{a.profile.headline}</span>}
                  {a.note && <em>“{a.note}”</em>}
                </div>
                <select className="admin__select" value={a.status} onChange={(e) => void setStatus(a, e.target.value as ApplicationStatus)} aria-label="Application status">
{STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

type Checked = { valid: JobInput[]; problems: { index: number; errs: string[] }[] };

const SAMPLE_JSON = `[
  {
    "title": "Senior React Developer",
    "company": "Acme",
    "category": "tech",
    "country": "Bengaluru, India",
    "type": "full-time",
    "experience": "senior",
    "salaryMin": 2500000,
    "salaryMax": 4500000,
    "salaryCurrency": "INR",
    "remote": false,
    "description": "Build things.",
    "skills": ["React", "TypeScript"],
    "applyUrl": "https://acme.example/careers",
    "source": "Acme"
  }
]`;

/** Paste or upload a JSON array of jobs, verify it, then import the valid ones. */
function JsonImportModal({ onClose, onDone }: { onClose: () => void; onDone: (created: number, skipped: number) => void }) {
  const { api } = useAuth();
  const [text, setText] = useState('');
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = () => { setChecked(null); setParseErr(null); setErr(null); };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => { setText(String(reader.result ?? '')); reset(); };
    reader.readAsText(f);
    if (fileInput.current) fileInput.current.value = '';
  };

  const verify = () => {
    reset();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      setParseErr('That isn’t valid JSON. Check for a trailing comma or a missing bracket.');
      return;
    }
    const arr = Array.isArray(data)
      ? data
      : data && typeof data === 'object' && Array.isArray((data as { jobs?: unknown[] }).jobs)
        ? (data as { jobs: unknown[] }).jobs
        : null;
    if (!arr) { setParseErr('Expected a JSON array of jobs, or an object like { "jobs": [ … ] }.'); return; }
    if (arr.length === 0) { setParseErr('The list is empty, nothing to import.'); return; }
    if (arr.length > 500) { setParseErr('Please import at most 500 jobs at a time.'); return; }

    const problems: Checked['problems'] = [];
    const valid: JobInput[] = [];
    arr.forEach((raw, i) => {
      const j = raw as Record<string, unknown>;
      const errs: string[] = [];
      if (!j || typeof j !== 'object') errs.push('not an object');
      else {
        if (typeof j.title !== 'string' || !j.title.trim()) errs.push('missing "title"');
        if (typeof j.company !== 'string' || !j.company.trim()) errs.push('missing "company"');
        if (j.applyUrl && !/^https?:\/\//i.test(String(j.applyUrl))) errs.push('"applyUrl" must start with http(s)://');
        if (j.category && !JOB_CATEGORIES.some((c) => c.value === j.category)) errs.push(`"category" must be one of: ${JOB_CATEGORIES.map((c) => c.value).join(', ')}`);
      }
      if (errs.length) problems.push({ index: i, errs });
      else valid.push(j as unknown as JobInput);
    });
    setChecked({ valid, problems });
  };

  const doImport = async () => {
    if (!checked?.valid.length) return;
    setBusy(true);
    setErr(null);
    try {
      const { created, skipped } = await api.adminImportJobs(checked.valid, { dedupe: false });
      onDone(created, skipped);
    } catch (ex) {
      setErr(ex instanceof ApiError ? ex.message : 'Import failed.');
      setBusy(false);
    }
  };

  const allGood = checked && checked.problems.length === 0;

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Import jobs from JSON" onClick={onClose}>
      <div className="modal__card card job-json" onClick={(e: MouseEvent) => e.stopPropagation()}>
        <header className="card__head">
          <div>
            <h2>Import jobs from JSON</h2>
            <p>Paste or upload a JSON array of jobs, verify it, then import.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><CloseIcon width={20} height={20} /></button>
        </header>

        <div className="job-json__toolbar">
          <button type="button" className="btn btn--secondary btn--small" onClick={() => fileInput.current?.click()}>Upload .json file</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={onFile} />
          <button type="button" className="link-btn" onClick={() => { setText(SAMPLE_JSON); reset(); }}>Insert sample</button>
        </div>

        <textarea
          className="pp-textarea job-json__ta"
          rows={12}
          spellCheck={false}
          value={text}
          onChange={(e) => { setText(e.target.value); reset(); }}
          placeholder='[ { "title": "…", "company": "…", "applyUrl": "https://…" } ]'
          data-testid="json-input"
        />

        {parseErr && <p className="form-msg" role="alert">{parseErr}</p>}

        {checked && (
          <div className={`job-json__summary${allGood ? ' is-ok' : ''}`} data-testid="json-summary">
            <p>
              <strong>{checked.valid.length}</strong> valid
              {checked.problems.length > 0 && <> · <strong>{checked.problems.length}</strong> with problems (skipped)</>}
            </p>
            {checked.problems.length > 0 && (
              <ul className="job-json__problems">
                {checked.problems.slice(0, 8).map((p) => (
                  <li key={p.index}>Row {p.index + 1}: {p.errs.join(', ')}</li>
                ))}
                {checked.problems.length > 8 && <li>…and {checked.problems.length - 8} more</li>}
              </ul>
            )}
          </div>
        )}
        {err && <p className="form-msg" role="alert">{err}</p>}

        <div className="modal__actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>Cancel</button>
          {!checked ? (
            <button type="button" className="btn btn--primary" onClick={verify} disabled={!text.trim()} data-testid="verify-json">Verify</button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={() => void doImport()} disabled={busy || checked.valid.length === 0} data-testid="import-json">
              {busy ? 'Importing…' : `Import ${checked.valid.length} job${checked.valid.length !== 1 ? 's' : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function JobsManager() {
  const { api } = useAuth();
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [editing, setEditing] = useState<Job | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [applicantsFor, setApplicantsFor] = useState<Job | null>(null);

  const load = useCallback(() => {
    api.adminListJobs().then(({ jobs }) => setJobs(jobs)).catch(() => setJobs([]));
  }, [api]);
  useEffect(() => load(), [load]);

  const remove = async (job: Job) => {
    if (!(await confirmDialog({ title: 'Delete this job?', message: `“${job.title}” and its applications will be removed.`, danger: true }))) return;
    setErr(null);
    try { await api.adminDeleteJob(job.id); load(); } catch (ex) { setErr(ex instanceof ApiError ? ex.message : 'Could not delete the job.'); }
  };

  return (
    <div className="card admin-dash__jobs" id="jobs">
      <header className="card__head">
        <h2><BriefcaseIcon width={18} height={18} /> Jobs Manager</h2>
        <div className="admin-jobs__head-actions">
          <button className="btn btn--secondary btn--small" onClick={() => setShowJson(true)} data-testid="import-json-open">
            Import JSON
          </button>
          <button className="btn btn--primary btn--small" onClick={() => { setEditing(null); setShowForm(true); }} data-testid="add-job">
            <PlusIcon width={16} height={16} /> Post a job
          </button>
        </div>
      </header>
      {note && <p className="form-msg form-msg--ok" role="status">{note}</p>}
      {err && <p className="form-msg" role="alert">{err}</p>}
      {jobs === null ? (
        <div className="skeleton-list" aria-hidden="true"><i /></div>
      ) : jobs.length === 0 ? (
        <p className="card__empty">No jobs yet. Post one to show it on the Jobs tab.</p>
      ) : (
        <ul className="admin-jobs__list">
          {jobs.map((job) => (
            <li key={job.id} className={`admin-jobs__item${job.active ? '' : ' is-hidden'}`}>
              <div className="admin-jobs__logo" aria-hidden="true">{(job.company || '?').charAt(0).toUpperCase()}</div>
              <div className="admin-jobs__text">
                <strong>{job.title}</strong>
                <span>{job.company} · {job.country || 'Anywhere'}{job.remote ? ' · Remote' : ''}</span>
              </div>
              <button className="link-btn" onClick={() => setApplicantsFor(job)} data-testid="view-applicants">{job.applicantCount ?? 0} applicant{(job.applicantCount ?? 0) !== 1 ? 's' : ''}</button>
              <div className="admin-ads__actions">
                <button className="link-btn" onClick={() => { setEditing(job); setShowForm(true); }} aria-label="Edit job"><PencilIcon width={14} height={14} /></button>
                <button className="link-btn admin-dir__danger" onClick={() => void remove(job)} aria-label="Delete job"><TrashIcon width={14} height={14} /></button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {showForm && <JobForm editing={editing} onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); }} />}
      {showJson && (
        <JsonImportModal
          onClose={() => setShowJson(false)}
          onDone={(created, skipped) => {
            setShowJson(false);
            setNote(`Imported ${created} job${created !== 1 ? 's' : ''}${skipped ? `, skipped ${skipped}` : ''}.`);
            load();
          }}
        />
      )}
      {applicantsFor && <ApplicantsModal job={applicantsFor} onClose={() => setApplicantsFor(null)} />}
    </div>
  );
}

/* ─── main dashboard ───────────────────────────────────── */

export function AdminView() {
  const { api, user } = useAuth();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [recentUsers, setRecentUsers] = useState<AdminUser[]>([]);
  const [recruiterRequests, setRecruiterRequests] = useState<AuthUser[] | null>(null);
  const [directoryTotal, setDirectoryTotal] = useState(0);
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directorySearch, setDirectorySearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [editing, setEditing] = useState<AuthUser | null>(null);
  const [showForm, setShowForm] = useState(false);

  const loadDirectory = useCallback(async (page = 1, search = directorySearch) => {
    setDirectoryLoading(true);
    setError(null);
    try {
      const usersRes = await api.adminListUsers({ page, limit: ADMIN_DIRECTORY_PAGE_SIZE, search });
      setUsers(usersRes.users);
      setDirectoryTotal(usersRes.total);
      setDirectoryPage(usersRes.page);
      if (page === 1 && !search) setRecentUsers(usersRes.users);
    } catch (ex) {
      setError(ex instanceof ApiError ? ex.message : 'Could not load users.');
      setUsers((current) => current ?? []);
    } finally {
      setDirectoryLoading(false);
    }
  }, [api, directorySearch]);

  const loadDashboard = useCallback(async () => {
    try {
      const [statsRes, requestsRes] = await Promise.all([
        api.adminStats(),
        api.adminListRecruiterRequests(),
      ]);
      setStats(statsRes);
      setRecruiterRequests(requestsRes.requests);
    } catch (ex) {
      setError(ex instanceof ApiError ? ex.message : 'Could not load dashboard data.');
    }
  }, [api]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  useEffect(() => {
    void loadDashboard();
    const t = setInterval(() => void loadDashboard(), 30000);
    return () => clearInterval(t);
  }, [loadDashboard]);

  const changeDirectoryPage = (page: number) => {
    if (page < 1 || directoryLoading) return;
    void loadDirectory(page);
  };
  const applyDirectorySearch = (event: FormEvent) => {
    event.preventDefault();
    const nextSearch = searchInput.trim();
    setDirectoryPage(1);
    if (nextSearch === directorySearch) void loadDirectory(1, nextSearch);
    else setDirectorySearch(nextSearch);
  };

  const openNew = () => { setEditing(null); setShowForm(true); };
  const openEdit = (u: AuthUser) => { setEditing(u); setShowForm(true); };
  const onSaved = (_u: AuthUser, verb: string) => {
    setShowForm(false);
    setFlash(`${_u.name || _u.email} ${verb}.`);
    void loadDirectory(1);
    void loadDashboard();
  };
  const remove = async (u: AuthUser) => {
    if (!(await confirmDialog({ title: `Delete ${u.name || u.email}?`, message: 'This cannot be undone.', danger: true }))) return;
    setFlash(null);
    setError(null);
    try {
      await api.adminDeleteUser(u.id);
      setFlash(`Deleted ${u.name || u.email}.`);
      void loadDirectory(Math.max(1, directoryPage - (users?.length === 1 ? 1 : 0)));
      void loadDashboard();
    } catch (ex) {
      setError(ex instanceof ApiError ? ex.message : 'Could not delete this user.');
    }
  };
  const reviewRecruiterRequest = async (request: AuthUser, status: 'approved' | 'rejected') => {
    setError(null);
    setFlash(null);
    try {
      await api.adminUpdateUser(request.id, { recruiterApplicationStatus: status });
      setFlash(`${request.name || request.email}’s talent partner request was ${status}.`);
      void loadDirectory(directoryPage);
      void loadDashboard();
    } catch (ex) {
      setError(ex instanceof ApiError ? ex.message : 'Could not review this talent partner request.');
    }
  };

  const exportReport = () => {
    if (!stats) return;
    const report = {
      generatedAt: new Date().toISOString(),
      totalUsers: total,
      byRole: stats.byRole,
      recentSignups: stats.recentSignups,
      jobs: { total: stats.jobsTotal, active: stats.jobsActive, byCategory: stats.jobsByCategory },
      applications: { total: stats.applicationsTotal, byStatus: stats.applicationsByStatus },
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `huddle-platform-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Build a simple activity log from user data
  const recentActivity: { icon: string; text: string; time: string }[] = [];
  if (stats) {
    for (const room of stats.activeRooms) {
      for (const p of room.participants) {
        recentActivity.push({ icon: 'call', text: `${p.name} joined ${room.roomId}`, time: 'Live' });
      }
    }
  }
  if (recentUsers.length) {
    const sorted = [...recentUsers].sort((a, b) => {
      const ta = a.lastLoginAt ? new Date(a.lastLoginAt).getTime() : 0;
      const tb = b.lastLoginAt ? new Date(b.lastLoginAt).getTime() : 0;
      return tb - ta;
    });
    for (const u of sorted.slice(0, 6)) {
      if (u.lastLoginAt) recentActivity.push({ icon: 'login', text: `${u.name || u.email} signed in`, time: ago(u.lastLoginAt) });
    }
    const newUsers = [...recentUsers].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    for (const u of newUsers.slice(0, 3)) {
      recentActivity.push({ icon: 'signup', text: `${u.name || u.email} registered`, time: ago(u.createdAt) });
    }
  }

  const total = stats?.totalUsers ?? 0;
  const loading = stats === null;

  return (
    <div className="admin-shell">
      <section className="page admin-dash" aria-label="Admin dashboard" data-testid="admin">
      {/* ─ header ─ */}
      <header className="admin-dash__head">
        <span className="card__icon card__icon--face"><ShieldIcon width={22} height={22} /></span>
        <div className="admin-dash__headtext">
          <h1>Platform Administration &amp; Intelligence</h1>
          <span className="admin-dash__badge">{loading ? '…' : total} accounts · global ecosystem overview</span>
        </div>
        <button className="btn btn--secondary btn--small" onClick={exportReport} disabled={!stats} title="Download platform metrics as JSON">
          ⭳ Export report
        </button>
        <button className="btn btn--primary btn--small" onClick={openNew} data-testid="add-user">
          <PlusIcon width={16} height={16} /> New User
        </button>
      </header>

      <nav className="admin-dash__nav" aria-label="Dashboard sections">
        <a href="#overview">Overview</a>
        <a href="#users">Users</a>
        <a href="#recruiter-requests">Talent Partner requests{recruiterRequests?.length ? ` (${recruiterRequests.length})` : ''}</a>
        <a href="#recruiters">Talent Partners</a>
        <a href="#jobs">Jobs</a>
        <a href="#audit">Activity</a>
        <a href="#ads">Ads</a>
      </nav>

      {flash && <p className="form-msg form-msg--ok" role="status">{flash}</p>}
      {error && <p className="form-msg" role="alert">{error}</p>}

      {/* ─ platform metric cards ─ */}
      <div className="admin-dash__stats" id="overview">
        <StatCard label="Total platform users" value={loading ? '…' : total} sub={stats ? `${stats.recentSignups} new this week` : undefined} />
        <StatCard label="Talent Partners & admins" value={stats ? stats.byRole.recruiter + stats.byRole.super_admin : '…'} sub={stats ? `${stats.byRole.recruiter} talent partner${stats.byRole.recruiter !== 1 ? 's' : ''}` : undefined} />
        <StatCard label="Live job postings" value={stats?.jobsActive ?? '…'} sub={stats ? `${stats.jobsTotal} total` : undefined} />
        <StatCard label="Applications" value={stats?.applicationsTotal ?? '…'} sub={stats ? `${stats.applicationsByStatus.shortlisted} shortlisted` : undefined} />
      </div>

      {/* ─ main grid ─ */}
      <div className="admin-dash__grid" id="users">
        {/* left: user directory */}
        <div className="card admin-dash__dir">
          <header className="card__head">
            <h2><PeopleIcon width={18} height={18} /> User Directory</h2>
          </header>
          <div className="admin-dir__toolbar">
            <form className="admin-dir__search" onSubmit={applyDirectorySearch}>
              <input
                type="search"
                aria-label="Search users by name, email, or role"
                placeholder="Search name, email, or role"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                maxLength={100}
              />
              <button className="btn btn--secondary btn--small" type="submit" disabled={directoryLoading}>Search</button>
              {(searchInput || directorySearch) && (
                <button
                  className="btn btn--secondary btn--small"
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setDirectoryPage(1);
                    if (!directorySearch) void loadDirectory(1, '');
                    else setDirectorySearch('');
                  }}
                  disabled={directoryLoading}
                >
                  Clear
                </button>
              )}
            </form>
            <span className="admin-dir__count" aria-live="polite">
              Showing {directoryTotal === 0 ? 0 : (directoryPage - 1) * ADMIN_DIRECTORY_PAGE_SIZE + 1}–{Math.min(directoryPage * ADMIN_DIRECTORY_PAGE_SIZE, directoryTotal)} of {directoryTotal} users
            </span>
          </div>
          {directoryLoading ? (
            <div className="skeleton-list" aria-hidden="true"><i /></div>
          ) : users!.length === 0 ? (
            <p className="card__empty">{directorySearch ? 'No users match that search.' : 'No accounts yet.'}</p>
          ) : (
            <div className="admin-dir__table-wrap">
              <table className="admin-users-table" data-testid="user-table">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Account role</th>
                    <th scope="col">Job role</th>
                    <th scope="col">Location</th>
                    <th scope="col">Expected salary</th>
                    <th scope="col">Experience</th>
                    <th scope="col">Education</th>
                    <th scope="col">Skills</th>
                    <th scope="col">CV</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Last active</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users!.map((u) => (
                    <UserRow
                      key={u.id}
                      u={u}
                      isSelf={u.id === user?.id}
                      onEdit={() => openEdit(u)}
                      onDelete={() => void remove(u)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="admin-dir__pagination">
            <span>Page {directoryPage} of {Math.max(1, Math.ceil(directoryTotal / ADMIN_DIRECTORY_PAGE_SIZE))}</span>
            <div>
              <button
                className="btn btn--secondary btn--small"
                type="button"
                onClick={() => changeDirectoryPage(directoryPage - 1)}
                disabled={directoryPage <= 1 || directoryLoading}
              >
                Previous
              </button>
              <button
                className="btn btn--secondary btn--small"
                type="button"
                onClick={() => changeDirectoryPage(directoryPage + 1)}
                disabled={directoryPage >= Math.ceil(directoryTotal / ADMIN_DIRECTORY_PAGE_SIZE) || directoryLoading}
              >
                Next
              </button>
            </div>
          </footer>
        </div>

        {/* right column */}
        <div className="admin-dash__right">
          {/* daily activity chart */}
          <div className="card admin-dash__chart">
            <header className="card__head"><h2>Daily Activity</h2></header>
            {stats ? <MiniChart data={stats.dailyActivity} /> : <div className="skeleton-list" aria-hidden="true"><i /></div>}
          </div>

          {/* active calls */}
          <div className="card admin-dash__calls">
            <header className="card__head">
              <h2><VideoIcon width={18} height={18} /> Active Rooms</h2>
              {stats && <span className="admin-sys" title="System health">● Online · {fmtUptime(stats.uptimeSec)} · {stats.activeCalls.rooms} live call{stats.activeCalls.rooms !== 1 ? 's' : ''}</span>}
            </header>
            {stats && stats.activeRooms.length > 0 ? (
              <ul className="admin-activity">
                {stats.activeRooms.map((r: ActiveRoom) => (
                  <li key={r.roomId}>
                    <span className="admin-activity__icon admin-activity__icon--call"><VideoIcon width={14} height={14} /></span>
                    <span className="admin-activity__text">
                      <strong>{r.roomId}</strong>: {r.participants.length} participant{r.participants.length !== 1 ? 's' : ''}
                      <em>{r.participants.map((p) => p.name).join(', ')}</em>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="card__empty">No active calls right now.</p>
            )}
          </div>
        </div>
      </div>

      <section className="card admin-dash__requests" id="recruiter-requests" aria-labelledby="recruiter-requests-title">
        <header className="card__head">
          <div>
            <h2 id="recruiter-requests-title">Talent Partner applications</h2>
            <p>Approve an application to grant access to talent partner tools and job requirements.</p>
          </div>
          {recruiterRequests && <span className="pill">{recruiterRequests.length} pending</span>}
        </header>
        {recruiterRequests === null ? (
          <div className="skeleton-list" aria-hidden="true"><i /></div>
        ) : recruiterRequests.length === 0 ? (
          <p className="card__empty">No pending talent partner applications.</p>
        ) : (
          <ul className="admin-requests">
            {recruiterRequests.map((request) => {
              const application = request.recruiterApplication;
              if (!application) return null;
              return (
                <li key={request.id} className="admin-requests__item">
                  <div className="admin-requests__content">
                    <strong>{request.name}</strong>
                    <span>{request.email} · {application.company}</span>
                    {application.website && <a href={application.website} target="_blank" rel="noreferrer">{application.website}</a>}
                    <p>{application.reason}</p>
                    <small>Requested {new Date(application.requestedAt).toLocaleDateString()}</small>
                  </div>
                  <div className="admin-requests__actions">
                    <button className="btn btn--primary btn--small" onClick={() => void reviewRecruiterRequest(request, 'approved')}>Approve</button>
                    <button className="btn btn--secondary btn--small" onClick={() => void reviewRecruiterRequest(request, 'rejected')}>Reject</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ─ bottom row ─ */}
      <div className="admin-dash__bottom" id="audit">
        {/* activity log */}
        <div className="card admin-dash__log">
          <header className="card__head"><h2>Live Platform Activity &amp; Audit Stream</h2></header>
          {recentActivity.length > 0 ? (
            <ul className="admin-activity">
              {recentActivity.slice(0, 10).map((a, i) => (
                <li key={i}>
                  <span className={`admin-activity__icon admin-activity__icon--${a.icon}`}>
                    {a.icon === 'call' ? <VideoIcon width={14} height={14} /> : <UserIcon width={14} height={14} />}
                  </span>
                  <span className="admin-activity__text">{a.text}</span>
                  <time>{a.time}</time>
                </li>
              ))}
            </ul>
          ) : (
            <p className="card__empty">No recent activity.</p>
          )}
        </div>

      </div>

      {/* ─ platform intelligence ─ */}
      <div className="admin-intel">
        <RecruitersDirectory />
        <JobsByDomain stats={stats} />
      </div>

      {/* ─ jobs manager ─ */}
      <JobsManager />

      {/* ─ ads manager ─ */}
      <AdsManager />

      {showForm && <UserForm editing={editing} selfId={user?.id ?? ''} onClose={() => setShowForm(false)} onSaved={onSaved} />}
      </section>
    </div>
  );
}
