// Admin → Bulk Email. Compose: pick platform users by segment or upload / paste a
// list, choose a sender and template, personalise with {{name}} tags, preview as any
// recipient, send a test to yourself, then send. Campaigns: delivery, opens, clicks
// and unsubscribes per campaign and per recipient (live while sending).
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { BulkAudienceUser, BulkCampaign, BulkRecipient, BulkRecipientInput } from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import { confirmDialog } from '../ConfirmDialog';
import { ColCells, ColHead, ColumnsMenu, useColumns, type ColumnDef } from './columns';

const EMAIL_RX = /[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']{2,}/g;
const fmtNum = (n: number) => n.toLocaleString('en-US');
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
const when = (s?: string) => (s ? new Date(s).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–');

/** "asha.verma_22@x.com" → "Asha Verma" (same rule as the server). */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0].replace(/\+.*$/, '');
  const words = local.split(/[._-]+/).map((w) => w.replace(/\d+/g, '')).filter((w) => w.length > 1);
  return words.slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}
export function fillTags(text: string, r: { email: string; name?: string }): string {
  const name = r.name || nameFromEmail(r.email) || 'there';
  return text
    .replace(/\{\{\s*name\s*\}\}/gi, name)
    .replace(/\{\{\s*first_name\s*\}\}/gi, name.split(' ')[0])
    .replace(/\{\{\s*email\s*\}\}/gi, r.email);
}
/** CSV / TXT / pasted text → recipients. Header rows and junk lines are skipped. */
export function parseList(text: string): BulkRecipientInput[] {
  const out: BulkRecipientInput[] = [];
  for (const line of text.split(/\r?\n/)) {
    const emails = line.match(EMAIL_RX) ?? [];
    if (!emails.length) continue;
    if (emails.length > 1) { for (const e of emails) out.push({ email: e.toLowerCase(), name: nameFromEmail(e) }); continue; }
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, '')).filter(Boolean);
    const name = cells.find((c) => !c.includes('@') && /[a-z]/i.test(c)) ?? '';
    const email = emails[0]!.toLowerCase();
    out.push({ email, name: name || nameFromEmail(email) });
  }
  return out;
}

