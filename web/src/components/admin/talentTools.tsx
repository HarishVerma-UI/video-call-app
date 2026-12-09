// Talent partner tools shared by the Talent Center and the admin console:
//   confirmStatusChange   the popup shown before a status change: the email the candidate
//                         will get, an optional note ({{note}}), and a "Send email" switch
//   StatusTemplatesEditor edit the status emails (admin: everyone's default; partner: their own)
//   ApplyJobsModal        put one or more candidates forward for internal jobs
//   QueryBuilder          rules (field / operator / value), ALL or ANY, saved queries
import { MailAiAssistant } from './JobAiAssistant';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  APPLICATION_STATUSES,
  type ApiClient, type ApplicationStatus, type Job, type JobApplication, type SavedTalentQuery,
  type StatusEmailPreview, type StatusTemplate, type StatusTemplatesResponse, type TalentQuery, type TalentQueryField, type TalentRule,
} from '@vca/shared';
import { STATUS_LABEL, STATUS_OPTIONS, statusLabel } from '../../applicationStatus';
import { confirmDialog } from '../ConfirmDialog';

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/* ================= status change: preview + note + notify ================= */
interface StatusChoice { note: string; notify: boolean }

function StatusEmailBody({ api, app, status, out }: { api: ApiClient; app: JobApplication; status: ApplicationStatus; out: StatusChoice }) {
  const [note, setNote] = useState('');
  const [notify, setNotify] = useState(true);
  const [preview, setPreview] = useState<StatusEmailPreview | null | undefined>(undefined);
  const [err, setErr] = useState('');
  out.note = note;
  out.notify = notify && preview?.enabled !== false && !!preview?.to;
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.recruiterPreviewStatus(app.id, status, note)
        .then((r) => { if (live) { setPreview(r.email); setErr(''); } })
        .catch((e) => { if (live) { setPreview(null); setErr(errText(e, 'Couldn’t load the email preview.')); } });
    }, preview === undefined ? 0 : 350);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note, status, app.id]);
  const off = preview?.enabled === false;
  return (
    <div className="aa-stmail" data-testid="status-email">
      <label className="aa-field aa-field--wide">
        <span>Note for the candidate (optional)</span>
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} data-testid="status-note"
          placeholder={status === 'interview' ? 'e.g. Tuesday 10:30 IST on Google Meet. The link follows by email.' : 'Added to the email where the template says {{note}}'} />
      </label>
      <label className="aa-checkline">
        <input type="checkbox" className="aa-check" checked={notify && !off && !!preview?.to} disabled={off || !preview?.to}
          onChange={(e) => setNotify(e.target.checked)} data-testid="status-notify" />
        {off ? 'This status email is switched off in the templates' : !preview?.to && preview !== undefined ? 'No email address for this candidate' : <>Send this email to <b>{preview?.to ?? '…'}</b></>}
      </label>
      {err && <p className="aa-msg">{err}</p>}
      {preview === undefined ? <div className="aa-skeleton" style={{ height: 120 }} /> : preview && (
        <div className={`aa-stmail__card${notify && !off ? '' : ' is-off'}`} aria-label="Email preview">
          <div className="aa-stmail__meta"><span>From: huddlex (no-reply)</span>{preview.source !== 'default' && <span className="aa-pill aa-pill--muted">{preview.source === 'partner' ? 'Your template' : 'Admin template'}</span>}</div>
          <div className="aa-stmail__subj" data-testid="status-email-subject">{preview.subject}</div>
          <pre className="aa-stmail__text">{preview.text}</pre>
        </div>
      )}
    </div>
  );
}

/** Ask before changing a status. Resolves the note + notify choice, or null if cancelled. */
export async function confirmStatusChange(api: ApiClient, app: JobApplication, status: ApplicationStatus): Promise<StatusChoice | null> {
  const out: StatusChoice = { note: '', notify: true };
  const ok = await confirmDialog({
    title: `Mark ${app.userName} as “${statusLabel(status)}”?`,
    message: app.job ? <>{app.job.title} at {app.job.company} · now <b>{statusLabel(app.status)}</b></> : <>Now <b>{statusLabel(app.status)}</b></>,
    body: <StatusEmailBody api={api} app={app} status={status} out={out} />,
    confirmLabel: 'Change status',
    danger: status === 'rejected',
    wide: true,
  });
  return ok ? { ...out } : null;
}

