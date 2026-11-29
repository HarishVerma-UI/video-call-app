// Resume studio screens built on masterCV: the status bar, the Career Dashboard
// (CV upload + optical laser scan, Live Skill & ATS Analyzer, toolkit) and
// My Profile & Sync.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { cvErrorText } from '../../profile/ProfileContext';
import { atsTone } from './ats';
import { PERSONAS, READY_GATE, SCAN_STAGES, useMasterCv } from './MasterCv';

export type StudioSection = 'dashboard' | 'builder' | 'cv' | 'editor' | 'role' | 'expert' | 'experts' | 'mock' | 'sync';

export const P = {
  upload: 'M12 16V4|M7 9l5-5 5 5|M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6',
  check: 'M20 6 9 17l-5-5',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
  x: 'M18 6 6 18M6 6l12 12',
  plus: 'M12 5v14M5 12h14',
  cv: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6M9 13h6M9 17h4',
  wand: 'M15 4V2M15 10V8M12.5 6.5h-2M19.5 6.5h-2|M5 19l9-9|M17 13l4 4-2 2-4-4z',
  expert: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2|M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8|M20 8v6M23 11h-6',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z|M5 11a7 7 0 0 0 14 0M12 18v4',
  sync: 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5|M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5',
};
export const I = ({ d, size = 16 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d.split('|').map((p, i) => <path key={i} d={p} />)}</svg>
);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');

/* ================= status bar (top) ================= */
export function StudioStatus({ go }: { go: (s: StudioSection) => void }) {
  const { meta, ats, readiness, ready } = useMasterCv();
  return (
    <div className="st-status" data-testid="studio-status">
      <button className={`st-chip${meta.hasUploadedCV ? ' is-ok' : ''}`} onClick={() => go('sync')} title="Active CV">
        <I d={P.file} size={14} />
        <span className="st-chip__text">{meta.fileName || 'No CV file'}</span>
        {meta.dirty && <em className="st-dot" title="Unsaved changes">Unsaved</em>}
      </button>
      <span className={`st-badge st-badge--${atsTone(ats.score)}`} data-testid="status-ats" title="Live ATS score">ATS <b>{ats.score}</b></span>
      <span className={`st-badge st-badge--${ready ? 'good' : readiness >= 50 ? 'warn' : 'crit'}`} data-testid="status-ready" title={`Job readiness: apply needs ${READY_GATE}% and a CV file`}>
        Ready <b>{readiness}%</b><small>/ {READY_GATE}%</small>
      </span>
    </div>
  );
}

/* ================= upload + optical laser scan ================= */
type ScanState = { kind: 'file' | 'sample'; label: string; stage: number; pct: number; done: boolean; error: string; note: string };
const STAGE_MS = 650;

export function useScanRunner() {
  const { uploadCv, loadSample } = useMasterCv();
  const [scan, setScan] = useState<ScanState | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  /** Animate the 4 stages; the last stage only completes when `work` finishes. */
  const run = (kind: ScanState['kind'], label: string, work: () => Promise<string>) => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setScan({ kind, label, stage: 0, pct: 3, done: false, error: '', note: '' });
    for (let i = 1; i < SCAN_STAGES.length; i++) {
      timers.current.push(window.setTimeout(() => setScan((s) => (s && !s.done && !s.error ? { ...s, stage: Math.max(s.stage, i), pct: Math.max(s.pct, i * 25) } : s)), i * STAGE_MS));
    }
    const minTime = new Promise((r) => { timers.current.push(window.setTimeout(r, SCAN_STAGES.length * STAGE_MS)); });
    Promise.all([work(), minTime])
      .then(([note]) => setScan((s) => (s ? { ...s, stage: SCAN_STAGES.length, pct: 100, done: true, note } : s)))
      .catch((e) => setScan((s) => (s ? { ...s, error: cvErrorText(e) } : s)));
  };
  const scanFile = (file: File) => run('file', file.name, async () => {
    const { filled, lowConfidence } = await uploadCv(file);
    if (lowConfidence) return 'File saved, but we couldn’t read the text inside it (it may be a scanned or image PDF). Paste your CV text into the box, or upload a Word / text version.';
    return filled.length ? `Saved to your profile, filled ${filled.join(', ')} from your CV.` : 'Saved to your profile. Jobs and applications now use this CV.';
  });
  const scanSample = (id: string) => {
    const p = PERSONAS.find((x) => x.id === id);
    // A sample has nothing to upload: it lands in masterCV as the "Syncing" stage runs.
    if (p) run('sample', `Sample · ${p.label}`, async () => {
      await new Promise((r) => { timers.current.push(window.setTimeout(r, (SCAN_STAGES.length - 1) * STAGE_MS + 250)); });
      loadSample(id);
      return 'Sample loaded into the studio, not saved to your profile.';
    });
  };
  return { scan, setScan, scanFile, scanSample };
}

