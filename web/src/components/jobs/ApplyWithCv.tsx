// Apply to an in-app job with a CV, without leaving the Jobs page.
//  · Apply: pick one of your CVs (main first, scored against the job), or make a copy for this job.
//  · Tailor my CV: opens straight on a copy of your CV for this job, with what's missing.
// Edits change only the words of the copy (the design stays; the main CV is never touched).
// Huddle jobs: the chosen CV goes to the employer as a PDF, attached to this application only.
// Jobs from other sites (applyUrl): the chosen CV is downloaded as a PDF and the company's
// apply page opens, to attach it there. Either way the popup then closes and Jobs confirms it.
import { ApiError, type Job, type JobApplication } from '@vca/shared';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useProfile } from '../../profile/ProfileContext';
import { uploadFile } from '../../upload';
import { CloseIcon } from '../Icons';
import { cvFromProfile } from '../career/MasterCv';
import { jobText } from '../career/JdMatcher';
import {
  MASTER_TAG, PAGE, addSkillToResume, listedSkills, fileBase, keywordMatch, newApplication, newSection, now, resumeBody, tailoredCopy, toPlainText,
  type ResumeDoc, type Store,
} from '../career/builder/model';
import { ResumePage } from '../career/builder/Page';
import { downloadPagePdf, pagePdfBlob, timeAgo, useBuilderStore } from '../career/builder/tools';
import '../career/builder/builder.css';
import { AUTO, SkillTargetPicker, targetFor } from '../career/builder/SkillTargetPicker';
import { originalCase } from '../career/skillPlace';

type Step = 'pick' | 'edit';
type Match = { keywords: string[]; matched: string[]; missing: string[]; score: number };
const GATE = 70;
const isMain = (d: ResumeDoc) => d.tags.includes(MASTER_TAG);
const forJob = (d: ResumeDoc, job: Job) => d.tags.includes(`job:${job.id}`);
const PREVIEW_W = 340;
const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'the company’s site'; } };
const EMPTY_FALLBACK = { name: '', title: '', email: '', phone: '', location: '', summary: '', skills: [], experience: [], education: [] };

/** Keyword match against the job, leaving out the employer's own name (not a skill). */
function matchFor(d: ResumeDoc, posting: string, company: string): Match {
  const m = keywordMatch(resumeBody(d), posting);
  const co = company.trim().toLowerCase();
  if (!co) return m;
  const keywords = m.keywords.filter((k) => k !== co);
  const matched = m.matched.filter((k) => k !== co);
  return { keywords, matched, missing: m.missing.filter((k) => k !== co), score: keywords.length ? Math.round((matched.length / keywords.length) * 100) : 0 };
}

