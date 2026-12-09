// Apply with ONE CV: the CV on your profile, or a CV uploaded just for this job.
//  · Left: the active CV with its ATS match (same rule as the job cards), "Replace /
//    upload new CV" (read by the server and re-scored), matched / missing technical
//    skills (click a missing one for a CV bullet tip), CV prep mentors when the match is
//    under 70% (only if an admin has CV mentors), and a cover note, folded by default.
//  · Right: a preview of the active CV.
//  · Footer: Cancel · Apply with <CV name>.
// "Save as my new default profile CV" (off by default) makes the upload your profile CV
// everywhere; otherwise it goes with this application only.
import {
  ApiError, analyzeCvFit, analyzeJobFit, isTechnicalSkill, skillBulletTip,
  type CvForJob, type CvPrepMentor, type Job, type JobApplication, type JobFit, type ParsedCv,
} from '@vca/shared';
import { useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { replaceCv, toInput, useProfile } from '../../profile/ProfileContext';
import { CloseIcon } from '../Icons';
import './single-apply.css';

export const ATS_GOOD = 70;
const MAX_BYTES = 5 * 1024 * 1024;
const OK_EXT = ['pdf', 'docx', 'doc'];
const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'the company’s site'; } };
const extOf = (name: string) => (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
/** Red under 50, amber 50-69, green from 70. */
export const atsBand = (s: number | null | undefined) => (s == null ? 'none' : s >= ATS_GOOD ? 'good' : s >= 50 ? 'mid' : 'low');
function ago(iso?: string | null) {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d < 30 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString();
}

interface Uploaded extends CvForJob { file: File; fit: JobFit; localUrl: string | null }

export function SingleCvApply({ job, completion, onClose, onApplied }: {
  job: Job; completion: number;
  onClose: () => void;
  /** Called once the application is in; the popup closes right after. */
  onApplied: (a: JobApplication | null, cvName: string, external: boolean) => void;
}) {
  const { api } = useAuth();
  const { profile, save, syncMainCv } = useProfile();
  const external = !!job.applyUrl;
  const gated = completion < ATS_GOOD;

  const defaultFit = useMemo(() => (profile ? analyzeJobFit(job, profile) : null), [job, profile]);
  const hasDefault = !!profile?.hasCv;
  const [uploaded, setUploaded] = useState<Uploaded | null>(null);
  const [dropOpen, setDropOpen] = useState(false);
  const [scan, setScan] = useState<{ name: string; pct: number } | null>(null);
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const fit = uploaded?.fit ?? defaultFit;
  const score = fit?.score ?? null;
  const stop = [job.company, job.country ?? ''];
  const matched = (fit?.matched ?? []).filter((s) => isTechnicalSkill(s, stop));
  const missing = (fit?.missing ?? []).filter((s) => isTechnicalSkill(s, stop));
  const activeName = uploaded ? uploaded.fileName : profile?.cvName || 'Profile CV';
  const hasCv = !!uploaded || hasDefault;
  // The preview column only shows when the active CV is a PDF we can open; otherwise it is hidden.
  const [previewFailed, setPreviewFailed] = useState<string | null>(null);
  const previewId = uploaded ? uploaded.tempCvId : profile?.cvUrl ?? '';
  const canPreview = hasCv && (uploaded ? !!uploaded.localUrl : extOf(activeName) === 'pdf' && !!profile?.cvUrl) && previewFailed !== previewId;
  const lastRole = (uploaded?.parsed.experience ?? profile?.experience ?? [])[0] ?? null;

  // Free the local preview of an upload when it is replaced or the popup closes.
  useEffect(() => () => { if (uploaded?.localUrl) URL.revokeObjectURL(uploaded.localUrl); }, [uploaded]);
  // No CV on the profile yet: open the upload area straight away.
  useEffect(() => { if (profile && !hasDefault) setDropOpen(true); }, [profile, hasDefault]);

  // CV prep mentors, only while the match is under 70% (none set up → no card at all).
  const [mentors, setMentors] = useState<CvPrepMentor[] | null>(null);
  const low = score !== null && score < ATS_GOOD;
  const mentorKey = low ? `${uploaded?.tempCvId ?? 'default'}` : '';
  useEffect(() => {
    if (!mentorKey) { setMentors(null); return; }
    let live = true;
    api.recommendedMentors(missing.slice(0, 8), 2)
      .then((r) => { if (live) setMentors(r.mentors); })
      .catch(() => { if (live) setMentors([]); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per active CV
  }, [mentorKey, api]);

  /** Upload a CV for this job: the server stores + reads it; it is scored here like the job cards. */
  const takeFile = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    const ext = extOf(file.name);
    if (!OK_EXT.includes(ext)) { setErr('Upload a PDF or Word (.docx) file.'); return; }
    if (file.size > MAX_BYTES) { setErr('Your CV must be 5 MB or smaller.'); return; }
    if (file.size === 0) { setErr('That file is empty.'); return; }
    setScan({ name: file.name, pct: 8 });
    const tick = window.setInterval(() => setScan((s) => (s ? { ...s, pct: Math.min(90, s.pct + 7) } : s)), 180);
    try {
      const r = await api.analyzeCvForJob(file, file.name, job.id);
      const parsed: ParsedCv = r.parsed;
      setUploaded({ ...r, file, fit: analyzeCvFit(job, parsed), localUrl: ext === 'pdf' ? URL.createObjectURL(file) : null });
      setDropOpen(false);
      setTip(null);
    } catch (ex) {
      setErr(ex instanceof ApiError || ex instanceof Error ? ex.message : 'Could not read that CV.');
    } finally {
      window.clearInterval(tick);
      setScan(null);
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); void takeFile(e.dataTransfer.files?.[0]); };
  const revert = () => { setUploaded(null); setSetAsDefault(false); setTip(null); setErr(null); };

  const downloadActive = () => {
    const a = document.createElement('a');
    if (uploaded) { a.href = URL.createObjectURL(uploaded.file); a.download = uploaded.fileName; }
    else if (profile?.cvUrl) { a.href = profile.cvUrl; a.download = profile.cvName || 'CV'; }
    else return;
    document.body.appendChild(a); a.click(); a.remove();
  };

  const submit = async () => {
    setErr(null);
    if (external) {
      // Open their page inside the click (so it isn't blocked), hand over the CV, mark it applied.
      window.open(job.applyUrl, '_blank', 'noopener,noreferrer');
      if (hasCv) downloadActive();
      void api.applyToJob(job.id, { atsScore: score }).catch(() => {});
      onApplied(null, hasCv ? activeName : '', true);
      onClose();
      return;
    }
    try {
      setBusy('Sending…');
      const input = uploaded
        ? { tempCvId: uploaded.tempCvId, cvName: uploaded.fileName, setAsDefault, atsScore: score, coverNote: note.trim() }
        : { useDefaultCv: true, atsScore: score, coverNote: note.trim() };
      const { application } = await api.applyToJob(job.id, input);
      if (uploaded && setAsDefault && profile) {
        // The server made it the profile CV; bring the profile's details in line with it too.
        setBusy('Updating your profile…');
        try {
          const p = await save(replaceCv(toInput(profile), uploaded.parsed).next);
          await syncMainCv(p);
        } catch { /* the application is in; the profile catches up on the next upload */ }
      }
      onApplied(application, activeName, false);
      onClose();
    } catch (ex) {
      if (ex instanceof ApiError && ex.status === 409) {
        const a = (ex.body as { application?: JobApplication } | null)?.application ?? null;
        onApplied(a, '', false);
        onClose();
        return;
      }
      setErr(ex instanceof ApiError || ex instanceof Error ? ex.message : 'Could not submit your application.');
      setBusy('');
    }
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Apply to ${job.title}`} onClick={busy ? undefined : onClose}>
      <div className={`modal__card card sapply${canPreview ? '' : ' sapply--solo'}`} onClick={(e: MouseEvent) => e.stopPropagation()} data-testid="apply-modal">
        <header className="sapply__head">
          <div className="sapply__title">
            <h2>Apply: {job.title}</h2>
            <p>{job.company}{job.remote ? ' · Remote' : job.country ? ` · ${job.country}` : ''}{external ? <> · applies on {siteOf(job.applyUrl)}</> : null}</p>
          </div>
          <button type="button" className="apply-cv__close" onClick={onClose} disabled={!!busy} aria-label="Close" title="Close" data-testid="apply-close"><CloseIcon width={22} height={22} /></button>
        </header>

        <div className={`sapply__body${canPreview ? '' : ' sapply__body--solo'}`}>
          <div className="sapply__left">
            <div className="sapply__label">
              <span>Your CV for this application</span>
              {uploaded && <button type="button" className="sapply__link" onClick={revert} data-testid="apply-revert">Revert to default CV</button>}
            </div>

            <section className={`sapply__cv${uploaded ? ' is-upload' : ''}`} data-testid="apply-active-cv">
              <div className="sapply__cv-id">
                <span className="sapply__doc" aria-hidden="true">{(extOf(activeName) || 'cv').toUpperCase().slice(0, 4)}</span>
                <span className="sapply__cv-text">
                  <small>{uploaded ? 'Uploaded for this job' : 'Default profile CV'}</small>
                  <strong data-testid="apply-cv-name">{hasCv ? activeName : 'No CV on your profile yet'}</strong>
                  <em>{uploaded ? `Added just now · ${extOf(uploaded.fileName).toUpperCase()}` : hasDefault ? `Updated ${ago(profile?.cvUpdatedAt) || 'earlier'}` : 'Upload one to apply'}</em>
                </span>
                {hasCv && <ScoreRing score={score} />}
              </div>
              <div className="sapply__cv-tools">
                <button type="button" className="btn btn--secondary btn--small" onClick={() => setDropOpen((v) => !v)} aria-expanded={dropOpen} data-testid="apply-replace-cv">
                  {hasCv ? 'Replace / upload new CV' : 'Upload a CV'}
                </button>
                {uploaded && !external && (
                  <label className="sapply__check">
                    <input type="checkbox" checked={setAsDefault} onChange={(e) => setSetAsDefault(e.target.checked)} data-testid="apply-set-default" />
                    Save as my new default profile CV
                  </label>
                )}
              </div>

              {dropOpen && !scan && (
                <div
                  className="sapply__drop" role="button" tabIndex={0}
                  onClick={() => fileInput.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.current?.click(); } }}
                  onDragOver={(e) => e.preventDefault()} onDrop={onDrop} data-testid="apply-dropzone"
                >
                  <strong>Drop a CV here, or browse</strong>
                  <small>PDF or Word (.docx), up to 5 MB. We score it against this job straight away.</small>
                  <input ref={fileInput} type="file" accept=".pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword" hidden onChange={(e) => void takeFile(e.target.files?.[0])} data-testid="apply-cv-file" />
                </div>
              )}
              {scan && (
                <div className="sapply__scan" role="status" data-testid="apply-scanning">
                  <span>Checking <strong>{scan.name}</strong> against this job…</span>
                  <span className="sapply__bar"><i style={{ width: `${scan.pct}%` }} /></span>
                </div>
              )}
            </section>

            {hasCv && fit && fit.required.length > 0 && (
              <section className="sapply__gap" aria-label="Skills for this job" data-testid="apply-skills">
                <div className="sapply__gap-head"><strong>Skills this job asks for</strong><small>Shortlist mark: {ATS_GOOD}%+</small></div>
                {matched.length > 0 && (
                  <div className="sapply__pills"><span className="sapply__pill-label">In your CV</span>
                    {matched.map((s) => <span key={s} className="sapply__pill is-match" data-testid="apply-matched">✓ {s}</span>)}
                  </div>
                )}
                {missing.length > 0 && (
                  <div className="sapply__pills"><span className="sapply__pill-label">Missing ({missing.length}) · tap one for a CV tip</span>
                    {missing.slice(0, 12).map((s) => (
                      <button key={s} type="button" className={`sapply__pill is-miss${tip === s ? ' is-on' : ''}`} aria-expanded={tip === s} onClick={() => { setTip(tip === s ? null : s); setCopied(false); }} data-testid="apply-missing">{s}</button>
                    ))}
                  </div>
                )}
                {tip && (
                  <p className="sapply__tip" data-testid="apply-tip">
                    <span>{skillBulletTip(tip, lastRole && { title: lastRole.title, company: lastRole.company })} <small>Only add it if you really have it.</small></span>
                    <button type="button" className="sapply__link" onClick={() => { void navigator.clipboard?.writeText(skillBulletTip(tip, lastRole && { title: lastRole.title, company: lastRole.company })).then(() => setCopied(true)).catch(() => {}); }}>{copied ? 'Copied' : 'Copy'}</button>
                  </p>
                )}
              </section>
            )}

            {hasCv && score !== null && score >= ATS_GOOD && (
              <p className="sapply__strong" data-testid="apply-strong">Strong match: ready to apply.</p>
            )}
            {low && mentors && mentors.length > 0 && (
              <section className="sapply__mentors" aria-label="CV prep mentors" data-testid="apply-mentors">
                <p>Your match is <strong>{score}%</strong>, under the {ATS_GOOD}% shortlist mark. A CV mentor can help you close the gap before you apply.</p>
                <ul>
                  {mentors.map((m) => (
                    <li key={m.userId} className="sapply__mentor" data-testid="apply-mentor">
                      <span className="sapply__avatar" aria-hidden="true">{m.photoUrl ? <img src={m.photoUrl} alt="" /> : m.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('')}</span>
                      <span className="sapply__mentor-text">
                        <strong>{m.name}{m.verified && <span className="sapply__tick" title="Verified mentor"> ✔</span>}{m.rating.avg ? <small> ★ {m.rating.avg}</small> : null}</strong>
                        <small>{m.headline}</small>
                        {(m.matchedSkills.length ? m.matchedSkills : m.skills.slice(0, 3)).length > 0 && (
                          <span className="sapply__mini">{(m.matchedSkills.length ? m.matchedSkills : m.skills.slice(0, 3)).map((s) => <i key={s}>{s}</i>)}</span>
                        )}
                      </span>
                      <span className="sapply__mentor-cta">
                        {m.price?.label && <small>{m.price.label}</small>}
                        <a className="btn btn--small sapply__book" href={`/mentors?mentor=${encodeURIComponent(m.userId)}`} target="_blank" rel="noopener" data-testid="apply-book-mentor">Book CV prep</a>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {!external && !gated && (
              noteOpen ? (
                <div className="line">
                  <label htmlFor="apply-note">Cover note (optional)</label>
                  <div className="line__row"><textarea id="apply-note" className="pp-textarea" rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why you’re a great fit…" autoFocus /></div>
                  <span className="line__rule" />
                </div>
              ) : (
                <button type="button" className="sapply__link sapply__note-btn" onClick={() => setNoteOpen(true)} data-testid="apply-add-note">+ Add a cover note (optional)</button>
              )
            )}
          </div>

          {canPreview && <CvPreview uploaded={uploaded} url={profile?.cvUrl ?? null} name={activeName} busy={!!scan} onFail={() => setPreviewFailed(previewId)} />}
        </div>

        {gated && <p className="apply-cv__gate" data-testid="apply-gate">Your profile is <strong>{completion}%</strong> complete. Reach <strong>{ATS_GOOD}%</strong> to apply: add a headline, bio, a few skills, and your experience.</p>}
        {external && !gated && <p className="apply-cv__gate" data-testid="apply-external-note">This job is on <strong>{siteOf(job.applyUrl)}</strong>. We’ll download your CV and open their apply page, so you can attach it there.</p>}
        {err && <p className="form-msg" role="alert">{err}</p>}
        <footer className="sapply__foot">
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={!!busy}>Cancel</button>
          {gated
            ? <a className="btn btn--primary" href="/profile/basics">Complete profile</a>
            : (
              <button type="button" className="btn btn--primary sapply__go" onClick={() => void submit()} disabled={!!busy || !!scan || (!hasCv && !external)} data-testid="submit-application">
                {busy || (!hasCv && !external ? 'Upload a CV to apply' : external ? `Apply on ${siteOf(job.applyUrl)} ↗` : `Apply with ${activeName}`)}
              </button>
            )}
        </footer>
      </div>
    </div>
  );
}

/** Circular ATS score, coloured red / amber / green. */
export function ScoreRing({ score }: { score: number | null }) {
  const C = 2 * Math.PI * 15;
  const v = score ?? 0;
  return (
    <span className={`sapply__ring is-${atsBand(score)}`} data-testid="apply-score" aria-label={score === null ? 'No ATS score' : `${score}% ATS match`}>
      <svg viewBox="0 0 36 36" width="56" height="56" aria-hidden="true">
        <circle cx="18" cy="18" r="15" className="sapply__ring-bg" />
        <circle cx="18" cy="18" r="15" className="sapply__ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - v / 100)} transform="rotate(-90 18 18)" />
      </svg>
      <b>{score === null ? '–' : `${score}%`}</b>
      <small>ATS</small>
    </span>
  );
}

/** The active CV (a PDF), fetched into a local link so site framing rules don't block it. Shown only when it opens. */
function CvPreview({ uploaded, url, name, busy, onFail }: { uploaded: Uploaded | null; url: string | null; name: string; busy: boolean; onFail: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (uploaded) { setSrc(uploaded.localUrl); return; }
    if (!url) { setSrc(null); return; }
    let live = true;
    let made: string | null = null;
    setSrc(null);
    fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('preview'))))
      .then((b) => {
        if (!live) return;
        if (!b.size) { onFail(); return; }
        made = URL.createObjectURL(new Blob([b], { type: 'application/pdf' }));
        setSrc(made);
      })
      .catch(() => { if (live) onFail(); });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per file
  }, [uploaded, url]);

  return (
    <aside className="sapply__preview" aria-label="CV preview" data-testid="apply-preview">
      <small>Preview · {name}</small>
      <div className={`sapply__paper${busy ? ' is-busy' : ''}`}>
        {busy || !src
          ? <div className="sapply__shimmer" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          : <iframe src={`${src}#toolbar=0&view=FitH`} title={`Preview of ${name}`} />}
      </div>
    </aside>
  );
}