export function ScanPanel({ scan, onClose }: { scan: ScanState; onClose: () => void }) {
  return (
    <div className={`st-scan${scan.done ? ' is-done' : ''}${scan.error ? ' is-error' : ''}`} data-testid="cv-scan" role="status" aria-live="polite">
      <div className="st-scan__doc" aria-hidden="true">
        <i /><i /><i /><i /><i /><i /><i />
        {!scan.done && !scan.error && <span className="st-scan__laser" />}
      </div>
      <div className="st-scan__body">
        <div className="st-scan__head">
          <strong>{scan.error ? 'Scan failed' : scan.done ? 'Scan complete' : 'Optical CV scan'}</strong>
          <span className="st-scan__pct" data-testid="scan-pct">{scan.error ? '-' : `${scan.pct}%`}</span>
        </div>
        <span className="st-scan__file">{scan.label}</span>
        <div className="st-scan__bar"><span style={{ width: `${scan.error ? 100 : scan.pct}%` }} /></div>
        <ol className="st-scan__steps">
          {SCAN_STAGES.map((label, i) => {
            const state = scan.error && i === scan.stage ? 'err' : i < scan.stage || scan.done ? 'done' : i === scan.stage ? 'on' : '';
            return <li key={label} className={state ? `is-${state}` : ''}><span className="st-step__ic">{state === 'done' ? <I d={P.check} size={12} /> : state === 'err' ? '!' : i + 1}</span>{label}</li>;
          })}
        </ol>
        {(scan.done || scan.error) && (
          <div className="st-scan__foot">
            <p className={scan.error ? 'st-err' : ''}>{scan.error || scan.note}</p>
            <button className="aa-btn aa-btn--sm" onClick={onClose}>{scan.error ? 'Try again' : 'Done'}</button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ================= Live Skill & ATS Analyzer ================= */
export function ScoreRing({ score, size = 112 }: { score: number; size?: number }) {
  const r = size / 2 - 9;
  const c = 2 * Math.PI * r;
  return (
    <div className={`st-ring st-ring--${atsTone(score)}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="st-ring__track" />
        <circle cx={size / 2} cy={size / 2} r={r} className="st-ring__val" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} />
      </svg>
      <div className="st-ring__label"><b data-testid="ats-score">{score}</b><span>ATS score</span></div>
    </div>
  );
}

export function SkillEditor({ compact = false }: { compact?: boolean }) {
  const { cv, setCv } = useMasterCv();
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    setCv((c) => {
      const have = new Set(c.skills.map((s) => s.toLowerCase()));
      return { ...c, skills: [...c.skills, ...names.filter((n) => !have.has(n.toLowerCase()))] };
    });
    setDraft('');
  };
  const remove = (s: string) => setCv((c) => ({ ...c, skills: c.skills.filter((x) => x !== s) }));
  const submit = (e: FormEvent) => { e.preventDefault(); add(draft); };
  return (
    <div className={`st-skills${compact ? ' st-skills--compact' : ''}`}>
      <div className="st-chips" data-testid="skill-chips">
        {cv.skills.length === 0 && <span className="st-muted">No skills yet, add a few below.</span>}
        {cv.skills.map((s) => (
          <span key={s} className="st-chip-skill">{s}<button onClick={() => remove(s)} aria-label={`Remove ${s}`}><I d={P.x} size={11} /></button></span>
        ))}
      </div>
      <form className="st-skill-add" onSubmit={submit}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a skill (comma-separate several)" aria-label="Add a skill" data-testid="skill-input" />
        <button className="aa-btn aa-btn--sm aa-btn--primary" type="submit" disabled={!draft.trim()}><I d={P.plus} size={13} /> Add</button>
      </form>
    </div>
  );
}

export { StudioDashboard } from './JdMatcher';

/* ================= MY PROFILE & SYNC ================= */
function Row({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}><span>{label}</span>{children}</label>;
}
export function ProfileSyncPage({ go }: { go: (s: StudioSection) => void }) {
  const { cv, meta, setCv, saveToProfile, pullFromProfile, readiness, ats } = useMasterCv();
  const { scan, setScan, scanFile } = useScanRunner();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'save' | 'pull'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: 'name' | 'title' | 'email' | 'phone' | 'location' | 'summary', v: string) => setCv((c) => ({ ...c, [k]: v }));

  const save = async () => {
    setBusy('save'); setMsg(null);
    try { await saveToProfile(); setMsg({ ok: true, text: 'Saved. Your profile, Jobs, applications and every Resume tool now use this CV.' }); }
    catch (e) { setMsg({ ok: false, text: cvErrorText(e) }); }
    finally { setBusy(''); }
  };
  const pull = async () => {
    if (meta.dirty && !confirm('Discard your unsaved changes and reload your saved profile?')) return;
    setBusy('pull'); setMsg(null);
    try { await pullFromProfile(); setMsg({ ok: true, text: 'Reloaded from your saved profile.' }); }
    catch (e) { setMsg({ ok: false, text: cvErrorText(e) }); }
    finally { setBusy(''); }
  };

  return (
    <div className="st-sync">
      <div className="st-sync__main">
        <section className="aa-card aa-form st-card">
          <div className="st-card__head"><div><h3>Profile details</h3><p>These fields are your CV everywhere in Huddle.</p></div></div>
          <div className="aa-form__grid">
            <Row label="Name on CV"><input value={cv.name} onChange={(e) => set('name', e.target.value)} data-testid="sync-name" /></Row>
            <Row label="Headline / target role"><input value={cv.title} onChange={(e) => set('title', e.target.value)} data-testid="sync-title" /></Row>
            <Row label="Email on CV"><input type="email" value={cv.email} onChange={(e) => set('email', e.target.value)} /></Row>
            <Row label="Mobile"><input value={cv.phone} onChange={(e) => set('phone', e.target.value)} /></Row>
            <Row label="Location"><input value={cv.location} onChange={(e) => set('location', e.target.value)} /></Row>
          </div>
          <Row label="Professional summary" wide><textarea rows={4} value={cv.summary} onChange={(e) => set('summary', e.target.value)} data-testid="sync-summary" /></Row>
          <p className="st-muted">Name and email on CV are used in downloads and public links but aren’t saved to your profile, after a reload they show your account name and email (change those in Huddle Settings). Everything else here is saved by “Save &amp; sync”.</p>
        </section>
        <section className="aa-card st-card">
          <div className="st-card__head"><div><h3>Skills</h3><p>ATS score {ats.score}, updates as you edit.</p></div></div>
          <SkillEditor />
        </section>
        <section className="aa-card st-card">
          <div className="st-card__head">
            <div><h3>Experience &amp; education</h3><p>{cv.experience.length} role{cv.experience.length === 1 ? '' : 's'} · {cv.education.length} qualification{cv.education.length === 1 ? '' : 's'}</p></div>
            <button className="aa-btn aa-btn--sm" onClick={() => go('editor')}>Edit in New CV</button>
          </div>
          <ul className="st-facts">
            {cv.experience.map((e, i) => <li key={`e${i}`}><span>{[e.start, e.end].filter(Boolean).join(' – ') || 'Role'}</span><b>{e.title}{e.company ? ` · ${e.company}` : ''}</b></li>)}
            {cv.education.map((e, i) => <li key={`d${i}`}><span>{e.year || 'Education'}</span><b>{e.degree}{e.school ? ` · ${e.school}` : ''}</b></li>)}
            {!cv.experience.length && !cv.education.length && <li><span>-</span><b>Nothing yet</b></li>}
          </ul>
        </section>
      </div>
      <aside className="st-sync__side">
        <section className="aa-card st-card st-sync__panel" data-testid="sync-panel">
          <h3>Sync status</h3>
          <ul className="st-facts">
            <li><span>Status</span><b className={meta.dirty ? 'st-warn' : 'st-ok'} data-testid="sync-state">{meta.dirty ? 'Unsaved changes' : 'In sync'}</b></li>
            <li><span>Source</span><b>{{ empty: 'Empty', profile: 'Your profile', upload: 'Uploaded CV', sample: 'Demo sample', ai: 'AI CV Builder', edited: 'Your edits' }[meta.source]}</b></li>
            <li><span>Last synced</span><b>{when(meta.lastSyncedAt)}</b></li>
            <li><span>Job readiness</span><b>{readiness}% / {READY_GATE}%</b></li>
            <li><span>ATS score</span><b>{ats.score}</b></li>
          </ul>
          <button className="aa-btn aa-btn--primary st-sync__save" onClick={() => void save()} disabled={!!busy || !meta.dirty} data-testid="sync-save">
            <I d={P.sync} size={14} /> {busy === 'save' ? 'Saving…' : meta.dirty ? 'Save & sync everywhere' : 'Everything is saved'}
          </button>
          <button className="aa-btn aa-btn--sm" onClick={() => void pull()} disabled={!!busy}>{busy === 'pull' ? 'Reloading…' : 'Reload from saved profile'}</button>
          {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status">{msg.text}</p>}
        </section>
        <section className="aa-card st-card">
          <h3>CV file</h3>
          <p className="st-muted">{meta.hasUploadedCV ? meta.fileName : 'No CV file attached yet.'}</p>
          {scan ? <ScanPanel scan={scan} onClose={() => setScan(null)} /> : (
            <button className="aa-btn aa-btn--sm" onClick={() => input.current?.click()}><I d={P.upload} size={13} /> {meta.hasUploadedCV ? 'Replace CV file' : 'Upload CV file'}</button>
          )}
          <input ref={input} type="file" accept=".pdf,.doc,.docx,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) scanFile(f); e.target.value = ''; }} />
        </section>
      </aside>
    </div>
  );
}
