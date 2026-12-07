// Admin: upload a CV → the parser prefills a form → create the member's account + profile
// and attach the file. The member signs in later with a one-time email code (no password).
// Talent partners with "Create candidates" use the same screen (mode="partner"): always a
// job seeker, never a mentor, and the finished screen offers "Put forward for jobs".
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AuthUser, Education, Experience } from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import { uploadContentType } from '../../upload';

interface Form {
  name: string; email: string; mobile: string; headline: string; location: string; bio: string;
  skills: string; role: 'member' | 'recruiter'; mentor: boolean; sendWelcome: boolean;
}
const EMPTY: Form = { name: '', email: '', mobile: '', headline: '', location: '', bio: '', skills: '', role: 'member', mentor: false, sendWelcome: true };

function Field({ label, children, wide, error }: { label: string; children: ReactNode; wide?: boolean; error?: string }) {
  return (
    <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}>
      <span>{label}</span>{children}
      {error && <small className="aa-cv__err">{error}</small>}
    </label>
  );
}

export function CreateFromCvPage({ goUsers, mode = 'admin', onPutForward }: {
  goUsers: () => void;
  mode?: 'admin' | 'partner';
  onPutForward?: (u: AuthUser) => void;
}) {
  const { api } = useAuth();
  const partner = mode === 'partner';
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [ct, setCt] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [experience, setExperience] = useState<Experience[]>([]);
  const [education, setEducation] = useState<Education[]>([]);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [done, setDone] = useState<{ user: AuthUser; emailed: boolean; cv: boolean } | null>(null);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(''); setNote(''); setFields({});
    let type: string;
    try { type = uploadContentType(f, 'cv'); } catch (e) { setError((e as Error).message); return; }
    setFile(f); setCt(type); setParsing(true);
    try {
      const { parsed } = await api.parseCv(f, type);
      setForm((cur) => ({
        ...cur,
        name: parsed.name || cur.name, email: parsed.email || cur.email, mobile: parsed.phone || cur.mobile,
        headline: parsed.headline || cur.headline, location: parsed.location || cur.location,
        bio: parsed.summary || cur.bio, skills: parsed.skills.length ? parsed.skills.join(', ') : cur.skills,
      }));
      setExperience(parsed.experience ?? []);
      setEducation(parsed.education ?? []);
      setNote(parsed.lowConfidence
        ? 'Little text was found in this file (a scanned PDF?). Fill in the details by hand.'
        : `Read ${f.name}. Check the details before creating the profile.`);
    } catch (e) {
      setNote('Couldn’t read this CV automatically. Fill in the details by hand; the file will still be attached.');
      console.warn(e);
    } finally { setParsing(false); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true); setError(''); setFields({});
    try {
      const skills = form.skills.split(',').map((s) => s.trim()).filter(Boolean);
      const input = {
        name: form.name, email: form.email, role: partner ? 'member' as const : form.role, mentor: partner ? false : form.mentor, headline: form.headline,
        bio: form.bio, location: form.location, mobile: form.mobile, skills, experience, education, sendWelcome: form.sendWelcome,
      };
      const res = partner ? await api.recruiterCreateCandidate(input) : await api.adminCreateFromCv(input);
      let cv = false;
      if (file) {
        try { await (partner ? api.recruiterAttachCandidateCv : api.adminAttachCv)(res.user.id, file, ct, file.name); cv = true; }
        catch (err) { setError(`Profile created, but the CV file couldn’t be attached: ${(err as Error).message}`); }
      }
      setDone({ user: res.user, emailed: res.emailed, cv });
    } catch (err) {
      const x = err as Error & { body?: { fields?: Record<string, string> }; fields?: Record<string, string> };
      setFields(x.body?.fields ?? x.fields ?? {});
      setError(x.message || 'Couldn’t create the profile.');
    } finally { setSaving(false); }
  }

  function reset() {
    setFile(null); setCt(''); setForm(EMPTY); setExperience([]); setEducation([]);
    setError(''); setNote(''); setFields({}); setDone(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  if (done) {
    return (
      <div className="aa-card aa-cv" data-testid="cv-create-done">
        <div className="aa-form">
          <h3 className="aa-cv__title">Profile created for {done.user.name}</h3>
          <p className="aa-form__hint">
            {done.user.name} can sign in at <code>/login</code> with <strong>{done.user.email}</strong>; we email a one-time code, no password needed.
          </p>
          <ul className="aa-cv__facts">
            <li>{done.cv ? '✓ CV attached to their profile' : '– No CV file attached'}</li>
            <li>{done.emailed ? '✓ Welcome email sent' : '– No welcome email sent'}</li>
          </ul>
          {error && <p className="aa-msg">{error}</p>}
          <div className="aa-form__actions">
            <button type="button" className="aa-btn" onClick={reset} data-testid="cv-create-another">Create another</button>
            {partner && onPutForward
              ? <button type="button" className="aa-btn aa-btn--primary" onClick={() => onPutForward(done.user)} data-testid="cv-put-forward">Put forward for jobs</button>
              : <button type="button" className="aa-btn aa-btn--primary" onClick={goUsers}>{partner ? 'Talent Pool' : 'View users'}</button>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <form className="aa-card aa-cv" onSubmit={submit} data-testid="cv-create">
      <div className="aa-form">
        <p className="aa-form__hint">
          Upload a CV (PDF, DOC, DOCX or TXT, up to 5 MB). We read it and fill the form; check it, then create the account.
          {partner ? ' The candidate gets a job seeker account and signs in with their email and a one-time code. If the email is already on huddlex, find them in the Talent Pool instead.' : ' The member signs in with their email and a one-time code.'}
        </p>
        <div
          className={`aa-cv__drop${parsing ? ' is-busy' : ''}`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void pick(e.dataTransfer.files[0]); }}
        >
          <input ref={inputRef} type="file" accept=".pdf,.doc,.docx,.txt" hidden data-testid="cv-create-file"
            onChange={(e) => void pick(e.target.files?.[0])} />
          <button type="button" className="aa-btn" onClick={() => inputRef.current?.click()} disabled={parsing}>
            {file ? 'Choose another CV' : 'Choose CV file'}
          </button>
          <span className="aa-cv__file">{parsing ? 'Reading CV…' : file ? file.name : 'or drop it here'}</span>
        </div>
        {note && <p className="aa-form__hint" data-testid="cv-create-note">{note}</p>}

        <div className="aa-form__grid">
          <Field label="Full name *" error={fields.name}>
            <input value={form.name} onChange={(e) => set('name', e.target.value)} required minLength={2} maxLength={40} data-testid="cv-name" />
          </Field>
          <Field label="Email (they sign in with it) *" error={fields.email}>
            <input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} required data-testid="cv-email" />
          </Field>
          <Field label="Mobile">
            <input value={form.mobile} onChange={(e) => set('mobile', e.target.value)} maxLength={40} />
          </Field>
          <Field label="Headline">
            <input value={form.headline} onChange={(e) => set('headline', e.target.value)} maxLength={200} data-testid="cv-headline" />
          </Field>
          <Field label="Location">
            <input value={form.location} onChange={(e) => set('location', e.target.value)} maxLength={120} />
          </Field>
          {!partner && (
            <Field label="Account type">
              <select value={form.role} onChange={(e) => set('role', e.target.value as Form['role'])}>
                <option value="member">Job Seeker</option>
                <option value="recruiter">Talent Partner</option>
              </select>
            </Field>
          )}
          <Field label="Skills (comma separated)" wide>
            <input value={form.skills} onChange={(e) => set('skills', e.target.value)} data-testid="cv-skills" />
          </Field>
          <Field label="About" wide>
            <textarea rows={4} value={form.bio} onChange={(e) => set('bio', e.target.value)} maxLength={2000} />
          </Field>
        </div>
        {(experience.length > 0 || education.length > 0) && (
          <p className="aa-form__hint">
            From the CV: {experience.length} experience {experience.length === 1 ? 'entry' : 'entries'}, {education.length} education {education.length === 1 ? 'entry' : 'entries'}. They can edit these on their profile.
          </p>
        )}
        <div className="aa-cv__checks">
          {!partner && <label><input type="checkbox" checked={form.mentor} onChange={(e) => set('mentor', e.target.checked)} /> Also a Mentor</label>}
          <label><input type="checkbox" checked={form.sendWelcome} onChange={(e) => set('sendWelcome', e.target.checked)} /> Email them how to sign in</label>
        </div>
        {error && <p className="aa-msg" role="alert">{error}</p>}
        <div className="aa-form__actions">
          <button type="button" className="aa-btn" onClick={reset} disabled={saving}>Clear</button>
          <button type="submit" className="aa-btn aa-btn--primary" disabled={saving || parsing} data-testid="cv-create-submit">
            {saving ? 'Creating…' : partner ? 'Create candidate' : 'Create profile'}
          </button>
        </div>
      </div>
    </form>
  );
}