type Segment = { id: string; label: string; test: (u: BulkAudienceUser) => boolean };
const txt = (u: BulkAudienceUser) => `${u.headline} ${u.skills.join(' ')}`;
const SEGMENTS: Segment[] = [
  { id: 'all', label: 'All huddlex users', test: () => true },
  { id: 'seekers', label: 'Job seekers (members)', test: (u) => u.role === 'member' },
  { id: 'mentors', label: 'Mentors', test: (u) => u.mentor },
  { id: 'partners', label: 'Talent partners & recruiters', test: (u) => u.role === 'recruiter' },
  { id: 'dotnet', label: 'Job seekers: .NET', test: (u) => u.role === 'member' && /\.net|c#|asp\.net|dotnet/i.test(txt(u)) },
  { id: 'js', label: 'Job seekers: Angular · React · Node', test: (u) => u.role === 'member' && /angular|react|node|javascript|typescript|vue|next\.?js/i.test(txt(u)) },
  { id: 'python', label: 'Job seekers: Python', test: (u) => u.role === 'member' && /python|django|flask|fastapi/i.test(txt(u)) },
  { id: 'java', label: 'Job seekers: Java', test: (u) => u.role === 'member' && /\bjava\b|spring|kotlin/i.test(txt(u)) },
  { id: 'ai', label: 'Job seekers: AI / ML', test: (u) => u.role === 'member' && /\bai\b|machine learning|\bml\b|llm|data scien|deep learning|nlp|gen ?ai|pytorch|tensorflow/i.test(txt(u)) },
];

type Template = { id: string; label: string; hint: string; subject: string; body: string; ctaLabel: string; ctaPath: string };
const TEMPLATES: Template[] = [
  {
    id: 'role-alert', label: 'Role alert', hint: 'New jobs for job seekers',
    subject: 'New roles that match your skills, {{first_name}}',
    body: 'Hi {{name}},\n\nWe have added new roles on huddlex that match profiles like yours. You can apply with one CV in under a minute, and you can see the status of every application as recruiters move it forward.\n\nHave a look and apply to the ones that fit.\n\nThe huddlex team',
    ctaLabel: 'See open roles', ctaPath: '/jobs',
  },
  {
    id: 'recruiter', label: 'Recruiter outreach', hint: 'Companies & hiring teams',
    subject: '{{first_name}}, hiring engineers this quarter?',
    body: 'Hi {{name}},\n\nhuddlex helps teams hire IT talent: we source and screen candidates for permanent and contract roles, and share profiles that match your brief.\n\nTell us the roles you are hiring for and we will come back with next steps.\n\nThe huddlex sales team\nsales@huddlex.io',
    ctaLabel: 'Request talent', ctaPath: '/#contact',
  },
  {
    id: 'mock', label: 'Mock interview invite', hint: '1:1 practice with a mentor',
    subject: '{{first_name}}, practise with a 1:1 mock interview',
    body: 'Hi {{name}},\n\nPreparing for interviews? Book a 1:1 mock interview with a mentor from your domain on huddlex. You get a realistic round and honest feedback on what to improve.\n\nPick a slot that suits you.\n\nThe huddlex team',
    ctaLabel: 'Book a mock interview', ctaPath: '/mentors',
  },
  {
    id: 'mentor', label: 'Mentor & partner update', hint: 'Recruit or update mentors',
    subject: 'Mentor on huddlex, {{first_name}}',
    body: 'Hi {{name}},\n\nhuddlex mentors run 1:1 sessions and mock interviews for people in their domain, and we pay mentors based on their experience.\n\nOpen your mentor dashboard to add the slots you are free for.\n\nThe huddlex team',
    ctaLabel: 'Open mentor dashboard', ctaPath: '/mentors',
  },
  { id: 'blank', label: 'Blank', hint: 'Start from scratch', subject: '', body: 'Hi {{name}},\n\n', ctaLabel: '', ctaPath: '' },
];
const TAGS = ['{{name}}', '{{first_name}}', '{{email}}'];
const SAMPLE_CSV = 'name,email\nAsha Verma,asha.verma@example.com\nRavi Kumar,ravi.kumar@example.com\n';

function download(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}
const csvRow = (r: (string | number)[]) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');

function StatusPill({ s }: { s: BulkCampaign['status'] | BulkRecipient['status'] }) {
  const cls = s === 'done' || s === 'sent' ? 'good' : s === 'sending' || s === 'queued' ? 'recruiter' : s === 'failed' ? 'crit' : s === 'stopped' ? 'warn' : 'muted';
  const label = { sending: 'Sending', done: 'Done', stopped: 'Stopped', queued: 'Queued', sent: 'Sent', failed: 'Failed', skipped: 'Skipped' }[s];
  return <span className={`aa-pill aa-pill--${cls}`}>{label}</span>;
}

export function BulkMailPage() {
  const [tab, setTab] = useState<'compose' | 'campaigns'>('compose');
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <>
      <div className="aa-toolbar">
        <div className="aa-seg" role="tablist" aria-label="Bulk email">
          <button role="tab" aria-selected={tab === 'compose'} className={tab === 'compose' ? 'is-on' : ''} onClick={() => setTab('compose')} data-testid="bm-tab-compose">Compose</button>
          <button role="tab" aria-selected={tab === 'campaigns'} className={tab === 'campaigns' ? 'is-on' : ''} onClick={() => setTab('campaigns')} data-testid="bm-tab-campaigns">Campaigns & tracking</button>
        </div>
      </div>
      {tab === 'compose'
        ? <Compose onSent={(id) => { setOpenId(id); setTab('campaigns'); }} />
        : <Campaigns openId={openId} setOpenId={setOpenId} />}
    </>
  );
}