export function ApplyWithCv({ job, completion, mode = 'apply', tailoring = true, onClose, onApplied }: {
  job: Job; completion: number;
  /** False when an admin hid the Resume section: no editing or tailoring here, only choose and apply. */
  tailoring?: boolean;
  /** 'tailor' opens on a copy of your CV for this job (made if there isn't one yet). */
  mode?: 'apply' | 'tailor';
  onClose: () => void;
  /** Called once the application is in; the popup closes right after. */
  onApplied: (a: JobApplication | null, cvName: string, external: boolean) => void;
}) {
  const { api, user } = useAuth();
  const { profile } = useProfile();
  const { store, setStore, saveNow, sync } = useBuilderStore(user?.id ?? 'anon', api);
  const posting = useMemo(() => jobText(job), [job]);
  const [step, setStep] = useState<Step>(mode === 'tailor' ? 'edit' : 'pick');
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const gated = completion < GATE;
  const external = !!job.applyUrl;

  // Main CV first, then this job's copies, then the rest (newest first).
  const resumes = useMemo(() => {
    const rank = (d: ResumeDoc) => (isMain(d) ? 0 : forJob(d, job) ? 1 : 2);
    return store.docs
      .filter((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt)
      .sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt))
      .map((d) => ({ doc: d, match: matchFor(d, posting, job.company) }));
  }, [store.docs, job, posting]);
  // A copy already made for this job wins, then the main CV.
  const fallbackId = (resumes.find((r) => forJob(r.doc, job)) ?? resumes[0])?.doc.id ?? null;
  const selId = picked && resumes.some((r) => r.doc.id === picked) ? picked : fallbackId;
  const sel = resumes.find((r) => r.doc.id === selId) ?? null;

  const profileCv = useMemo(() => (profile ? cvFromProfile(profile, { name: user?.name ?? '', email: user?.email ?? '' }) : null), [profile, user?.name, user?.email]);
  const canCreate = resumes.length > 0 || !!profileCv?.name;

  const update = (id: string, fn: (d: ResumeDoc) => ResumeDoc) =>
    setStore((s) => ({ ...s, docs: s.docs.map((d) => (d.id === id && d.kind === 'resume' ? { ...fn(d), updatedAt: now() } : d)) }));

  /** A copy of the main CV (or of `from`) named for this job; becomes the selected CV. */
  const createCopy = (from?: ResumeDoc | null) => {
    if (!profileCv && !from) return null;
    // The main CV, else the CV edited last: a copy keeps its template and layout exactly.
    const main = from ?? resumes.find((r) => isMain(r.doc))?.doc ?? [...resumes].sort((a, b) => b.doc.updatedAt.localeCompare(a.doc.updatedAt))[0]?.doc ?? null;
    const copy = tailoredCopy(main, profileCv ?? { ...EMPTY_FALLBACK, name: user?.name ?? '' }, job, posting);
    setStore((s: Store) => ({ ...s, docs: [copy, ...s.docs] }));
    setPicked(copy.id);
    return copy;
  };
  const startEdit = () => {
    // Edits for one job never change the main CV: they go to a copy for this job.
    if (!sel) { if (createCopy()) setStep('edit'); return; }
    if (isMain(sel.doc)) createCopy(sel.doc);
    setStep('edit');
  };

  // Tailor my CV: once your CVs are loaded, open this job's copy (or make one).
  const tailored = useRef(false);
  useEffect(() => {
    if (mode !== 'tailor' || tailored.current || sync === 'loading') return;
    tailored.current = true;
    const existing = resumes.find((r) => forJob(r.doc, job));
    if (existing) setPicked(existing.doc.id);
    else if (!createCopy()) setStep('pick');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, sync, resumes]);

  /** Jobs on another site: download the chosen CV, open the company's apply page, mark it applied. */
  const applyExternal = async (withCv: boolean) => {
    setErr(null);
    // Open the site first, inside the click, so the browser doesn't block it.
    window.open(job.applyUrl, '_blank', 'noopener,noreferrer');
    const doc = withCv ? sel?.doc : null;
    try {
      if (doc) {
        setBusy('Downloading your CV…');
        const body = resumeBody(doc);
        await downloadPagePdf(<ResumePage body={body} docId={`apply-${doc.id}`} />, { page: body.design.page, fileName: `${fileBase(doc.name)}.pdf`, title: body.basics.name || doc.name, text: toPlainText(body) });
      }
      void api.applyToJob(job.id).catch(() => {});
      setStore((s) => ({
        ...s,
        apps: [newApplication({ company: job.company, role: job.title, url: job.applyUrl, location: job.remote ? 'Remote' : '', status: 'applied', posting, resumeId: doc?.id ?? '' }), ...s.apps],
      }));
      setBusy('Saving…');
      await new Promise((r) => setTimeout(r, 50));
      await saveNow().catch(() => false);
      onApplied(null, doc?.name ?? '', true);
      onClose();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Could not prepare your CV.');
      setBusy('');
    }
  };

  const submit = async (withCv: boolean) => {
    if (external) { await applyExternal(withCv); return; }
    setErr(null);
    try {
      let cvKey: string | undefined;
      let cvName = '';
      const doc = withCv ? sel?.doc : null;
      if (doc) {
        setBusy('Preparing your CV…');
        const body = resumeBody(doc);
        const blob = await pagePdfBlob(<ResumePage body={body} docId={`apply-${doc.id}`} />, { page: body.design.page, title: body.basics.name || doc.name, text: toPlainText(body) });
        setBusy('Uploading…');
        cvKey = await uploadFile(api, 'cv', new File([blob], `${fileBase(body.basics.name || doc.name)}-CV.pdf`, { type: 'application/pdf' }));
        cvName = doc.name;
      }
      setBusy('Sending…');
      const { application } = await api.applyToJob(job.id, { note: note.trim(), cvKey, cvName: cvName || undefined });
      // Track it in My CVs → Applications too, saved to the account before the popup closes.
      setStore((s) => ({
        ...s,
        apps: [newApplication({ company: job.company, role: job.title, url: `${location.origin}/jobs/${encodeURIComponent(job.id)}`, location: job.remote ? 'Remote' : '', status: 'applied', posting, resumeId: doc?.id ?? '' }), ...s.apps],
      }));
      setBusy('Saving…');
      await new Promise((r) => setTimeout(r, 50));
      await saveNow().catch(() => false);
      onApplied(application, cvName, false);
      onClose();
    } catch (ex) {
      setErr(ex instanceof ApiError || ex instanceof Error ? ex.message : 'Could not submit your application.');
      setBusy('');
    }
  };

  /** Note + Apply, shared by both steps. Below the profile gate, Apply becomes "Complete profile". */
  const footer = (back?: () => void) => (
    <>
      {gated ? (
        <p className="apply-cv__gate" data-testid="apply-gate">Your profile is <strong>{completion}%</strong> complete. Reach <strong>{GATE}%</strong> to apply: add a headline, bio, a few skills, and your experience. Your CV changes here are saved.</p>
      ) : external ? (
        <p className="apply-cv__gate" data-testid="apply-external-note">This job is on <strong>{siteOf(job.applyUrl)}</strong>. We’ll download this CV as a PDF and open their apply page, so you can attach it there.</p>
      ) : (
        <div className="line">
          <label htmlFor="apply-note">Cover note (optional)</label>
          <div className="line__row"><textarea id="apply-note" className="pp-textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you’re a great fit…" /></div>
          <span className="line__rule" />
        </div>
      )}
      {err && <p className="form-msg" role="alert">{err}</p>}
      <div className="modal__actions">
        {back && <button className="btn btn--secondary" onClick={back} disabled={!!busy} data-testid="apply-back">Choose another CV</button>}
        {!back && !sel && !gated && <button className="btn btn--secondary" onClick={() => void submit(false)} disabled={!!busy} data-testid="apply-profile-only">{external ? 'Open their site without a CV' : 'Send my profile only'}</button>}
        {!back && <button className="btn btn--secondary" onClick={onClose} disabled={!!busy}>Cancel</button>}
        {gated
          ? <a className="btn btn--primary" href="/profile/basics">Complete profile</a>
          : <button className="btn btn--primary" onClick={() => void submit(true)} disabled={!!busy || !sel} data-testid="submit-application">{busy || (!sel ? 'Choose a CV' : external ? 'Download CV & apply on their site ↗' : 'Apply with this CV')}</button>}
      </div>
    </>
  );

  const loadingTailor = mode === 'tailor' && step === 'edit' && !tailored.current;
  // Applying straight away below the gate: explain first (tailoring is still allowed).
  const blockApply = gated && mode === 'apply' && step === 'pick';
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`${mode === 'tailor' ? 'Tailor your CV for' : 'Apply to'} ${job.title}`} onClick={busy ? undefined : onClose}>
      <div className={`modal__card card${blockApply ? '' : ' modal__card--wide'}`} onClick={(e: MouseEvent) => e.stopPropagation()} data-testid="apply-modal">
        <header className="apply-cv__head">
          <div className="apply-cv__title">
            <h2>{blockApply ? 'Complete your profile first' : step === 'edit' ? `Tailor your CV: ${job.title}` : `Apply: ${job.title}`}</h2>
            <p>{blockApply ? 'Employers need a complete profile to consider you.' : <>{job.company}{external ? <> · applies on {siteOf(job.applyUrl)}</> : null}</>}</p>
            {!blockApply && (
              <ol className="apply-cv__steps" aria-label="Steps">
                <li className={step === 'pick' ? 'is-on' : 'is-done'}>Choose a CV</li>
                {tailoring && <li className={step === 'edit' ? 'is-on' : ''}>Tailor it</li>}
                <li>Apply</li>
              </ol>
            )}
          </div>
          <button type="button" className="apply-cv__close" onClick={onClose} disabled={!!busy} aria-label="Close" title="Close" data-testid="apply-close"><CloseIcon width={22} height={22} /></button>
        </header>

        {blockApply ? (
          <div className="job-gate">
            <div className="job-gate__meter" role="img" aria-label={`Profile ${completion}% complete`}><span style={{ width: `${completion}%` }} /></div>
            <p>Your profile is <strong>{completion}%</strong> complete. Reach <strong>{GATE}%</strong> to apply with one click: add a headline, bio, a few skills, and your experience.</p>
            <div className="modal__actions">
              <button className="btn btn--secondary" onClick={onClose}>Not now</button>
              <a className="btn btn--primary" href="/profile">Complete profile</a>
            </div>
          </div>
        ) : loadingTailor ? (
          <p className="apply-cv__lead" role="status">Loading your CVs…</p>
        ) : step === 'edit' && sel ? (
          <>
            <div className="apply-cv__grid">
              <EditStep doc={sel.doc} match={sel.match} job={job} update={update} />
              <CvPreview doc={sel.doc} caption="Live preview · updates as you type" />
            </div>
            {footer(() => setStep('pick'))}
          </>
        ) : (
          <>
            <div className="apply-cv__grid">
            <div className="apply-cv__col">
            <p className="apply-cv__lead">Choose the CV to send. The score shows how many of this job’s keywords each CV covers.</p>
            {resumes.length ? (
              <ul className="apply-cv__list" role="radiogroup" aria-label="Your CVs" data-testid="apply-cv-list">
                {resumes.map(({ doc, match }) => (
                  <li key={doc.id}>
                    <label className={`apply-cv__row${doc.id === selId ? ' is-on' : ''}`} data-testid="apply-cv-option">
                      <input type="radio" name="apply-cv" checked={doc.id === selId} onChange={() => setPicked(doc.id)} />
                      <span className="apply-cv__name">
                        <strong>{doc.name}</strong>
                        <small>{isMain(doc) ? 'Main CV · ' : forJob(doc, job) ? 'Made for this job · ' : ''}edited {timeAgo(doc.updatedAt)}</small>
                      </span>
                      <span className={`apply-cv__score${match.score >= 70 ? ' is-good' : match.score >= 40 ? ' is-ok' : ''}`} title={`${match.matched.length} of ${match.keywords.length} keywords`}>{match.keywords.length ? `${match.score}%` : '–'}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="apply-cv__empty">{tailoring ? 'You don’t have a CV in My CVs yet. Create one from your profile for this job, it only takes a moment.' : 'Make a CV from your profile in one click, or send your profile.'}</p>
            )}
            <div className="apply-cv__tools">
              {tailoring ? <>
                {canCreate && <button type="button" className="btn btn--secondary btn--sm" onClick={() => { createCopy(); setStep('edit'); }} data-testid="apply-create-cv">+ Create a CV for this job</button>}
                {sel && <button type="button" className="btn btn--secondary btn--sm" onClick={startEdit} data-testid="apply-edit-cv">{isMain(sel.doc) ? 'Tailor a copy for this job' : 'Edit this CV'}</button>}
              </> : (
                // Resume section hidden: no editing, but a member without a CV can still make one from their profile.
                !resumes.length && !!profileCv?.name && <button type="button" className="btn btn--secondary btn--sm" onClick={() => { createCopy(); }} data-testid="apply-make-cv">Make a CV from my profile</button>
              )}
            </div>

            {sel && (
                <div className="apply-cv__kw apply-cv__kw--box">
                  {sel.match.missing.length ? <>
                    <span>Missing from this CV:</span>
                    {sel.match.missing.slice(0, 8).map((k) => <em key={k}>{k}</em>)}
                    {tailoring && <small>Tailor a copy to add the ones you really have.</small>}
                  </> : sel.match.keywords.length ? <span>This CV covers the job’s keywords.</span> : null}
                </div>
            )}
            </div>
            {sel ? <CvPreview doc={sel.doc} caption={`Preview · ${sel.doc.name}`} /> : <div />}
            </div>
            {footer()}
          </>
        )}
      </div>
    </div>
  );
}

/** The CV as the employer will see it, scaled to the popup's side column. */
function CvPreview({ doc, caption }: { doc: ResumeDoc; caption: string }) {
  const P = PAGE[doc.design.page];
  const scale = PREVIEW_W / P.w;
  return (
    <aside className="apply-cv__side" aria-label="CV preview" data-testid="apply-preview">
      <small>{caption}</small>
      <div className="apply-cv__thumb" style={{ width: PREVIEW_W, height: P.h * scale }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: P.w }}>
          <ResumePage body={resumeBody(doc)} docId={`thumb-${doc.id}`} />
        </div>
      </div>
    </aside>
  );
}

