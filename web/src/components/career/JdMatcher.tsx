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
import { addSkillToCv, hasSkill, originalCase, splitSkills } from './skillPlace';

/** New flat skills into the member's own groups: removed ones go, new ones land where they fit. */
function regroup(c: CvData, skills: string[]): Pick<CvData, 'skills' | 'skillGroups'> {
  if (!c.skillGroups?.length) return { skills, skillGroups: undefined };
  const groups = c.skillGroups
    .map((g) => ({ ...g, items: splitSkills(g.items).filter((x) => hasSkill(skills, x)).join(', ') }))
    .filter((g) => g.items);
  let next: CvData = { ...c, skills: [], skillGroups: groups };
  for (const sk of skills) next = addSkillToCv(next, sk);
  return { skills: next.skills, skillGroups: next.skillGroups };
}
import { READY_GATE, useMasterCv } from './MasterCv';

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
export function jobText(j: Job): string {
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

export function StudioDashboard({ go, aiOn = true }: { go: (s: StudioSection) => void; aiOn?: boolean }) {
  const { api } = useAuth();
  const { cv, meta, setCv, readiness, ready, saveToProfile } = useMasterCv();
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
  // A CV with nothing to score yet: guide the member to add one instead of showing scores.
  const cvEmpty = !meta.hasUploadedCV && !cv.title.trim() && !cv.summary.trim() && cv.skills.length === 0 && cv.experience.length === 0;

  /* ---- left: CV text (editable) ---- */
  // Upload a file, or paste the CV as text: one input at a time.
  const [mode, setModeState] = useState<'file' | 'text'>(() => { try { return sessionStorage.getItem('huddle.dash.cvMode') === 'text' ? 'text' : 'file'; } catch { return 'file'; } });
  // Paste text starts with an empty box (the member pastes a fresh CV); Upload file shows what we read.
  const [text, setText] = useState(() => (mode === 'text' ? '' : cvAsText(cv)));
  const [textEdited, setTextEdited] = useState(mode === 'text');
  useEffect(() => { if (!textEdited) setText(cvAsText(cv)); }, [cv, textEdited]);

  const { scan, setScan, scanFile } = useScanRunner();
  const fileInput = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const scanning = !!scan && !scan.done && !scan.error;
  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && !scanning) uploadFile(f); };
  const setMode = (m: 'file' | 'text') => {
    setModeState(m); try { sessionStorage.setItem('huddle.dash.cvMode', m); } catch { /* ignore */ }
    if (m === 'text') { setText(''); setTextEdited(true); } else setTextEdited(false); // file mode re-shows the CV
  };
  const textRef = useRef<HTMLTextAreaElement>(null);
  const pasteText = () => { if (mode !== 'text') setMode('text'); setTimeout(() => textRef.current?.focus(), 30); };
  // Count what the box shows (in Upload file mode an empty CV shows nothing).
  const wordsCount = useMemo(() => (mode === 'file' && cvEmpty ? 0 : (text.match(/\S+/gu) ?? []).length), [text, mode, cvEmpty]);
  const uploadFile = (f: File) => { setTextEdited(false); setMode('file'); scanFile(f); };

  /** Re-read edited CV text into masterCV via the server parser (any format it understands). */
  const applyText = async () => {
    const { parsed: p } = await api.parseCv(new Blob([text], { type: 'text/plain' }), 'text/plain');
    setCv((c) => ({
      ...c,
      name: p.name || c.name, title: p.headline || c.title, email: p.email || c.email, phone: p.phone || c.phone, location: p.location || c.location,
      summary: p.summary || c.summary,
      // keep the member's skill groups: drop skills the text no longer has, put new ones in their best group
      ...(p.skills.length ? regroup(c, p.skills) : {}),
      ...(p.experience.length ? { experience: p.experience } : {}),
      ...(p.education.length ? { education: p.education } : {}),
    }));
    setTextEdited(false);
  };
  const analyse = async () => {
    setAnalysing(true); setMsg(null);
    const minTime = new Promise((r) => setTimeout(r, 450)); // let the scan beam read as "working"
    try {
      if (textEdited && text.trim()) await applyText();
      setRole(jd.trim() ? roleFromJobDescription(jd, { label: target.label || 'Pasted job description' }) : null);
      await minTime;
    } catch (e) { setMsg({ ok: false, text: cvErrorText(e) }); }
    finally { setAnalysing(false); }
  };
  const reset = () => {
    if (mode === 'text') { setText(''); setTextEdited(true); } else { setTextEdited(false); setText(cvAsText(cv)); }
    setQ(''); setMsg(null);
    setTarget({ label: '', source: 'auto' }); setJd(''); setRole(null);
  };
  const clearJd = () => { setJd(''); setRole(null); setTarget({ label: '', source: 'custom' }); };

  /* ---- results (live: tapping a missing keyword re-scores instantly) ---- */
  const result = useMemo(() => atsScore(cv, { hasUploadedCV: meta.hasUploadedCV, role: role ?? undefined }), [cv, meta.hasUploadedCV, role]);
  const tone = atsTone(result.score);
  const requiredYears = Number(YEARS_RE.exec(jd)?.[1] ?? 0);
  const years = cvYears(cv);
  // Add a missing keyword to the CV, written as the job ad writes it. A CV with grouped
  // skills gets it in the group it fits (or the one picked), never a new "Additional" group.
  const [group, setGroup] = useState(-1);
  const addKeyword = (k: string) => setCv((c) => addSkillToCv(c, originalCase(k, jd), group >= 0 && group < (c.skillGroups?.length ?? 0) ? group : undefined));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true); setMsg(null);
    try { await saveToProfile(); setMsg({ ok: true, text: 'Saved. Jobs, applications and talent partners now see this CV.' }); }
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
            <div><h3>1. Your CV</h3><p>{mode === 'file' ? 'Upload your CV file, we read it for you' : 'Paste or type your CV, then Analyze'}</p></div>
            <div className="cd-mode" role="radiogroup" aria-label="How to add your CV">
              <button type="button" role="radio" aria-checked={mode === 'file'} className={mode === 'file' ? 'is-on' : ''} onClick={() => setMode('file')} data-testid="cv-mode-file"><I d={P.upload} size={13} /> Upload file</button>
              <button type="button" role="radio" aria-checked={mode === 'text'} className={mode === 'text' ? 'is-on' : ''} onClick={() => setMode('text')} data-testid="cv-mode-text"><I d={P.file} size={13} /> Paste text</button>
            </div>
          </div>
          {mode === 'file' && (scan ? <ScanPanel scan={scan} onClose={() => setScan(null)} /> : (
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
          ))}
          <input ref={fileInput} type="file" accept=".pdf,.doc,.docx,.txt" hidden data-testid="cv-file-input"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadFile(f); e.target.value = ''; }} />
          {mode === 'file' ? (
            // File mode: the uploaded file is the CV, so the text box stays empty.
            // Switch to "Paste text" to use different text instead.
            <textarea className="cd-text cd-text--readonly" value="" readOnly disabled aria-label="CV text (not used while a file is selected)" data-testid="cv-text"
              placeholder={cvEmpty ? 'Upload your CV file above, we read it for you.' : `${meta.fileName || 'Your CV'} is selected and used for the match. Switch to Paste text to use different text.`} />
          ) : (
            <textarea ref={textRef} className="cd-text" value={text} spellCheck={false} aria-label="Your CV as text" data-testid="cv-text"
              placeholder="Paste your CV here: name, headline, SUMMARY, SKILLS, EXPERIENCE, EDUCATION…"
              onChange={(e) => { setText(e.target.value); setTextEdited(true); }} />
          )}
          {!cvEmpty && (
            <div className="cd-examples">
              <span>Change a section without touching the design:</span>
              <button type="button" className="aa-btn aa-btn--sm" onClick={() => go('editor')} data-testid="edit-my-cv"><I d={P.file} size={13} /> Edit my CV</button>
            </div>
          )}
          <div className="cd-card__foot">
            <span>{textEdited && text.trim() ? <b className="cd-edited">Analyze reads this into your CV</b> : mode === 'text' ? <>Paste your CV, then press Analyze</> : !cvEmpty ? <>Using your CV file · or <button type="button" className="cd-linkbtn" onClick={pasteText}>paste CV text</button> instead</> : <><I d={P.check} size={12} /> Same CV as your profile tools · {meta.dirty ? 'not saved yet' : 'in sync'}</>}</span>
            <span className="cd-mono">{wordsCount} words</span>
          </div>
        </section>

        {/* 2. TARGET ROLE & JOB DESCRIPTION */}
        <section className="aa-card cd-card" data-testid="jd-card">
          <div className="cd-card__head">
            <span className="cd-step cd-step--jd"><I d="M4 7h16v13H4z|M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" size={16} /></span>
            <div><h3>2. Target role &amp; job description</h3></div>
            <button className="cd-link" onClick={clearJd} disabled={!jd}>Clear</button>
          </div>
          <div className="cd-search">
            <I d="m21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={jobs && jobs.length === 0 ? 'No open roles yet' : 'Search open roles'} aria-label="Search open roles" data-testid="jd-search" />
          </div>
          {pills.length > 0 && <div className="cd-pills" data-testid="jd-roles">
            {pills.map((j) => (
              <button key={j.id} className={`cd-pill${target.jobId === j.id ? ' is-on' : ''}`} onClick={() => pickJob(j)} title={`${j.title} · ${j.company}`}>
                {j.title}<small>{j.company}</small>
              </button>
            ))}
          </div>}
          <textarea className="cd-text" value={jd} aria-label="Job description" data-testid="jd-text"
            placeholder="Add your job description"
            onChange={(e) => { setJd(e.target.value); if (target.source !== 'custom') setTarget({ label: 'Pasted job description', source: 'custom' }); }} />
          <div className="cd-card__foot">
            <span>Target: <b data-testid="jd-target">{target.label || (jd ? 'Pasted job description' : 'none yet')}</b></span>
            <span className="cd-mono cd-good">{READY_GATE}% needed to apply</span>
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

      {/* RESULTS (or, before there is a CV, how to start) */}
      {cvEmpty ? (
        <section className="aa-card cd-start" data-testid="cv-empty">
          <h3>Start with your CV</h3>
          <p>Add your CV and we’ll score it against the job you pick, then show exactly what to fix.</p>
          <div className="cd-start__steps">
            <button className="cd-tool" onClick={() => { setMode('file'); fileInput.current?.click(); }} data-testid="start-upload"><span><I d={P.upload} size={16} /></span><strong>Upload your CV</strong><small>PDF, Word or text, any language</small></button>
            <button className="cd-tool" onClick={pasteText} data-testid="start-paste"><span><I d={P.file} size={16} /></span><strong>Paste CV text</strong><small>Then press Analyze</small></button>
            <button className="cd-tool" onClick={() => go('builder')}><span><I d={P.cv} size={16} /></span><strong>Build one</strong><small>Step by step in My CVs</small></button>
            {aiOn && <button className="cd-tool" onClick={() => go('role')}><span><I d={P.wand} size={16} /></span><strong>Let AI write it</strong><small>Answer a few questions</small></button>}
          </div>
        </section>
      ) : (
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
            <div className="cd-gate__head"><span>Ready to apply</span><b className={`cd-mono cd-${ready ? 'good' : 'warn'}`}>{readiness}% / {READY_GATE}%</b></div>
            <div className="cd-gate__bar"><span className={ready ? 'is-good' : readiness >= 50 ? 'is-warn' : 'is-crit'} style={{ width: `${readiness}%` }} /><i style={{ left: `${READY_GATE}%` }} /></div>
            <small className="cd-gate__legend" style={{ paddingLeft: `calc(${READY_GATE}% - 26px)` }}>{READY_GATE}% gate</small>
            <p className="cd-gate__who">{cv.title || 'Add a headline'}{meta.hasUploadedCV ? '' : ' · upload a CV file to apply'}</p>
            <div className="cd-gate__btns">
              <button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => void save()} disabled={saving || !meta.dirty} data-testid="dash-save">{saving ? 'Saving…' : meta.dirty ? 'Save & sync to Jobs' : 'Synced ✓'}</button>
              <button className="aa-btn aa-btn--sm" onClick={() => go('sync')}>Edit profile</button>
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
            {(cv.skillGroups?.length ?? 0) > 1 && result.missing.length > 0 && (
              <label className="rb-skilltarget">
                <span>Add skills to</span>
                <select value={group} onChange={(e) => setGroup(Number(e.target.value))} data-testid="skill-target">
                  <option value={-1}>Best fit (automatic)</option>
                  {cv.skillGroups!.map((g, i) => <option key={i} value={i}>{g.category}</option>)}
                </select>
              </label>
            )}
            <div className="cd-chips" data-testid="ats-missing">
              {result.missing.length ? result.missing.map((k) => (
                <button key={k} className={`cd-chip is-miss${prefMissing.includes(k) ? ' is-pref' : ''}`} onClick={() => addKeyword(k)} title={prefMissing.includes(k) ? 'Nice to have' : 'Required'}>+ {originalCase(k, jd)}{prefMissing.includes(k) && <em>nice to have</em>}</button>
              )) : <span className="cd-good cd-strong">Every job keyword is covered.</span>}
            </div>
            <p className="cd-muted cd-note">Only add skills you really have, talent partners check them in interviews.</p>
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
      )}

      {/* TOOLKIT */}
      <section className="aa-card cd-tools">
        {([
          ['builder', P.cv, 'My CVs', 'Build and tailor CVs'],
          ...(aiOn ? [['role', P.wand, 'AI CV Builder', 'Chat, AI writes your CV'] as const] : []),
          ['expert', P.expert, 'Expert help', 'CV review or mock interview with a mentor'],
          ['sync', P.sync, 'Edit profile', 'Your huddlex profile'],
        ] as const).map(([id, ic, title, desc]) => (
          <button key={id} className="cd-tool" onClick={() => go(id)}><span><I d={ic} size={16} /></span><strong>{title}</strong><small>{desc}</small></button>
        ))}
      </section>
    </div>
  );
}
