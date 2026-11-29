// Career Dashboard = CV × Job Description matcher.
//
//   1. Your CV (left)         upload / demo / edit the CV as text
//   2. Target role & JD (right) pick a live Huddle job or paste any job description
//   → Analyze: the ATS engine scores the master CV against THAT job (any language),
//     shows matched / missing keywords (tap to add), extra checks and the 70% apply gate.
//
// Everything reads and writes masterCV, so the status bar, New CV, AI builder and
// profile all stay in sync. Edited CV text is re-read by the server CV parser.
import type { Job } from '@vca/shared';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { cvErrorText } from '../../profile/ProfileContext';
import { atsScore, atsTone, roleFromJobDescription, type RoleProfile } from './ats';
import { I, P, ScanPanel, ScoreRing, useScanRunner, type StudioSection } from './CareerDashboard';
import type { CvData } from './CvPaper';
import { PERSONAS, READY_GATE, useMasterCv } from './MasterCv';

const STORE = 'huddle.dash.jd.v1';
type Target = { label: string; jobId?: string; source: 'auto' | 'job' | 'custom' };
interface Saved { jd: string; target: Target }

/* ---------- CV ⇄ plain text (the format the server CV parser reads) ---------- */
export function cvAsText(cv: CvData): string {
  const out = [cv.name, cv.title, [cv.email, cv.phone, cv.location].filter(Boolean).join(' | ')];
  if (cv.links) out.push(cv.links);
  if (cv.summary) out.push('', 'SUMMARY', cv.summary);
  if (cv.skillGroups?.length) {
    // Grouped skills, plus any skill not in a group yet (e.g. just added from "Missing").
    const grouped = cv.skillGroups.map((g) => g.items.toLowerCase()).join(', ');
    const extra = cv.skills.filter((sk) => !grouped.includes(sk.toLowerCase()));
    out.push('', 'SKILLS', ...cv.skillGroups.map((g) => `${g.category}: ${g.items}`), ...(extra.length ? [`Additional: ${extra.join(', ')}`] : []));
  }
  else if (cv.skills.length) out.push('', 'SKILLS', cv.skills.join(', '));
  if (cv.experience.length) {
    out.push('', 'EXPERIENCE');
    for (const e of cv.experience) {
      const when = [e.start, e.end].filter(Boolean).join(' - ');
      out.push(`${e.title}${e.company ? ` - ${e.company}` : ''}${when ? ` (${when})` : ''}`);
      if (e.stack) out.push(`Tools: ${e.stack}`);
      for (const l of (e.description ?? '').split('\n').map((x) => x.trim()).filter(Boolean)) out.push(l.startsWith('-') || l.startsWith('•') ? l : `- ${l}`);
      out.push('');
    }
  }
  if (cv.education.length) out.push('EDUCATION', ...cv.education.map((e) => [e.degree, e.school, e.year].filter(Boolean).join(' - ')));
  return out.filter((l) => l !== undefined).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A live job as job-description text for the matcher. */
function jobText(j: Job): string {
  return [
    `${j.title}${j.company ? ` at ${j.company}` : ''}`,
    j.description.trim(),
    j.requirements.length ? `Requirements:\n${j.requirements.map((r) => `- ${r}`).join('\n')}` : '',
    j.skills.length ? `Skills: ${j.skills.join(', ')}` : '',
  ].filter(Boolean).join('\n\n');
}
const lc = (s: string) => s.toLowerCase();
/** How well a job fits this CV (skills overlap + title words), for ordering the role pills. */
function fit(j: Job, cv: CvData): number {
  const mine = new Set(cv.skills.map(lc));
  const skills = j.skills.filter((s) => mine.has(lc(s))).length * 3;
  const titleWords = lc(cv.title).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
  return skills + titleWords.filter((w) => lc(j.title).includes(w)).length * 2;
}
/** Years of experience from dated roles ("2019", "Jun 2021", "Present"). */
function cvYears(cv: CvData): number {
  const now = new Date().getFullYear();
  const ys = cv.experience.flatMap((e) => {
    const a = /(\d{4})/.exec(e.start ?? '')?.[1];
    const b = /present|current|now|till/i.test(`${e.end} ${e.start}`) ? String(now) : /(\d{4})/.exec(e.end ?? '')?.[1] ?? a;
    return a ? [Number(a), Number(b)] : [];
  });
  return ys.length ? Math.max(0, Math.max(...ys) - Math.min(...ys)) : 0;
}
const YEARS_RE = /(\d{1,2})\s*\+?\s*(?:years?|yrs|años|ans|jahre|jaar|साल|वर्ष|лет|года?)/iu;

export function StudioDashboard({ go }: { go: (s: StudioSection) => void }) {
  const { api } = useAuth();
  const { cv, meta, setCv, loadSample, readiness, ready, saveToProfile } = useMasterCv();
  const saved = useMemo<Saved | null>(() => { try { return JSON.parse(sessionStorage.getItem(STORE) ?? 'null'); } catch { return null; } }, []);

  /* ---- right: jobs + job description ---- */
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [q, setQ] = useState('');
  const [jd, setJd] = useState(saved?.jd ?? '');
  const [target, setTarget] = useState<Target>(saved?.target ?? { label: '', source: 'auto' });
  useEffect(() => { api.jobs().then((r) => setJobs(r.jobs.filter((j) => j.active !== false))).catch(() => setJobs([])); }, [api]);
  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify({ jd, target })); } catch { /* ignore */ } }, [jd, target]);
  const ranked = useMemo(() => (jobs ?? []).map((j) => ({ j, s: fit(j, cv) })).sort((a, b) => b.s - a.s).map((x) => x.j), [jobs, cv]);
  const pills = useMemo(() => {
    const t = lc(q.trim());
    const list = t ? ranked.filter((j) => lc(`${j.title} ${j.company} ${j.skills.join(' ')}`).includes(t)) : ranked;
    return list.slice(0, t ? 8 : 4);
  }, [ranked, q]);

  /* ---- the role the CV is scored against (set by Analyze / picking a job) ---- */
  const [role, setRole] = useState<RoleProfile | null>(() => (saved?.jd.trim() ? roleFromJobDescription(saved.jd, { label: saved.target.label }) : null));
  const [analysing, setAnalysing] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const pickJob = (j: Job, source: Target['source'] = 'job') => {
    const text = jobText(j);
    setJd(text);
    setTarget({ label: j.title, jobId: j.id, source });
    setRole(roleFromJobDescription(text, { label: j.title, skills: j.skills, requirements: j.requirements }));
  };
  // First visit (or still "auto"): target the best-fitting live job; with no jobs, the CV's own field.
  const autoKey = `${cv.title}|${cv.skills.length}|${jobs?.length ?? -1}`;
  useEffect(() => {
    if (target.source !== 'auto' || !jobs) return;
    if (ranked[0]) pickJob(ranked[0], 'auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoKey]);

  /* ---- left: CV text (editable) ---- */
  const [text, setText] = useState(() => cvAsText(cv));
  const [textEdited, setTextEdited] = useState(false);
  useEffect(() => { if (!textEdited) setText(cvAsText(cv)); }, [cv, textEdited]);
  const wordsCount = useMemo(() => (text.match(/\S+/gu) ?? []).length, [text]);
  const { scan, setScan, scanFile } = useScanRunner();
  const fileInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const scanning = !!scan && !scan.done && !scan.error;
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && !scanning) { setTextEdited(false); scanFile(f); } };
  const pickDemo = (id: string) => {
    const p = PERSONAS.find((x) => x.id === id);
    if (!p) return;
    if (meta.dirty && meta.source !== 'sample' && !confirm('Replace your unsaved changes with this demo CV?')) return;
    loadSample(id); setTextEdited(false); setMsg({ ok: true, text: `Demo loaded: ${p.label}. Your profile isn't changed.` });
    if (target.source === 'auto' || target.source === 'job') setTarget((t) => ({ ...t, source: 'auto' }));
  };

  /** Re-read edited CV text into masterCV via the server parser (any format it understands). */
  const applyText = async () => {
    const { parsed: p } = await api.parseCv(new Blob([text], { type: 'text/plain' }), 'text/plain');
    setCv((c) => ({
      ...c,
      name: p.name || c.name, title: p.headline || c.title, email: p.email || c.email, phone: p.phone || c.phone, location: p.location || c.location,
      summary: p.summary || c.summary,
      ...(p.skills.length ? { skills: p.skills, skillGroups: undefined } : {}),
      ...(p.experience.length ? { experience: p.experience } : {}),
      ...(p.education.length ? { education: p.education } : {}),
    }));
    setTextEdited(false);
  };
  const analyse = async () => {
    setAnalysing(true); setMsg(null);
    const minTime = new Promise((r) => setTimeout(r, 450)); // let the scan beam read as "working"
    try {
      if (textEdited) await applyText();
      setRole(jd.trim() ? roleFromJobDescription(jd, { label: target.label || 'Pasted job description' }) : null);
      await minTime;
    } catch (e) { setMsg({ ok: false, text: cvErrorText(e) }); }
    finally { setAnalysing(false); }
  };
  const reset = () => {
    setTextEdited(false); setText(cvAsText(cv)); setQ(''); setMsg(null);
    setTarget({ label: '', source: 'auto' });
    if (ranked[0]) pickJob(ranked[0], 'auto'); else { setJd(''); setRole(null); }
  };
  const clearJd = () => { setJd(''); setRole(null); setTarget({ label: '', source: 'custom' }); };

  /* ---- results (live: tapping a missing keyword re-scores instantly) ---- */
  const result = useMemo(() => atsScore(cv, { hasUploadedCV: meta.hasUploadedCV, role: role ?? undefined }), [cv, meta.hasUploadedCV, role]);
  const tone = atsTone(result.score);
  const requiredYears = Number(YEARS_RE.exec(jd)?.[1] ?? 0);
  const years = cvYears(cv);
  const addKeyword = (k: string) => setCv((c) => (c.skills.some((s) => lc(s) === lc(k)) ? c : { ...c, skills: [...c.skills, k] }));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); setMsg(null);
    try { await saveToProfile(); setMsg({ ok: true, text: 'Saved. Jobs, applications and recruiters now see this CV.' }); }
    catch (e) { setMsg({ ok: false, text: cvErrorText(e) }); }
    finally { setSaving(false); }
  };
  const targetName = role ? (role.label || 'Pasted job description') : `${result.role.label} (detected from your CV)`;
  const reqMatched = result.matched.filter((k) => result.role.keywords.includes(k));
  const prefMissing = result.missing.filter((k) => !result.role.keywords.includes(k));

  return (
    <div className="cd" data-testid="jd-matcher">
      <div className="cd-inputs">
        {analysing && <div className="cd-overlay" role="status"><span className="cd-overlay__beam" /><span className="cd-overlay__pill"><I d={P.spark} size={14} /> Matching your CV with the job…</span></div>}

        {/* 1. YOUR CV */}
        <section className="aa-card cd-card" data-testid="cv-card">
          <div className="cd-card__head">
            <span className="cd-step cd-step--cv"><I d={P.file} size={16} /></span>
            <div><h3>1. Your CV</h3><p>Upload a file, try a demo, or edit the text directly</p></div>
            <select className="cd-select" value="" onChange={(e) => pickDemo(e.target.value)} aria-label="Load a demo CV" data-testid="cd-demo">
              <option value="">Try a demo CV…</option>
              {PERSONAS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          {scan ? <ScanPanel scan={scan} onClose={() => setScan(null)} /> : (
            <div className={`cd-drop${over ? ' is-over' : ''}`} role="button" tabIndex={0} data-testid="cv-drop"
              onClick={() => fileInput.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.current?.click(); } }}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
              <span className="cd-drop__ic"><I d={P.upload} size={16} /></span>
              <span className="cd-drop__text">
                <strong>{meta.hasUploadedCV ? `${meta.fileName} ✓` : meta.source === 'sample' ? meta.fileName : 'Drop your CV here'}</strong>
                <small>{meta.hasUploadedCV ? 'Drop a new file to replace it' : 'PDF, DOCX or TXT · up to 5 MB · any language'}</small>
              </span>
              <span className="cd-browse">Browse</span>
            </div>
          )}
          <input ref={fileInput} type="file" accept=".pdf,.doc,.docx,.txt" hidden data-testid="cv-file-input"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) { setTextEdited(false); scanFile(f); } e.target.value = ''; }} />
          <textarea className="cd-text" value={text} spellCheck={false} aria-label="Your CV as text" data-testid="cv-text"
            placeholder="Paste or type your CV here: name, headline, SUMMARY, SKILLS, EXPERIENCE, EDUCATION…"
            onChange={(e) => { setText(e.target.value); setTextEdited(true); }} />
          <div className="cd-card__foot">
            <span>{textEdited ? <b className="cd-edited">Edited: Analyze re-reads it into your CV</b> : <><I d={P.check} size={12} /> Same CV as your profile tools · {meta.dirty ? 'not saved yet' : 'in sync'}</>}</span>
            <span className="cd-mono">{wordsCount} words</span>
          </div>
        </section>

        {/* 2. TARGET ROLE & JOB DESCRIPTION */}
        <section className="aa-card cd-card" data-testid="jd-card">
          <div className="cd-card__head">
            <span className="cd-step cd-step--jd"><I d="M4 7h16v13H4z|M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" size={16} /></span>
            <div><h3>2. Target role &amp; job description</h3><p>Pick an open role on Huddle or paste any job description</p></div>
            <button className="cd-link" onClick={clearJd} disabled={!jd}>Clear</button>
          </div>
          <div className="cd-search">
            <I d="m21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search open roles (e.g. Angular lead, Java backend, HRBP)…" aria-label="Search open roles" data-testid="jd-search" />
          </div>
          <div className="cd-pills" data-testid="jd-roles">
            {jobs === null && <span className="cd-muted">Loading open roles…</span>}
            {jobs && pills.length === 0 && <span className="cd-muted">{q ? 'No open roles match, paste the job description below.' : 'No open roles yet, paste any job description below.'}</span>}
            {pills.map((j) => (
              <button key={j.id} className={`cd-pill${target.jobId === j.id ? ' is-on' : ''}`} onClick={() => pickJob(j)} title={`${j.title} · ${j.company}`}>
                {j.title}<small>{j.company}</small>
              </button>
            ))}
          </div>
          <textarea className="cd-text" value={jd} aria-label="Job description" data-testid="jd-text"
            placeholder="Pick a role above, or paste the recruiter's job description here (any language)…"
            onChange={(e) => { setJd(e.target.value); if (target.source !== 'custom') setTarget({ label: 'Pasted job description', source: 'custom' }); }} />
          <div className="cd-card__foot">
            <span>Target: <b data-testid="jd-target">{target.label || (jd ? 'Pasted job description' : 'none yet')}</b></span>
            <span className="cd-mono cd-good">{READY_GATE}% gate to apply</span>
          </div>
        </section>
      </div>

      {/* ACTION BAR */}
      <div className="aa-card cd-bar">
        <span className={`cd-dot${role ? '' : ' is-idle'}`} />
        <span className="cd-bar__text">Comparing your CV against <b>{targetName}</b></span>
        <span className="aa-spacer" />
        <button className="aa-btn" onClick={reset}>Reset</button>
        <button className="aa-btn aa-btn--primary cd-go" onClick={() => void analyse()} disabled={analysing} data-testid="jd-analyze"><I d={P.spark} size={15} /> {analysing ? 'Analyzing…' : 'Analyze CV vs. job description'}</button>
      </div>
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status">{msg.text}</p>}

      {/* RESULTS */}
      <section className="aa-card cd-results" data-testid="ats-analyzer">
        <div className="cd-results__top">
          <div className="cd-verdict">
            <ScoreRing score={result.score} size={104} />
            <div>
              <span className={`cd-badge cd-badge--${tone}`} data-testid="jd-verdict">{result.score >= 70 ? '✓ Strong match' : `${70 - result.score} points to a strong match`}</span>
              <h3>Match for this job</h3>
              <p>{result.score >= 70 ? 'Your CV covers what this job asks for.' : 'Tap missing skills below (only ones you have) or add numbers to your bullets.'}</p>
            </div>
          </div>
          <ul className="cd-parts">
            {result.parts.map((p) => (
              <li key={p.id}>
                <div><span>{p.id === 'keywords' && role ? 'Job keyword match' : p.label}</span><b className="cd-mono">{p.got} / {p.max}</b></div>
                <span className={`cd-meter cd-meter--${p.id}`}><i style={{ width: `${(p.got / p.max) * 100}%` }} /></span>
              </li>
            ))}
          </ul>
          <div className="cd-gate" data-testid="readiness-card">
            <div className="cd-gate__head"><span>Apply gate (profile)</span><b className={`cd-mono cd-${ready ? 'good' : 'warn'}`}>{readiness}% / {READY_GATE}%</b></div>
            <div className="cd-gate__bar"><span className={ready ? 'is-good' : readiness >= 50 ? 'is-warn' : 'is-crit'} style={{ width: `${readiness}%` }} /><i style={{ left: `${READY_GATE}%` }} /></div>
            <small className="cd-gate__legend" style={{ paddingLeft: `calc(${READY_GATE}% - 26px)` }}>{READY_GATE}% gate</small>
            <p className="cd-gate__who">{cv.title || 'Add a headline'}{meta.hasUploadedCV ? '' : ' · upload a CV file to apply'}</p>
            <div className="cd-gate__btns">
              <button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => void save()} disabled={saving || !meta.dirty} data-testid="dash-save">{saving ? 'Saving…' : meta.dirty ? 'Save & sync to Jobs' : 'Synced ✓'}</button>
              <button className="aa-btn aa-btn--sm" onClick={() => go('expert')}>Ask an expert</button>
            </div>
          </div>
        </div>

        <div className="cd-kw">
          <div>
            <h4><I d={P.check} size={14} /> Matched keywords <span className="cd-mono cd-good">{result.matched.length} / {result.role.keywords.length + (result.role.preferred?.length ?? 0)}</span></h4>
            <div className="cd-chips">
              {result.matched.length ? result.matched.map((k) => <span key={k} className={`cd-chip is-hit${reqMatched.includes(k) ? '' : ' is-pref'}`}>✓ {k}</span>) : <span className="cd-muted">No job keywords found in your CV yet.</span>}
            </div>
          </div>
          <div>
            <h4><I d={P.plus} size={14} /> Missing from your CV <small>(tap to add)</small> <span className="cd-mono cd-crit">{result.missing.length} missing</span></h4>
            <div className="cd-chips" data-testid="ats-missing">
              {result.missing.length ? result.missing.map((k) => (
                <button key={k} className={`cd-chip is-miss${prefMissing.includes(k) ? ' is-pref' : ''}`} onClick={() => addKeyword(k)} title={prefMissing.includes(k) ? 'Nice to have' : 'Required'}>+ {k}{prefMissing.includes(k) && <em>nice to have</em>}</button>
              )) : <span className="cd-good cd-strong">Every job keyword is covered.</span>}
            </div>
            <p className="cd-muted cd-note">Only add skills you really have, recruiters check them in interviews.</p>
          </div>
        </div>

        <ul className="cd-checks" data-testid="jd-checks">
          {requiredYears > 0 && (
            <li className={years >= requiredYears ? 'is-ok' : 'is-warn'}>
              <I d={years >= requiredYears ? P.check : P.x} size={13} /> Experience: about {years} year{years === 1 ? '' : 's'} on your CV, the job asks for {requiredYears}+
            </li>
          )}
          {(() => { const p = result.parts.find((x) => x.id === 'impact'); return p ? <li className={p.got >= 15 ? 'is-ok' : 'is-warn'}><I d={p.got >= 15 ? P.check : P.x} size={13} /> {p.tip}</li> : null; })()}
          {!meta.hasUploadedCV && <li className="is-warn"><I d={P.x} size={13} /> No CV file attached to your profile yet: applying needs one</li>}
          {role && result.role.keywords.length < 4 && <li className="is-warn"><I d={P.x} size={13} /> Few skills found in this job description: paste the full posting for a better match</li>}
        </ul>
      </section>

      {/* TOOLKIT */}
      <section className="aa-card cd-tools">
        {([
          ['builder', P.cv, 'New CV', 'Full resume builder'],
          ['cv', P.cv, '3D Template Stage', 'Your CV in 10 templates'],
          ['role', P.wand, 'AI CV Builder', 'Chat, AI writes your CV'],
          ['expert', P.expert, 'Expert CV Review', '30 minutes with a specialist'],
          ['mock', P.mic, 'Mock Interview', '1:1 practice'],
          ['sync', P.sync, 'My Profile & Sync', 'Edit details everywhere'],
        ] as const).map(([id, ic, title, desc]) => (
          <button key={id} className="cd-tool" onClick={() => go(id)}><span><I d={ic} size={16} /></span><strong>{title}</strong><small>{desc}</small></button>
        ))}
      </section>
    </div>
  );
}