/** Words of the job title worth having in the headline ("Senior Angular Lead" → angular, lead…). */
const titleWords = (t: string) => t.toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w.length > 2 && !['the', 'and', 'for', 'with'].includes(w));

/** Change the words of a job copy (headline, summary, skills) with a live "what's missing" list. */
function EditStep({ doc, match, job, update }: {
  doc: ResumeDoc; match: Match; job: Job;
  update: (id: string, fn: (d: ResumeDoc) => ResumeDoc) => void;
}) {
  const summary = doc.sections.find((s) => s.kind === 'summary');
  const listed = listedSkills(doc);
  const skillNames = listed.map((x) => x.name);
  const [target, setTarget] = useState(AUTO);
  const experience = doc.sections.find((s) => s.kind === 'experience')?.items ?? [];
  const setSummary = (text: string) => update(doc.id, (d) => (
    d.sections.some((s) => s.kind === 'summary')
      ? { ...d, sections: d.sections.map((s) => (s.kind === 'summary' ? { ...s, text } : s)) }
      : { ...d, sections: [newSection('summary', { title: 'Summary', text }), ...d.sections] }
  ));
  const setHeadline = (headline: string) => update(doc.id, (d) => ({ ...d, basics: { ...d.basics, headline } }));
  // Into the member's own skills section / group (as the job ad writes it), never into every section.
  const addSkill = (k: string) => update(doc.id, (d) => ({ ...d, ...addSkillToResume(d, originalCase(k, job.description ?? ''), targetFor(d, target)) }));
  const removeSkill = (key: string) => update(doc.id, (d) => { const x = listedSkills(d).find((y) => y.key === key); return x ? { ...d, ...x.remove(d) } : d; });
  const [newSkill, setNewSkill] = useState('');

  // What's missing for THIS job, re-checked on every edit.
  const headline = doc.basics.headline.toLowerCase();
  const tw = titleWords(job.title);
  const headlineOk = !tw.length || tw.some((w) => headline.includes(w));
  const sumText = (summary?.text ?? '').trim();
  const sumLower = sumText.toLowerCase();
  const sumMentions = match.keywords.some((k) => sumLower.includes(k));
  const hasNumbers = experience.some((e) => /\d/.test(e.description));
  const checks: { ok: boolean; label: string; fix?: { text: string; run: () => void; testId: string } }[] = [
    {
      ok: match.missing.length === 0,
      label: match.missing.length ? `${match.missing.length} of the job’s keywords are missing (${match.score}% covered). Add the ones you really have, below.` : 'Covers the job’s keywords.',
    },
    {
      ok: headlineOk,
      label: headlineOk ? 'Headline matches the role.' : `Headline doesn’t mention the role (“${job.title}”).`,
      fix: headlineOk ? undefined : { text: `Use “${job.title}”`, run: () => setHeadline(job.title), testId: 'apply-fix-headline' },
    },
    {
      ok: sumText.length >= 80 && (sumMentions || !match.keywords.length),
      label: !sumText ? 'No summary yet: add 2–3 lines on who you are and what you bring.'
        : sumText.length < 80 ? 'Summary is very short: aim for 2–3 lines.'
        : !sumMentions && match.keywords.length ? `Summary doesn’t mention this job’s skills (e.g. ${match.keywords.slice(0, 3).join(', ')}).`
        : 'Summary speaks to this job.',
      fix: !sumText && (doc.basics.headline || skillNames.length) ? {
        text: 'Start one from my CV',
        run: () => setSummary(`${doc.basics.headline || job.title}${skillNames.length ? ` with hands-on experience in ${skillNames.slice(0, 4).join(', ')}` : ''}.`),
        testId: 'apply-fix-summary',
      } : undefined,
    },
    { ok: skillNames.length >= 5, label: skillNames.length >= 5 ? `${skillNames.length} skills listed.` : `Only ${skillNames.length} skill${skillNames.length === 1 ? '' : 's'}: list at least 5.` },
    {
      ok: experience.length > 0 && hasNumbers,
      label: !experience.length ? 'No work experience: add it in My CVs (link below).'
        : !hasNumbers ? 'Experience has no numbers: add a result like “cut load time by 40%” in My CVs.'
        : 'Experience shows results with numbers.',
    },
  ];
  const todo = checks.filter((c) => !c.ok).length;

  return (
    <div className="apply-cv__edit" data-testid="apply-edit">
      <p className="apply-cv__lead">Editing <strong>{doc.name}</strong>. Only the words change; the design stays the same, and your main CV is not touched. Changes save as you type.</p>

      <section className="apply-cv__checks" aria-label="What’s missing for this job" data-testid="apply-checks">
        <div className="apply-cv__meter">
          <strong>{match.keywords.length ? `${match.score}% match` : 'Match'}</strong>
          <span className="apply-cv__bar"><i style={{ width: `${match.score}%` }} /></span>
          <small data-testid="apply-todo">{todo ? `${todo} thing${todo === 1 ? '' : 's'} to improve` : 'Looks ready ✓'}</small>
        </div>
        <ul>
          {checks.map((c) => (
            <li key={c.label} className={c.ok ? 'is-ok' : ''}>
              <span aria-hidden>{c.ok ? '✓' : '•'}</span>
              <span>{c.label}</span>
              {c.fix && <button type="button" className="apply-cv__addkw" onClick={c.fix.run} data-testid={c.fix.testId}>{c.fix.text}</button>}
            </li>
          ))}
        </ul>
        {match.missing.length > 0 && <SkillTargetPicker body={doc} value={target} onChange={setTarget} className="apply-cv__target" />}
        {match.missing.length > 0 && (
          <div className="apply-cv__kw">
            {match.missing.slice(0, 12).map((k) => (
              <button key={k} type="button" className="apply-cv__addkw" onClick={() => addSkill(k)} data-testid="apply-add-kw">+ {k}</button>
            ))}
          </div>
        )}
      </section>

      <div className="line">
        <label htmlFor="apply-cv-name">CV name</label>
        <div className="line__row"><input id="apply-cv-name" className="pp-input" value={doc.name} onChange={(e) => update(doc.id, (d) => ({ ...d, name: e.target.value }))} /></div>
        <span className="line__rule" />
      </div>
      <div className="line">
        <label htmlFor="apply-cv-headline">Headline</label>
        <div className="line__row"><input id="apply-cv-headline" className="pp-input" value={doc.basics.headline} onChange={(e) => setHeadline(e.target.value)} data-testid="apply-cv-headline" /></div>
        <span className="line__rule" />
      </div>
      <div className="line">
        <label htmlFor="apply-cv-summary">Summary</label>
        <div className="line__row"><textarea id="apply-cv-summary" className="pp-textarea" rows={3} value={summary?.text ?? ''} onChange={(e) => setSummary(e.target.value)} data-testid="apply-cv-summary" /></div>
        <span className="line__rule" />
      </div>
      <div className="apply-cv__skills">
        <span className="apply-cv__label">Skills</span>
        <div className="apply-cv__chips">
          {listed.map((x) => (
            <span key={x.key} className="apply-cv__chip" title={x.group ? `In ${x.group}` : undefined}>{x.name}<button type="button" onClick={() => removeSkill(x.key)} aria-label={`Remove ${x.name}`}>×</button></span>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); if (newSkill.trim()) { addSkill(newSkill.trim()); setNewSkill(''); } }}>
            <input className="pp-input apply-cv__add" value={newSkill} onChange={(e) => setNewSkill(e.target.value)} placeholder="Add a skill" aria-label="Add a skill" />
          </form>
        </div>
      </div>
      <p className="apply-cv__muted">For bigger changes (experience, layout), open it in <a href={`/career/builder/${encodeURIComponent(doc.id)}`} target="_blank" rel="noopener">My CVs</a>, then come back here to apply.</p>
    </div>
  );
}