/* ================= COMPOSE ================= */
function Compose({ onSent }: { onSent: (id: string) => void }) {
  const { api } = useAuth();
  const [aud, setAud] = useState<{ users: BulkAudienceUser[]; senders: string[]; mailConfigured: boolean; perSec: number; maxRecipients: number } | null>(null);
  const [audErr, setAudErr] = useState('');
  useEffect(() => { api.bulkMailAudience().then(setAud).catch((e) => setAudErr(e?.message || 'Could not load users.')); }, [api]);

  // recipients
  const [source, setSource] = useState<'users' | 'upload'>('users');
  const [segment, setSegment] = useState('all');
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [uploaded, setUploaded] = useState<BulkRecipientInput[]>([]);
  const [paste, setPaste] = useState('');
  const [fileNote, setFileNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  // message
  const [from, setFrom] = useState('');
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('role-alert');
  const t0 = TEMPLATES[0];
  const [subject, setSubject] = useState(t0.subject);
  const [body, setBody] = useState(t0.body);
  const [ctaLabel, setCtaLabel] = useState(t0.ctaLabel);
  const [ctaUrl, setCtaUrl] = useState(`${location.origin}${t0.ctaPath}`);
  const [previewAs, setPreviewAs] = useState('');
  const [busy, setBusy] = useState<'' | 'test' | 'send'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (aud?.senders.length && !from) setFrom(aud.senders[0]); }, [aud, from]);

  const users = aud?.users ?? [];
  const seg = SEGMENTS.find((s) => s.id === segment) ?? SEGMENTS[0];
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return users.filter(seg.test).filter((u) => !needle || `${u.name} ${u.email} ${u.headline} ${u.skills.join(' ')}`.toLowerCase().includes(needle));
  }, [users, seg, q]);
  const segCount = (s: Segment) => users.filter(s.test).length;

  const recipients: BulkRecipientInput[] = useMemo(() => {
    const seen = new Set<string>();
    const out: BulkRecipientInput[] = [];
    for (const u of users) if (picked.has(u.id) && !seen.has(u.email)) { seen.add(u.email); out.push({ email: u.email, name: u.name, userId: u.id }); }
    for (const r of uploaded) if (!seen.has(r.email)) { seen.add(r.email); out.push(r); }
    return out;
  }, [users, picked, uploaded]);
  const preview = recipients.find((r) => r.email === previewAs) ?? recipients[0] ?? { email: 'asha.verma@example.com', name: 'Asha Verma' };

  const selectable = shown.filter((u) => !u.unsubscribed);
  const allShownOn = selectable.length > 0 && selectable.every((u) => picked.has(u.id));
  const toggleAll = () => setPicked((p) => {
    const n = new Set(p);
    for (const u of selectable) { if (allShownOn) n.delete(u.id); else n.add(u.id); }
    return n;
  });
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const addList = (list: BulkRecipientInput[], note: string) => {
    setUploaded((cur) => {
      const have = new Set(cur.map((r) => r.email));
      const add = list.filter((r) => !have.has(r.email) && (have.add(r.email), true));
      setFileNote(`${note}: ${add.length} added${list.length - add.length ? `, ${list.length - add.length} duplicates ignored` : ''}.`);
      return [...cur, ...add];
    });
  };
  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name) && !/text\//.test(f.type)) { setFileNote('Use a .csv or .txt file.'); return; }
    if (f.size > 2 * 1024 * 1024) { setFileNote('That file is over 2 MB.'); return; }
    const list = parseList(await f.text());
    if (!list.length) { setFileNote(`No email addresses found in ${f.name}.`); return; }
    addList(list, f.name);
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); void readFile(e.dataTransfer.files?.[0]); };

  const applyTemplate = (t: Template) => {
    setTemplate(t.id);
    setSubject(t.subject); setBody(t.body); setCtaLabel(t.ctaLabel);
    setCtaUrl(t.ctaPath ? `${location.origin}${t.ctaPath}` : '');
  };
  const insertTag = (tag: string, into: 'subject' | 'body') => {
    const el = into === 'body' ? bodyRef.current : subjectRef.current;
    const cur = into === 'body' ? body : subject;
    const set = into === 'body' ? setBody : setSubject;
    const a = el?.selectionStart ?? cur.length;
    const b = el?.selectionEnd ?? cur.length;
    set(cur.slice(0, a) + tag + cur.slice(b));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + tag.length, a + tag.length); });
  };

  const message = () => ({ name, template, from, subject, body, ctaLabel: ctaLabel.trim(), ctaUrl: ctaLabel.trim() ? ctaUrl.trim() : '' });
  const sendTest = async () => {
    setBusy('test'); setMsg(null);
    try { const r = await api.bulkMailTest(message()); setMsg({ ok: true, text: `Test sent to ${r.to}. Check your inbox (and spam).` }); }
    catch (e) { setMsg({ ok: false, text: (e as Error)?.message || 'Test failed.' }); }
    finally { setBusy(''); }
  };
  const sendAll = async () => {
    const ok = await confirmDialog({
      title: `Send to ${fmtNum(recipients.length)} ${recipients.length === 1 ? 'person' : 'people'}?`,
      message: <>“{fillTags(subject, preview)}” from {from}. Takes about {minutes} min. Emails can’t be unsent.</>,
      confirmLabel: 'Yes, send now',
    });
    if (!ok) return;
    setBusy('send'); setMsg(null);
    try {
      const r = await api.bulkMailSend({ ...message(), recipients });
      setPicked(new Set()); setUploaded([]); setFileNote('');
      onSent(r.campaign.id);
    } catch (e) { setMsg({ ok: false, text: (e as Error)?.message || 'Send failed.' }); }
    finally { setBusy(''); }
  };

  const over = aud ? recipients.length > aud.maxRecipients : false;
  const canSend = !!aud?.mailConfigured && recipients.length > 0 && !over && subject.trim().length > 1 && body.trim().length > 4 && !busy;
  const minutes = aud ? Math.max(1, Math.ceil(recipients.length / aud.perSec / 60)) : 1;

  return (
    <div className="bm-grid">
      {/* ---------- 1. recipients ---------- */}
      <section className="aa-card bm-card" aria-labelledby="bm-rec-title">
        <div className="bm-card__head">
          <h3 id="bm-rec-title"><span className="bm-step">1</span> Choose recipients</h3>
          <span className="aa-pill aa-pill--recruiter" data-testid="bm-recipient-count">{fmtNum(recipients.length)} selected</span>
        </div>
        {audErr && <div className="aa-msg">{audErr}</div>}
        <div className="aa-seg bm-source">
          <button className={source === 'users' ? 'is-on' : ''} onClick={() => setSource('users')} data-testid="bm-source-users">huddlex users</button>
          <button className={source === 'upload' ? 'is-on' : ''} onClick={() => setSource('upload')} data-testid="bm-source-upload">Upload / paste list{uploaded.length ? ` (${uploaded.length})` : ''}</button>
        </div>

        {source === 'users' ? (
          <>
            <div className="bm-row">
              <label className="aa-field" style={{ flex: '1 1 220px' }}>
                <span>Segment</span>
                <select value={segment} onChange={(e) => setSegment(e.target.value)} data-testid="bm-segment">
                  {SEGMENTS.map((s) => <option key={s.id} value={s.id}>{s.label} ({aud ? segCount(s) : '…'})</option>)}
                </select>
              </label>
              <label className="aa-field" style={{ flex: '1 1 180px' }}>
                <span>Search</span>
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or skill" data-testid="bm-user-search" />
              </label>
            </div>
            <div className="bm-listbar">
              <label className="aa-checkline"><input type="checkbox" checked={allShownOn} onChange={toggleAll} disabled={!selectable.length} data-testid="bm-select-all" /> Select all {fmtNum(selectable.length)} shown</label>
              <span className="aa-spacer" />
              {picked.size > 0 && <button className="aa-btn aa-btn--sm" onClick={() => setPicked(new Set())}>Clear ({picked.size})</button>}
            </div>
            <ul className="bm-list" data-testid="bm-user-list">
              {!aud && !audErr && <li className="aa-empty">Loading users…</li>}
              {aud && shown.length === 0 && <li className="aa-empty">Nobody in this segment.</li>}
              {shown.slice(0, 300).map((u) => (
                <li key={u.id}>
                  <label className={u.unsubscribed ? 'is-off' : ''}>
                    <input type="checkbox" checked={picked.has(u.id)} disabled={u.unsubscribed} onChange={() => toggle(u.id)} />
                    <span className="bm-who"><b>{u.name || nameFromEmail(u.email) || u.email}</b><small>{u.email}{u.headline ? ` · ${u.headline}` : ''}</small></span>
                    {u.unsubscribed ? <span className="aa-pill aa-pill--muted">Unsubscribed</span>
                      : u.mentor ? <span className="aa-pill aa-pill--good">Mentor</span>
                        : u.role === 'recruiter' ? <span className="aa-pill aa-pill--recruiter">Partner</span> : null}
                  </label>
                </li>
              ))}
              {shown.length > 300 && <li className="aa-empty">Showing 300 of {fmtNum(shown.length)}. "Select all" still picks all {fmtNum(selectable.length)}.</li>}
            </ul>
          </>
        ) : (
          <>
            <div className={`bm-drop`} onDragOver={(e) => e.preventDefault()} onDrop={onDrop} onClick={() => fileRef.current?.click()}
              role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }} data-testid="bm-drop">
              <strong>Drop a CSV or TXT file</strong>
              <span>or click to choose. One contact per line: <code>name,email</code> or just the email. Names are filled from the email when missing.</span>
              <input ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ''; }} data-testid="bm-file" />
            </div>
            <div className="bm-listbar">
              <button className="aa-btn aa-btn--sm" onClick={() => download('huddlex-bulk-email-sample.csv', SAMPLE_CSV)}>Download sample CSV</button>
              <span className="aa-spacer" />
              {uploaded.length > 0 && <button className="aa-btn aa-btn--sm" onClick={() => { setUploaded([]); setFileNote(''); }} data-testid="bm-clear-upload">Clear list</button>}
            </div>
            <label className="aa-field">
              <span>Or paste addresses</span>
              <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'asha.verma@example.com\nRavi Kumar, ravi@example.com'} data-testid="bm-paste" />
            </label>
            <div className="bm-listbar">
              <button className="aa-btn aa-btn--sm aa-btn--primary" disabled={!paste.trim()} data-testid="bm-paste-add"
                onClick={() => { const l = parseList(paste); if (l.length) { addList(l, 'Pasted'); setPaste(''); } else setFileNote('No email addresses found in the pasted text.'); }}>Add pasted</button>
              {fileNote && <span className="bm-note" data-testid="bm-file-note">{fileNote}</span>}
            </div>
            {uploaded.length > 0 && (
              <ul className="bm-list bm-list--edit" data-testid="bm-upload-list">
                {uploaded.slice(0, 300).map((r, i) => (
                  <li key={r.email}>
                    <input className="bm-name" value={r.name ?? ''} aria-label={`Name for ${r.email}`} placeholder="Name"
                      onChange={(e) => setUploaded((cur) => cur.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <span className="bm-email">{r.email}</span>
                    <button className="aa-iconbtn" aria-label={`Remove ${r.email}`} onClick={() => setUploaded((cur) => cur.filter((_, j) => j !== i))}>×</button>
                  </li>
                ))}
                {uploaded.length > 300 && <li className="aa-empty">…and {fmtNum(uploaded.length - 300)} more.</li>}
              </ul>
            )}
          </>
        )}
        {over && <div className="aa-msg" role="alert">One campaign can go to at most {fmtNum(aud!.maxRecipients)} people. Split the list.</div>}
      </section>

      {/* ---------- 2. message ---------- */}
      <section className="aa-card bm-card" aria-labelledby="bm-msg-title">
        <div className="bm-card__head"><h3 id="bm-msg-title"><span className="bm-step">2</span> Write the message</h3></div>
        <div className="bm-row">
          <label className="aa-field" style={{ flex: '1 1 220px' }}>
            <span>From</span>
            <select value={from} onChange={(e) => setFrom(e.target.value)} data-testid="bm-from">
              {(aud?.senders ?? []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="aa-field" style={{ flex: '1 1 200px' }}>
            <span>Campaign name (internal)</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. March React roles" maxLength={120} data-testid="bm-name" />
          </label>
        </div>
        <div className="aa-field"><span>Template</span></div>
        <div className="bm-templates" role="radiogroup" aria-label="Template">
          {TEMPLATES.map((t) => (
            <button key={t.id} role="radio" aria-checked={template === t.id} className={`bm-tpl${template === t.id ? ' is-on' : ''}`} onClick={() => applyTemplate(t)} data-testid={`bm-tpl-${t.id}`}>
              <b>{t.label}</b><small>{t.hint}</small>
            </button>
          ))}
        </div>
        <label className="aa-field">
          <span>Subject</span>
          <input ref={subjectRef} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Subject line" data-testid="bm-subject" />
        </label>
        <div className="bm-tags">Insert into subject: {TAGS.map((t) => <button key={t} className="aa-chip" onClick={() => insertTag(t, 'subject')}>+ {t}</button>)}</div>
        <label className="aa-field">
          <span>Message</span>
          <textarea ref={bodyRef} rows={9} value={body} onChange={(e) => setBody(e.target.value)} maxLength={20000} data-testid="bm-body" />
        </label>
        <div className="bm-tags">Insert into message: {TAGS.map((t) => <button key={t} className="aa-chip" onClick={() => insertTag(t, 'body')}>+ {t}</button>)}</div>
        <div className="bm-row">
          <label className="aa-field" style={{ flex: '1 1 160px' }}>
            <span>Button label (optional)</span>
            <input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} maxLength={60} placeholder="e.g. See open roles" data-testid="bm-cta-label" />
          </label>
          <label className="aa-field" style={{ flex: '2 1 240px' }}>
            <span>Button link</span>
            <input type="url" value={ctaUrl} onChange={(e) => setCtaUrl(e.target.value)} placeholder="https://huddlex.io/jobs" data-testid="bm-cta-url" />
          </label>
        </div>
      </section>

      {/* ---------- 3. preview & send ---------- */}
      <section className="aa-card bm-card bm-card--wide" aria-labelledby="bm-prev-title">
        <div className="bm-card__head">
          <h3 id="bm-prev-title"><span className="bm-step">3</span> Preview & send</h3>
          <label className="bm-previewas">Preview as
            <select value={preview.email} onChange={(e) => setPreviewAs(e.target.value)} data-testid="bm-preview-as" disabled={!recipients.length}>
              {recipients.length ? recipients.slice(0, 100).map((r) => <option key={r.email} value={r.email}>{r.name || r.email} · {r.email}</option>)
                : <option value={preview.email}>Sample: {preview.name}</option>}
            </select>
          </label>
        </div>
        <div className="bm-mail" data-testid="bm-preview">
          <div className="bm-mail__meta">
            <div><span>From</span> {from || '…'}</div>
            <div><span>To</span> {preview.name ? `${preview.name} <${preview.email}>` : preview.email}</div>
            <div><span>Subject</span> <b data-testid="bm-preview-subject">{fillTags(subject, preview) || '(no subject)'}</b></div>
          </div>
          <div className="bm-mail__body">
            <div className="bm-mail__logo">huddlex</div>
            {fillTags(body, preview).split(/\n{2,}/).map((p, i) => <p key={i}>{p.split('\n').map((l, j) => <span key={j}>{j > 0 && <br />}{l}</span>)}</p>)}
            {ctaLabel.trim() && ctaUrl.trim() && <a className="bm-mail__cta" href={ctaUrl} target="_blank" rel="noreferrer">{fillTags(ctaLabel, preview)}</a>}
            <div className="bm-mail__foot">huddlex.io · You're receiving this because you're on a huddlex list. <u>Unsubscribe</u></div>
          </div>
        </div>
        {!aud?.mailConfigured && aud && <div className="aa-msg" role="alert">Email isn't set up on this server (SMTP / SES settings in <code>server/.env</code>), so nothing can be sent yet.</div>}
        {msg && <div className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status" data-testid="bm-msg">{msg.text}</div>}
        <p className="bm-fine">Every email gets an unsubscribe link and a one-click unsubscribe header; people who unsubscribe are skipped automatically next time. Sending runs in the background at about {aud?.perSec ?? 5} emails a second.</p>
        <div className="aa-form__actions">
          <button className="aa-btn" onClick={() => void sendTest()} disabled={!aud?.mailConfigured || !!busy || subject.trim().length < 2 || body.trim().length < 5} data-testid="bm-send-test">{busy === 'test' ? 'Sending test…' : 'Send test to me'}</button>
          <button className="aa-btn aa-btn--primary" onClick={() => void sendAll()} disabled={!canSend} data-testid="bm-send">{busy === 'send' ? 'Starting…' : `Send to ${fmtNum(recipients.length)} ${recipients.length === 1 ? 'person' : 'people'}`}</button>
        </div>
      </section>
    </div>
  );
}

/* ================= CAMPAIGNS ================= */
function Campaigns({ openId, setOpenId }: { openId: string | null; setOpenId: (id: string | null) => void }) {
  const { api } = useAuth();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ campaigns: BulkCampaign[]; total: number; limit: number } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.bulkMailCampaigns(page).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e?.message || 'Could not load campaigns.')), [api, page]);
  useEffect(() => { void load(); }, [load]);
  const sending = data?.campaigns.some((c) => c.status === 'sending');
  useEffect(() => {
    if (!sending) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [sending, load]);
  const rows = data?.campaigns ?? [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const defs = useMemo<ColumnDef<BulkCampaign>[]>(() => [
    { id: 'name', label: 'Campaign', locked: true, render: (c) => <><strong>{c.name}</strong><div style={{ color: 'var(--aa-muted)', fontSize: 12 }}>{c.subject}</div></> },
    { id: 'status', label: 'Status', render: (c) => { const done = c.sent + c.failed + c.skipped; return <><StatusPill s={c.status} />{c.status === 'sending' && <div className="bm-bar" aria-label={`${done} of ${c.total}`}><i style={{ width: `${(done / Math.max(1, c.total)) * 100}%` }} /></div>}</>; } },
    { id: 'sent', label: 'Sent', render: (c) => <>{fmtNum(c.sent)}<small className="bm-of"> / {fmtNum(c.total)}</small></> },
    { id: 'failed', label: 'Failed', render: (c) => <span style={{ color: c.failed ? 'var(--aa-crit)' : undefined }}>{fmtNum(c.failed)}</span> },
    { id: 'skipped', label: 'Skipped', render: (c) => fmtNum(c.skipped) },
    { id: 'opened', label: 'Opened', render: (c) => <>{pct(c.opened, c.sent)}<small className="bm-of"> {fmtNum(c.opened)}</small></> },
    { id: 'clicked', label: 'Clicked', render: (c) => <>{pct(c.clicked, c.sent)}<small className="bm-of"> {fmtNum(c.clicked)}</small></> },
    { id: 'unsubs', label: 'Unsubs', render: (c) => fmtNum(c.unsubscribed) },
    { id: 'total', label: 'Recipients', default: false, render: (c) => fmtNum(c.total) },
    { id: 'started', label: 'Started', render: (c) => <span style={{ color: 'var(--aa-muted)', whiteSpace: 'nowrap' }}>{when(c.createdAt)}</span> },
    { id: 'details', label: '', locked: true, render: (c) => <button className="aa-btn aa-btn--sm" onClick={() => setOpenId(c.id)} data-testid="bm-campaign-open">Details</button> },
  ], [setOpenId]);
  const cols = useColumns('admin.bulkCampaigns', defs);
  return (
    <>
      <div className="aa-toolbar"><span className="aa-spacer" /><ColumnsMenu cols={cols} /></div>
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="bm-campaigns">
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {!data && !err && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {err && <tr><td colSpan={cols.visible.length} className="aa-empty">{err}</td></tr>}
              {data && rows.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">No campaigns yet. Write one in Compose.</td></tr>}
              {rows.map((c) => <tr key={c.id} data-testid="bm-campaign-row"><ColCells cols={cols} row={c} /></tr>)}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div className="aa-pager">
            <button className="aa-btn aa-btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="aa-pager__n">Page {page} of {pages}</span>
            <button className="aa-btn aa-btn--sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>
      <p className="bm-fine">Opens are counted when the email's images load, so they're approximate: some mail apps load images automatically (counting an open) and others block them (missing one). Clicks and unsubscribes are exact.</p>
      {openId && <CampaignDrawer id={openId} onClose={() => { setOpenId(null); void load(); }} onChange={() => void load()} />}
    </>
  );
}

function CampaignDrawer({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const { api } = useAuth();
  const [c, setC] = useState<BulkCampaign | null>(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState<'' | BulkRecipient['status'] | 'opened' | 'clicked'>('');
  const [stopping, setStopping] = useState(false);
  const load = useCallback(() => api.bulkMailCampaign(id).then((d) => setC(d.campaign)).catch((e) => setErr(e?.message || 'Could not load the campaign.')), [api, id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (c?.status !== 'sending') return;
    const t = setInterval(() => void load(), 2500);
    return () => clearInterval(t);
  }, [c?.status, load]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);

  const stop = async () => {
    if (!(await confirmDialog({ title: 'Stop sending?', message: 'Emails already sent stay sent; the rest of the list is not emailed. You can’t resume this campaign.', confirmLabel: 'Stop sending', cancelLabel: 'Keep sending', danger: true }))) return;
    setStopping(true);
    try { await api.bulkMailStop(id); await load(); onChange(); } finally { setStopping(false); }
  };
  const recips = c?.recipients ?? [];
  const list = recips.filter((r) => !filter || (filter === 'opened' ? (r.opens ?? 0) > 0 : filter === 'clicked' ? (r.clicks ?? 0) > 0 : r.status === filter));
  const exportCsv = () => {
    if (!c) return;
    const rows = [['Email', 'Name', 'Status', 'Error', 'Sent at', 'Opens', 'First open', 'Clicks', 'Last click', 'Unsubscribed'], ...recips.map((r) => [r.email, r.name, r.status, r.error ?? '', r.sentAt ?? '', r.opens ?? 0, r.firstOpenAt ?? '', r.clicks ?? 0, r.lastClickAt ?? '', r.unsubscribedAt ?? ''])];
    download(`huddlex-campaign-${c.id}.csv`, rows.map(csvRow).join('\n'));
  };
  const kpi = (label: string, val: string, sub?: string) => (
    <div className="bm-kpi" key={label}><span>{label}</span><b>{val}</b>{sub && <small>{sub}</small>}</div>
  );
  const done = c ? c.sent + c.failed + c.skipped : 0;
  return (
    <div className="aa-drawer" role="dialog" aria-modal="true" aria-label="Campaign details" data-testid="bm-drawer">
      <div className="aa-drawer__scrim" onClick={onClose} />
      <aside className="aa-drawer__panel bm-drawer">
        <header className="aa-drawer__head">
          <div className="aa-drawer__who">
            <div className="aa-drawer__name">{c?.name ?? 'Campaign'}</div>
            <div className="aa-drawer__mail">{c ? `${c.subject} · from ${c.from || 'default sender'} · ${when(c.createdAt)}${c.createdByName ? ` by ${c.createdByName}` : ''}` : ''}</div>
            {c && <StatusPill s={c.status} />}
          </div>
          <button className="aa-iconbtn" onClick={onClose} aria-label="Close" data-testid="bm-drawer-close">×</button>
        </header>
        <div className="aa-drawer__body">
          {err && <div className="aa-msg">{err}</div>}
          {!c && !err && <p className="aa-drawer__muted">Loading…</p>}
          {c && (
            <>
              {c.status === 'sending' && (
                <div>
                  <div className="bm-bar bm-bar--lg"><i style={{ width: `${(done / Math.max(1, c.total)) * 100}%` }} /></div>
                  <p className="aa-drawer__muted" style={{ marginTop: 6 }}>{fmtNum(done)} of {fmtNum(c.total)} processed. This page updates by itself.</p>
                </div>
              )}
              <div className="bm-kpis" data-testid="bm-kpis">
                {kpi('Recipients', fmtNum(c.total))}
                {kpi('Delivered', fmtNum(c.sent), pct(c.sent, c.total - c.skipped))}
                {kpi('Failed', fmtNum(c.failed))}
                {kpi('Skipped', fmtNum(c.skipped), 'unsubscribed')}
                {kpi('Opened', pct(c.opened, c.sent), `${fmtNum(c.opened)} people · ${fmtNum(c.opens)} opens`)}
                {kpi('Clicked', pct(c.clicked, c.sent), `${fmtNum(c.clicked)} people · ${fmtNum(c.clicks)} clicks`)}
                {kpi('Unsubscribed', fmtNum(c.unsubscribed))}
              </div>
              <div className="bm-listbar">
                <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} aria-label="Filter recipients" className="aa-status-select">
                  <option value="">All ({recips.length})</option>
                  <option value="sent">Sent</option><option value="failed">Failed</option><option value="skipped">Skipped</option><option value="queued">Queued</option>
                  <option value="opened">Opened</option><option value="clicked">Clicked</option>
                </select>
                <span className="aa-spacer" />
                <button className="aa-btn aa-btn--sm" onClick={exportCsv}>Export CSV</button>
                {c.status === 'sending' && <button className="aa-btn aa-btn--sm aa-btn--danger" onClick={() => void stop()} disabled={stopping} data-testid="bm-stop">{stopping ? 'Stopping…' : 'Stop sending'}</button>}
              </div>
              <div className="aa-table-wrap">
                <table data-testid="bm-recipients">
                  <thead><tr><th>Recipient</th><th>Status</th><th>Opens</th><th>Clicks</th></tr></thead>
                  <tbody>
                    {list.length === 0 && <tr><td colSpan={4} className="aa-empty">Nobody here.</td></tr>}
                    {list.slice(0, 500).map((r) => (
                      <tr key={r.email}>
                        <td><b>{r.name || r.email}</b><div style={{ fontSize: 12, color: 'var(--aa-muted)' }}>{r.email}</div>{r.error && <div style={{ fontSize: 11, color: 'var(--aa-crit)' }}>{r.error}</div>}</td>
                        <td><StatusPill s={r.status} />{r.unsubscribedAt && <div style={{ fontSize: 11, color: 'var(--aa-muted)' }}>unsubscribed</div>}</td>
                        <td title={r.firstOpenAt ? `First ${when(r.firstOpenAt)} · last ${when(r.lastOpenAt)}` : undefined}>{r.opens ?? 0}</td>
                        <td title={r.lastClickAt ? `Last ${when(r.lastClickAt)}` : undefined}>{r.clicks ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details className="bm-sent">
                <summary>Message that was sent</summary>
                <p style={{ whiteSpace: 'pre-wrap' }}>{c.body}</p>
                {c.ctaLabel && <p>Button: <b>{c.ctaLabel}</b> → {c.ctaUrl}</p>}
              </details>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