/* ================= status email templates ================= */
const SAMPLE = { name: 'Priya Sharma', jobTitle: 'Senior React Developer', company: 'Acme', partnerName: 'Megha', note: 'Tuesday 10:30 IST on Google Meet.' };
function fillTags(text: string, status: ApplicationStatus, partnerName: string) {
  return text
    .replace(/\{\{\s*name\s*\}\}/gi, SAMPLE.name)
    .replace(/\{\{\s*first_name\s*\}\}/gi, SAMPLE.name.split(' ')[0]!)
    .replace(/\{\{\s*job_title\s*\}\}/gi, SAMPLE.jobTitle)
    .replace(/\{\{\s*company\s*\}\}/gi, SAMPLE.company)
    .replace(/\{\{\s*status\s*\}\}/gi, STATUS_LABEL[status])
    .replace(/\{\{\s*partner_name\s*\}\}/gi, partnerName || SAMPLE.partnerName)
    .replace(/\{\{\s*note\s*\}\}/gi, SAMPLE.note)
    .replace(/\n{3,}/g, '\n\n');
}

export function StatusTemplatesEditor({ api, scope, partnerName = '' }: { api: ApiClient; scope: 'admin' | 'recruiter'; partnerName?: string }) {
  const [data, setData] = useState<StatusTemplatesResponse | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [cur, setCur] = useState<ApplicationStatus>('viewed');
  const [draft, setDraft] = useState<StatusTemplate | null>(null);
  const [busy, setBusy] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.statusTemplates(scope).then(setData).catch((e) => setErr(errText(e, 'Couldn’t load the templates.')));
  }, [api, scope]);
  useEffect(() => { if (data) setDraft({ ...data.templates[cur] }); }, [data, cur]);
  useEffect(() => { setMsg(''); setErr(''); }, [cur]);

  if (err && !data) return <div className="aa-card"><p className="aa-msg">{err}</p></div>;
  if (!data || !draft) return <div className="aa-skeleton" />;
  const saved = data.templates[cur];
  const dirty = draft.enabled !== saved.enabled || draft.subject !== saved.subject || draft.body !== saved.body || draft.button !== saved.button;
  const set = (patch: Partial<StatusTemplate>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const insertTag = (tag: string) => {
    const el = bodyRef.current;
    if (!el) { set({ body: `${draft.body}${tag}` }); return; }
    const a = el.selectionStart ?? draft.body.length;
    const b = el.selectionEnd ?? a;
    set({ body: draft.body.slice(0, a) + tag + draft.body.slice(b) });
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length); });
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr(''); setMsg('');
    try { await fn(); } catch (e) { setErr(errText(e, 'Something went wrong.')); } finally { setBusy(false); }
  };
  const save = () => run(async () => {
    const who = scope === 'admin' ? 'every talent partner who hasn’t written their own version' : 'candidates on your jobs';
    if (!(await confirmDialog({ title: `Save the “${STATUS_LABEL[cur]}” email?`, message: `It is used from now on for ${who}.`, confirmLabel: 'Save template' }))) return;
    const r = await api.saveStatusTemplate(scope, cur, { enabled: draft.enabled, subject: draft.subject, body: draft.body, button: draft.button });
    setData({ ...data, templates: r.templates });
    setMsg('Saved.');
  });
  const reset = () => run(async () => {
    const back = scope === 'admin' ? 'the built-in text' : 'the admin’s version';
    if (!(await confirmDialog({ title: `Reset the “${STATUS_LABEL[cur]}” email?`, message: `Your changes are removed and it goes back to ${back}.`, confirmLabel: 'Reset', danger: true }))) return;
    const r = await api.resetStatusTemplate(scope, cur);
    setData({ ...data, templates: r.templates });
    setMsg('Reset.');
  });
  const test = () => run(async () => {
    const r = await api.testStatusTemplate(scope, { status: cur, subject: draft.subject, body: draft.body, button: draft.button });
    setMsg(`Test email sent to ${r.to}.`);
  });

  const editor = (
    <div className="aa-tpl" data-testid="status-templates">
      {!data.mailConfigured && <p className="aa-msg">Email isn’t set up on this server yet, so nothing is sent. You can still edit the templates.</p>}
      <p className="aa-form__hint">
        Candidates get these emails when their application moves. They come from the no-reply address, so candidates can’t reply.
        {scope === 'recruiter' ? ' Your versions are used for your jobs; anything you don’t change uses the admin’s version.' : ' Talent partners with permission can keep their own versions.'}
      </p>
      <div className="aa-tpl__grid">
        <nav className="aa-tpl__list" aria-label="Statuses">
          {APPLICATION_STATUSES.map((s) => (
            <button key={s} type="button" className={`aa-tpl__item${s === cur ? ' is-on' : ''}`} onClick={() => setCur(s)} data-testid={`tpl-${s}`}>
              <span>{STATUS_LABEL[s]}</span>
              <span className="aa-tpl__tags">
                {data.templates[s].custom && <span className="aa-pill aa-pill--recruiter">Edited</span>}
                {!data.templates[s].enabled && <span className="aa-pill aa-pill--muted">Off</span>}
              </span>
            </button>
          ))}
        </nav>
        <div className="aa-card aa-form">
          <div className="aa-tpl__top">
            <label className="aa-checkline">
              <input type="checkbox" className="aa-check" checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} data-testid="tpl-enabled" />
              Send this email when an application is marked <b>{STATUS_LABEL[cur]}</b>
            </label>
            {!aiOpen && <button type="button" className="aa-btn aa-btn--sm aa-btn--ai" onClick={() => setAiOpen(true)} data-testid="tpl-ai">✦ Write with AI</button>}
          </div>
          <label className="aa-field aa-field--wide"><span>Subject</span>
            <input value={draft.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={200} data-testid="tpl-subject" />
          </label>
          <label className="aa-field aa-field--wide"><span>Message</span>
            <textarea ref={bodyRef} rows={9} value={draft.body} onChange={(e) => set({ body: e.target.value })} maxLength={5000} data-testid="tpl-body" />
          </label>
          <div className="aa-chips" aria-label="Insert a tag">
            {data.tags.map((t) => <button key={t} type="button" className="aa-chip" onClick={() => insertTag(t)}>{t}</button>)}
          </div>
          <label className="aa-field"><span>Button text (opens their applications; empty = no button)</span>
            <input value={draft.button} onChange={(e) => set({ button: e.target.value })} maxLength={60} />
          </label>
          <div className="aa-stmail__card" aria-label="Preview">
            <div className="aa-stmail__meta"><span>Preview with sample data</span></div>
            <div className="aa-stmail__subj">{fillTags(draft.subject, cur, partnerName)}</div>
            <pre className="aa-stmail__text">{fillTags(draft.body, cur, partnerName)}{draft.button ? `\n\n[ ${draft.button} ]` : ''}{'\n\nThis is an automated message from a no-reply address.'}</pre>
          </div>
          {err && <p className="aa-msg" role="alert">{err}</p>}
          {msg && <p className="aa-msg aa-msg--ok" role="status">{msg}</p>}
          <div className="aa-form__actions">
            {saved.custom && <button type="button" className="aa-btn" disabled={busy} onClick={reset} data-testid="tpl-reset">Reset</button>}
            <button type="button" className="aa-btn" disabled={busy || !data.mailConfigured} onClick={test} title="Send this version to yourself">Send me a test</button>
            <button type="button" className="aa-btn aa-btn--primary" disabled={busy || !dirty} onClick={save} data-testid="tpl-save">{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </div>
  );
  if (!aiOpen) return editor;
  return (
    <MailAiAssistant key={cur} api={api} status={STATUS_LABEL[cur]} draft={{ subject: draft.subject, body: draft.body, button: draft.button }}
      onDraft={(d) => set({ subject: d.subject, body: d.body, button: d.button })} onClose={() => setAiOpen(false)}>
      {editor}
    </MailAiAssistant>
  );
}

/* ================= put candidates forward for jobs ================= */
export function ApplyJobsModal({ api, candidates, onClose, onDone }: {
  api: ApiClient;
  candidates: { id: string; name: string }[];
  onClose: () => void;
  onDone?: (summary: string) => void;
}) {
  const [q, setQ] = useState('');
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [picked, setPicked] = useState<Map<string, Job>>(new Map());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      api.recruiterOpenJobs(q).then((r) => { if (live) setJobs(r.jobs); }).catch((e) => { if (live) { setJobs([]); setErr(errText(e, 'Couldn’t load jobs.')); } });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [api, q]);
  useEffect(() => {
    boxRef.current?.querySelector<HTMLInputElement>('input')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-testid="confirm-dialog"]')) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggle = (j: Job) => setPicked((cur) => {
    const next = new Map(cur);
    if (next.has(j.id)) next.delete(j.id);
    else if (next.size < 10) next.set(j.id, j);
    return next;
  });
  const who = candidates.length === 1 ? candidates[0]!.name : `${candidates.length} candidates`;
  const submit = async () => {
    if (!picked.size || busy) return;
    const titles = [...picked.values()].map((j) => `${j.title} (${j.company})`);
    if (!(await confirmDialog({
      title: `Put ${who} forward for ${picked.size} job${picked.size === 1 ? '' : 's'}?`,
      message: <>An application is made for each job with their profile CV, marked “added by you”. {candidates.length === 1 ? 'They get' : 'Each gets'} the “Applied” email.<ul className="aa-cfm-list">{titles.map((t) => <li key={t}>{t}</li>)}</ul></>,
      confirmLabel: 'Put forward',
    }))) return;
    setBusy(true); setErr('');
    let applied = 0;
    let already = 0;
    let other = 0;
    const failed: string[] = [];
    for (const c of candidates) {
      try {
        const r = await api.recruiterApplyCandidate(c.id, [...picked.keys()], note);
        applied += r.applied.length;
        already += r.skipped.filter((s) => s.reason === 'already').length;
        other += r.skipped.filter((s) => s.reason !== 'already').length;
      } catch (e) { failed.push(`${c.name}: ${errText(e, 'failed')}`); }
    }
    const parts = [`${applied} application${applied === 1 ? '' : 's'} made`];
    if (already) parts.push(`${already} skipped (already applied)`);
    if (other) parts.push(`${other} skipped (job closed or applies on the company site)`);
    const summary = parts.join(', ') + '.';
    setResult(summary);
    if (failed.length) setErr(failed.join(' · '));
    setBusy(false);
    onDone?.(summary);
  };

  return (
    <div className="cfm" data-testid="apply-jobs">
      <div className="cfm__scrim" onClick={onClose} />
      <div ref={boxRef} className="cfm__box cfm__box--wide" role="dialog" aria-modal="true" aria-label={`Put ${who} forward for jobs`}>
        <h2 className="cfm__title">Put {who} forward for jobs</h2>
        {result ? (
          <>
            <p className="aa-msg aa-msg--ok" role="status" data-testid="apply-jobs-result">{result}</p>
            {err && <p className="aa-msg">{err}</p>}
            <div className="cfm__actions"><button type="button" className="cfm__btn cfm__btn--primary" onClick={onClose}>Done</button></div>
          </>
        ) : (
          <>
            <div className="cfm__msg">Pick up to 10 live jobs on huddlex (any talent partner’s). Jobs that apply on the company’s own site aren’t listed.</div>
            <div className="aa-search" style={{ marginTop: 10 }}>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search jobs by title or company…" aria-label="Search jobs" data-testid="apply-jobs-q" />
            </div>
            <ul className="aa-jobpick" aria-label="Jobs">
              {jobs === null && <li className="aa-empty">Loading…</li>}
              {jobs?.length === 0 && <li className="aa-empty">No live jobs match.</li>}
              {jobs?.map((j) => (
                <li key={j.id}>
                  <label>
                    <input type="checkbox" className="aa-check" checked={picked.has(j.id)} disabled={!picked.has(j.id) && picked.size >= 10} onChange={() => toggle(j)} data-testid="apply-job-option" />
                    <span><b>{j.title}</b><small>{j.company}{j.country ? ` · ${j.country}` : ''}{j.remote ? ' · Remote' : ''}</small></span>
                  </label>
                </li>
              ))}
            </ul>
            <label className="aa-field aa-field--wide"><span>Note on the application (optional, the hiring team sees it)</span>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Why they fit" />
            </label>
            {err && <p className="aa-msg" role="alert">{err}</p>}
            <div className="cfm__actions">
              <button type="button" className="cfm__btn" onClick={onClose}>Cancel</button>
              <button type="button" className="cfm__btn cfm__btn--primary" disabled={!picked.size || busy} onClick={submit} data-testid="apply-jobs-submit">
                {busy ? 'Applying…' : `Put forward${picked.size ? ` for ${picked.size}` : ''}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ================= query builder ================= */
type Kind = 'list' | 'number' | 'text' | 'bool' | 'status';
export const QUERY_FIELDS: Record<TalentQueryField, { label: string; kind: Kind; ops: [string, string][]; placeholder?: string; unit?: string }> = {
  skills: { label: 'Skills', kind: 'list', ops: [['any', 'has any of'], ['all', 'has all of'], ['none', 'has none of']], placeholder: 'React, Node, AWS' },
  experience: { label: 'Experience', kind: 'number', ops: [['gte', 'at least'], ['lte', 'at most']], unit: 'years' },
  readiness: { label: 'Readiness', kind: 'number', ops: [['gte', 'at least']], unit: '%' },
  location: { label: 'Location', kind: 'list', ops: [['contains', 'is in'], ['not_contains', 'is not in']], placeholder: 'Bengaluru, Pune' },
  headline: { label: 'Headline / role', kind: 'list', ops: [['contains', 'contains'], ['not_contains', 'does not contain']], placeholder: 'Senior, Lead' },
  text: { label: 'Anywhere', kind: 'text', ops: [['contains', 'contains']], placeholder: 'name, email, bio, skill…' },
  has_cv: { label: 'Has a CV', kind: 'bool', ops: [['is', 'is']] },
  mentor: { label: 'Is a mentor', kind: 'bool', ops: [['is', 'is']] },
  joined: { label: 'Joined', kind: 'number', ops: [['within_days', 'in the last']], unit: 'days' },
  app_status: { label: 'Status on my jobs', kind: 'status', ops: [['is', 'is']] },
};
const FIELD_ORDER = Object.keys(QUERY_FIELDS) as TalentQueryField[];
export const newRule = (field: TalentQueryField = 'skills'): TalentRule => {
  const f = QUERY_FIELDS[field];
  return { field, op: f.ops[0]![0], value: f.kind === 'bool' ? true : f.kind === 'status' ? 'shortlisted' : f.kind === 'number' ? (field === 'readiness' ? 70 : field === 'joined' ? 30 : 3) : '' };
};
/** "Skills has any of React, Node AND Experience at least 3 years" */
export function describeQuery(q: TalentQuery): string {
  return q.rules.filter((r) => r.value !== '' && r.value != null).map((r) => {
    const f = QUERY_FIELDS[r.field];
    const op = f.ops.find(([v]) => v === r.op)?.[1] ?? r.op;
    const v = f.kind === 'bool' ? (r.value === true || r.value === 'true' ? 'yes' : 'no') : f.kind === 'status' ? statusLabel(String(r.value)) : `${r.value}${f.unit ? ` ${f.unit}` : ''}`;
    return `${f.label} ${op} ${v}`;
  }).join(q.match === 'any' ? ' OR ' : ' AND ');
}

export function QueryBuilder({ api, value, onChange, onRun, running }: {
  api: ApiClient;
  value: TalentQuery;
  onChange: (q: TalentQuery) => void;
  onRun: () => void;
  running?: boolean;
}) {
  const [saved, setSaved] = useState<SavedTalentQuery[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { api.talentQueries().then((r) => setSaved(r.queries)).catch(() => {}); }, [api]);
  const setRule = (i: number, patch: Partial<TalentRule>) => onChange({ ...value, rules: value.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const save = async () => {
    if (!naming?.trim()) return;
    try {
      const { query } = await api.saveTalentQuery({ ...value, name: naming.trim() });
      setSaved((s) => [query, ...s]);
      setNaming(null);
      setMsg(`Saved “${query.name}”.`);
    } catch (e) { setMsg(errText(e, 'Couldn’t save the query.')); }
  };
  const del = async (q: SavedTalentQuery) => {
    if (!(await confirmDialog({ title: `Delete the saved query “${q.name}”?`, message: describeQuery(q), danger: true }))) return;
    await api.deleteTalentQuery(q.id).catch(() => {});
    setSaved((s) => s.filter((x) => x.id !== q.id));
  };

  return (
    <div className="aa-card aa-qb" data-testid="query-builder">
      <div className="aa-card__head">
        <div><h3>Query builder</h3><span className="aa-sub">Searches every job seeker on huddlex, not just one page</span></div>
        {saved.length > 0 && (
          <label className="aa-filter" aria-label="Saved queries">
            <select value="" onChange={(e) => { const q = saved.find((x) => x.id === e.target.value); if (q) { onChange({ rules: q.rules, match: q.match, sort: q.sort }); setMsg(`Loaded “${q.name}”.`); } }} data-testid="qb-saved">
              <option value="">Saved queries ({saved.length})</option>
              {saved.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="aa-qb__match">
        Show people who match
        <div className="aa-seg" role="radiogroup" aria-label="Match">
          <button type="button" className={value.match !== 'any' ? 'is-on' : ''} onClick={() => onChange({ ...value, match: 'all' })} aria-pressed={value.match !== 'any'}>ALL rules</button>
          <button type="button" className={value.match === 'any' ? 'is-on' : ''} onClick={() => onChange({ ...value, match: 'any' })} aria-pressed={value.match === 'any'} data-testid="qb-any">ANY rule</button>
        </div>
      </div>
      <ol className="aa-qb__rules">
        {value.rules.map((r, i) => {
          const f = QUERY_FIELDS[r.field];
          return (
            <li key={i} className="aa-qb__rule" data-testid="qb-rule">
              <span className={`aa-qb__join${i === 0 ? ' aa-qb__join--first' : ''}`}>{i === 0 ? 'Where' : value.match === 'any' ? 'OR' : 'AND'}</span>
              <select aria-label="Field" value={r.field} onChange={(e) => setRule(i, newRule(e.target.value as TalentQueryField))} data-testid="qb-field">
                {FIELD_ORDER.map((k) => <option key={k} value={k}>{QUERY_FIELDS[k].label}</option>)}
              </select>
              {f.ops.length > 1
                ? <select aria-label="Operator" value={r.op} onChange={(e) => setRule(i, { op: e.target.value })} data-testid="qb-op">{f.ops.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                : <span className="aa-qb__op">{f.ops[0]![1]}</span>}
              {f.kind === 'bool' ? (
                <select aria-label="Value" value={String(r.value)} onChange={(e) => setRule(i, { value: e.target.value === 'true' })}><option value="true">yes</option><option value="false">no</option></select>
              ) : f.kind === 'status' ? (
                <select aria-label="Value" value={String(r.value)} onChange={(e) => setRule(i, { value: e.target.value })}>{STATUS_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              ) : f.kind === 'number' ? (
                <span className="aa-qb__num"><input aria-label="Value" type="number" min={0} value={String(r.value)} onChange={(e) => setRule(i, { value: e.target.value === '' ? '' : Number(e.target.value) })} data-testid="qb-value" />{f.unit && <span>{f.unit}</span>}</span>
              ) : (
                <input aria-label="Value" value={String(r.value)} placeholder={f.placeholder} onChange={(e) => setRule(i, { value: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') onRun(); }} data-testid="qb-value" />
              )}
              <button type="button" className="aa-iconbtn aa-qb__del" aria-label="Remove rule" title="Remove rule" onClick={() => onChange({ ...value, rules: value.rules.filter((_, j) => j !== i) })}><QbIc d={QB_ICON.x} /></button>
            </li>
          );
        })}
      </ol>
      <div className="aa-qb__actions">
        <button type="button" className="aa-btn aa-btn--sm" disabled={value.rules.length >= 12} onClick={() => onChange({ ...value, rules: [...value.rules, newRule()] })} data-testid="qb-add"><QbIc d={QB_ICON.plus} />Add rule</button>
        <label className="aa-filter" aria-label="Sort by">
          <select value={value.sort ?? 'readiness'} onChange={(e) => onChange({ ...value, sort: e.target.value as TalentQuery['sort'] })}>
            <option value="readiness">Most ready first</option>
            <option value="experience">Most experience first</option>
            <option value="newest">Newest members first</option>
          </select>
        </label>
        <span className="aa-spacer" />
        {naming === null
          ? <button type="button" className="aa-btn aa-btn--sm" disabled={!value.rules.length} onClick={() => { setNaming(''); setMsg(''); }} data-testid="qb-save"><QbIc d={QB_ICON.save} />Save query</button>
          : (
            <span className="aa-qb__name">
              <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Name, e.g. Senior React in Pune" maxLength={80} onKeyDown={(e) => { if (e.key === 'Enter') void save(); if (e.key === 'Escape') setNaming(null); }} data-testid="qb-name" />
              <button type="button" className="aa-btn aa-btn--sm aa-btn--primary" disabled={naming.trim().length < 2} onClick={save} data-testid="qb-save-ok">Save</button>
              <button type="button" className="aa-btn aa-btn--sm" onClick={() => setNaming(null)}>Cancel</button>
            </span>
          )}
        <button type="button" className="aa-btn aa-btn--sm aa-btn--primary" onClick={onRun} disabled={running} data-testid="qb-run"><QbIc d={QB_ICON.search} />{running ? 'Searching…' : 'Search'}</button>
      </div>
      {msg && <p className="aa-note" role="status">{msg}</p>}
      {saved.length > 0 && (
        <details className="aa-qb__saved">
          <summary>Manage saved queries</summary>
          <ul>{saved.map((q) => <li key={q.id}><b>{q.name}</b> <span className="aa-note">{describeQuery(q)}</span> <button type="button" className="aa-iconbtn aa-iconbtn--danger" aria-label={`Delete ${q.name}`} title="Delete" onClick={() => void del(q)}><QbIc d={QB_ICON.trash} /></button></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Line icons for the query builder (same size and stroke everywhere, so they line up). */
const QB_ICON = {
  plus: 'M12 5v14M5 12h14',
  x: 'M18 6 6 18M6 6l12 12',
  save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z|M17 21v-8H7v8|M7 3v5h8',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z|M21 21l-4.35-4.35',
  trash: 'M3 6h18|M8 6V4h8v2|M19 6l-1 14H6L5 6',
};
function QbIc({ d }: { d: string }) {
  return <svg className="aa-qb__ic" width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d.split('|').map((p) => <path key={p} d={p} />)}</svg>;
}

/** A short "Ask an admin to turn on …" note for a locked feature. */
export function Locked({ what, children }: { what: string; children?: ReactNode }) {
  return (
    <div className="aa-locked" data-testid="feature-locked">
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3" /></svg>
      <span>Ask an admin to turn on <b>{what}</b> for your account.{children}</span>
    </div>
  );
}
