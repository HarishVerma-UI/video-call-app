// One door in: passwordless sign-in and onboarding with a 6-digit email code.
//
//   1 Email  → POST /api/auth/email-code
//   2 Code   → POST /api/auth/email-code/verify
//                existing account → signed in → 5
//                new email        → sign-up ticket → 3
//   3 Role   → Talent Partner (no CV; admin approves access) → account → 5
//              Mentor / Job Seeker → 4
//   4 CV     → read with the ticket (POST /api/profile/cv/parse, X-Signup-Ticket),
//              edit what was found, then POST /api/auth/email-signup and save the profile
//   5 Welcome → the app takes over
import { ApiError, type Education, type Experience } from '@vca/shared';
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type FormEvent, type KeyboardEvent } from 'react';
import { useAuth } from '../auth/AuthContext';
import { toInput } from '../profile/ProfileContext';
import { uploadContentType, uploadFile } from '../upload';
import { atsScore, atsTone } from './career/ats';
import { Line } from './Line';

type Step = 'email' | 'code' | 'role' | 'cv' | 'done';
type Role = 'recruiter' | 'mentor' | 'member';
type CvPhase = 'pick' | 'reading' | 'review';
type Fields = Partial<Record<'email' | 'code' | 'name' | 'consent' | 'cv' | 'recruiterCompany' | 'recruiterWebsite' | 'recruiterReason', string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const RESEND_SEC = 30;
/** Same rule as the server: 2–40 characters; letters (any language), spaces and . ' - only. */
export const NAME_MAX = 40;
export function nameProblem(raw: string): string | null {
  const n = raw.trim().replace(/\s+/g, ' ');
  if (n.length < 2) return 'Add your name, at least 2 characters.';
  if (n.length > NAME_MAX) return `Keep your name to ${NAME_MAX} characters or fewer.`;
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(n)) return 'Use letters only, plus spaces, dots, hyphens or apostrophes.';
  return null;
}

const READ_STAGES = ['Reading your file', 'Pulling out the text', 'Finding your skills and roles', 'Scoring your CV'];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ha•••@gmail.com */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return email;
  return `${local.slice(0, Math.min(2, local.length))}•••@${domain}`;
}

const SAMPLE_CV = [
  'Asha Rao', 'Senior Frontend Engineer', 'asha.rao@example.com | +91 98765 43210 | Bengaluru', '',
  'SUMMARY', 'Frontend engineer with 7 years building fast, accessible web apps in Angular and React. Led a design-system rollout used by 40 engineers and cut page load time by 35%.', '',
  'SKILLS', 'Angular, React, TypeScript, RxJS, Node.js, Storybook, Jest, CSS, Accessibility', '',
  'EXPERIENCE',
  'Senior Frontend Engineer - Acme Tech (2021 - Present)', 'Led migration from Angular 12 to 17 across 6 apps with zero downtime', 'Cut bundle size by 30% with lazy loading', '',
  'Frontend Engineer - Brightlabs (2018 - 2021)', 'Built a component library adopted by 5 product teams', '',
  'EDUCATION', 'B.Tech Computer Science - VIT University - 2018', '',
].join('\n');

export type OtpProgress = { step: 'email' | 'code' | 'role' | 'cv' | 'done'; signingUp: boolean };

export function OtpAuth({ tab, initialEmail, initialName, initialRole, onMessage, onProgress }: {
  /** Sign-in tab shows the 3-step fast track; create-account shows the 4-step onboarding. */
  tab: 'login' | 'register';
  initialEmail: string;
  initialName: string;
  initialRole: Role;
  onMessage: (text: string | null) => void;
  /** Which step is showing, so the page around it can match its heading and links. */
  onProgress?: (p: OtpProgress) => void;
}) {
  const { api, verifyEmailCode, emailSignup } = useAuth();
  const [step, setStep] = useState<Step>('email');
  const [track, setTrack] = useState<'returning' | 'new' | null>(null);
  useEffect(() => { onProgress?.({ step, signingUp: track === 'new' }); }, [step, track, onProgress]);
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(() => Array(6).fill(''));
  // Latest digits, also between two key presses that arrive before a re-render.
  const digitsRef = useRef(digits);
  digitsRef.current = digits;
  const [shake, setShake] = useState(0);
  const [devCode, setDevCode] = useState('');
  const [ticket, setTicket] = useState('');
  const [resendIn, setResendIn] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Fields>({});
  // new accounts
  const [role, setRole] = useState<Role | null>(initialRole === 'recruiter' ? 'recruiter' : null);
  const [name, setName] = useState(initialName);
  const [company, setCompany] = useState('');
  const [website, setWebsite] = useState('');
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  // CV
  const [cvPhase, setCvPhase] = useState<CvPhase>('pick');
  const [cvFile, setCvFile] = useState<File | null>(null);
  const [stage, setStage] = useState(0);
  const [dragOver, setDragOver] = useState(false);
  const [headline, setHeadline] = useState('');
  const [summary, setSummary] = useState('');
  const [location, setLocation] = useState('');
  const [phone, setPhone] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState('');
  const [experience, setExperience] = useState<Experience[]>([]);
  const [education, setEducation] = useState<Education[]>([]);
  const [lowConfidence, setLowConfidence] = useState(false);
  // welcome
  const [welcome, setWelcome] = useState<{ title: string; detail: string } | null>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const fileInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);
  // Focus the first box when the code step opens, unless the person is already typing in one.
  useEffect(() => {
    if (step !== 'code') return;
    const t = setTimeout(() => { if (!boxes.current.includes(document.activeElement as HTMLInputElement)) boxes.current[0]?.focus(); }, 40);
    return () => clearTimeout(t);
  }, [step]);

  const fail = (err: unknown) => {
    if (err instanceof ApiError) {
      setErrors((err.fields ?? {}) as Fields);
      onMessage(err.message);
      if (err.code === 'ticket-invalid') restart();
    } else onMessage((err as Error)?.message ?? 'Something went wrong. Please try again.');
  };
  const restart = () => { setStep('email'); setTrack(null); setTicket(''); setCvPhase('pick'); };

  /* ---------- 1 · email ---------- */
  const sendCode = async (ev?: FormEvent) => {
    ev?.preventDefault();
    onMessage(null);
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) { setErrors({ email: 'Enter an email like name@example.com.' }); return; }
    setErrors({});
    setBusy(true);
    try {
      const r = await api.emailCode({ email: e });
      setEmail(e);
      setDevCode(r.devCode ?? '');
      setDigits(Array(6).fill(''));
      setResendIn(RESEND_SEC);
      setStep('code');
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  };

  /* ---------- 2 · code ---------- */
  const verify = async (code = digits.join('')) => {
    onMessage(null);
    if (code.length !== 6) { setErrors({ code: 'Enter all 6 digits.' }); setShake((n) => n + 1); return; }
    setErrors({});
    setBusy(true);
    try {
      const t = await verifyEmailCode(email, code, undefined, async () => {
        setTrack('returning');
        // On "Create account" with an email that is already registered, say so: no
        // second account is made, they are simply signed in. (Before the code is
        // checked we don't reveal whether an email is registered.)
        const existing = tab === 'register';
        setWelcome(existing
          ? { title: 'You already have an account', detail: `${email} is already registered, so we signed you in instead of creating a new account. Opening your workspace…` }
          : { title: 'Welcome back!', detail: 'You’re signed in. Opening your workspace…' });
        setStep('done');
        await sleep(existing ? 2600 : 900);
      });
      if (t) {
        setTicket(t);
        setTrack('new');
        setStep('role');
        setBusy(false);
      }
    } catch (err) {
      setBusy(false);
      setDigits(Array(6).fill(''));
      setShake((n) => n + 1);
      setTimeout(() => boxes.current[0]?.focus(), 30);
      fail(err);
    }
  };

  const setDigit = (i: number, raw: string) => {
    const v = raw.replace(/\D/g, '');
    if (v.length > 1) { fill(v); return; } // typed or autofilled several digits at once
    // Read the latest digits from the ref: fast typing can deliver two keys before React re-renders.
    const next = [...digitsRef.current];
    next[i] = v;
    digitsRef.current = next;
    setDigits(next);
    if (v && i < 5) boxes.current[i + 1]?.focus();
    if (v && next.every(Boolean)) void verify(next.join(''));
  };
  const fill = (text: string) => {
    const v = text.replace(/\D/g, '').slice(0, 6).split('');
    if (!v.length) return;
    const next = Array(6).fill('').map((_, i) => v[i] ?? '');
    digitsRef.current = next;
    setDigits(next);
    boxes.current[Math.min(v.length, 5)]?.focus();
    if (v.length === 6) void verify(next.join(''));
  };
  const onPaste = (e: ClipboardEvent) => { e.preventDefault(); fill(e.clipboardData.getData('text')); };
  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      const next = [...digits];
      next[i - 1] = '';
      setDigits(next);
      boxes.current[i - 1]?.focus();
      e.preventDefault();
    }
    if (e.key === 'ArrowLeft' && i > 0) boxes.current[i - 1]?.focus();
    if (e.key === 'ArrowRight' && i < 5) boxes.current[i + 1]?.focus();
  };

  /* ---------- 3 · role ---------- */
  const recruiterSignUp = async (ev: FormEvent) => {
    ev.preventDefault();
    onMessage(null);
    const e: Fields = {};
    const badName = nameProblem(name);
    if (badName) e.name = badName;
    if (company.trim().length < 2) e.recruiterCompany = 'Enter your company or organization.';
    if (reason.trim().length < 10) e.recruiterReason = 'Tell us a little more about your recruiting work.';
    if (!consent) e.consent = 'Please confirm you are 18 or older and agree to the Terms and Privacy Policy.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await emailSignup({
        ticket, name: name.trim(), consent: true, applyAsRecruiter: true,
        recruiterApplication: { company: company.trim(), website: website.trim(), reason: reason.trim() },
      }, async () => {
        setWelcome({ title: `Welcome, ${name.trim().split(' ')[0]}!`, detail: 'Your talent partner access is pending review. We’ll email you when it’s approved. Until then you can use huddlex as a job seeker.' });
        setStep('done');
        await sleep(1600);
      });
    } catch (err) { setBusy(false); fail(err); }
  };

  /* ---------- 4 · CV ---------- */
  const readCv = async (file: File) => {
    onMessage(null);
    let contentType: string;
    try { contentType = uploadContentType(file, 'cv'); } catch (err) { setErrors({ cv: (err as Error).message }); return; }
    setErrors({});
    setCvFile(file);
    setCvPhase('reading');
    setStage(0);
    // The stages track the real request: they move on a timer while it runs and
    // finish as soon as it's back (never before).
    let done = false;
    const ticker = (async () => {
      for (let s = 1; s < READ_STAGES.length - 1 && !done; s++) { await sleep(650); if (!done) setStage(s); }
    })();
    try {
      const { parsed } = await api.parseCv(file, contentType, { ticket });
      done = true;
      await ticker;
      setStage(READ_STAGES.length - 1);
      await sleep(450);
      if (parsed.name && !name.trim()) setName(parsed.name);
      setHeadline(parsed.headline ?? '');
      setSummary(parsed.summary ?? '');
      setLocation(parsed.location ?? '');
      setPhone(parsed.phone ?? '');
      setSkills(parsed.skills ?? []);
      setExperience((parsed.experience ?? []).filter((x) => x.title || x.company));
      setEducation((parsed.education ?? []).filter((x) => x.school || x.degree));
      setLowConfidence(!!parsed.lowConfidence);
      setCvPhase('review');
    } catch (err) {
      done = true;
      setCvFile(null);
      setCvPhase('pick');
      fail(err);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void readCv(f);
  };
  const sampleCv = () => void readCv(new File([SAMPLE_CV], 'sample-cv.txt', { type: 'text/plain' }));
  const skipCv = () => { setCvFile(null); setCvPhase('review'); onMessage(null); };
  // "Selenium, API Testing" (typed or pasted) adds two skills, not one.
  const addSkill = (raw = skillDraft) => {
    const next = [...skills];
    for (const part of raw.split(/[,;\n]/)) {
      const s = part.trim().slice(0, 60);
      if (s && !next.some((x) => x.toLowerCase() === s.toLowerCase())) next.push(s);
    }
    setSkills(next.slice(0, 40));
    setSkillDraft('');
  };

  const ats = atsScore(
    { name, title: headline, email, phone, location, summary, skills, experience, education },
    { hasUploadedCV: !!cvFile },
  );

  const finish = async (ev: FormEvent) => {
    ev.preventDefault();
    onMessage(null);
    const e: Fields = {};
    const badName = nameProblem(name);
    if (badName) e.name = badName;
    if (!consent) e.consent = 'Please confirm you are 18 or older and agree to the Terms and Privacy Policy.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await emailSignup({ ticket, name: name.trim(), consent: true }, async () => {
        // The account exists now; fill the profile. A failure here must not block sign-in.
        try {
          const { profile } = await api.myProfile();
          const cvKey = cvFile ? await uploadFile(api, 'cv', cvFile) : undefined;
          await api.saveProfile({
            ...toInput(profile),
            headline: headline.trim(), bio: summary.trim(), location: location.trim(), mobile: phone.trim(),
            skills, experience, education, mentor: role === 'mentor',
            ...(cvKey && cvFile ? { cvKey, cvName: cvFile.name } : {}),
          });
        } catch {
          // Everything can be added from the profile page.
        }
        setWelcome({
          title: `Welcome, ${name.trim().split(' ')[0]}!`,
          detail: role === 'mentor'
            ? `Your mentor profile is ready${cvFile ? `, with an ATS score of ${ats.score}/100` : ''}.`
            : cvFile ? `Your profile is ready. ATS score ${ats.score}/100.` : 'Your account is ready. Add your CV any time from your profile.',
        });
        setStep('done');
        await sleep(1300);
      });
    } catch (err) { setBusy(false); fail(err); }
  };

  /* ---------- progress pills ---------- */
  const isNew = track === 'new' || (track === null && tab === 'register');
  const pills: [string, Step[]][] = isNew
    ? [['Email', ['email']], ['Code', ['code']], ['Role', ['role']], [role === 'recruiter' ? 'Details' : 'CV', ['cv', 'done']]]
    : [['Email', ['email']], ['Code', ['code']], ['Welcome', ['done']]];
  const order: Step[] = ['email', 'code', 'role', 'cv', 'done'];
  const at = pills.findIndex(([, s]) => s.includes(step));
  const current = at === -1 ? pills.findIndex(([, s]) => order.indexOf(s[0]) > order.indexOf(step)) : at;

  return (
    <div className="otp" data-testid="email-code">
      <ol className="otp__pills" aria-label={isNew ? '4-step onboarding' : '3-step sign-in'}>
        {pills.map(([label], i) => (
          <li key={label} className={step === 'done' || i < current ? 'is-done' : i === current ? 'is-on' : ''} aria-current={i === current && step !== 'done' ? 'step' : undefined}>
            <span aria-hidden="true">{step === 'done' || i < current ? '✓' : i + 1}</span>{label}
          </li>
        ))}
      </ol>

      {step === 'email' && (
        <form className="otp__step" onSubmit={sendCode} noValidate key="email">
          <Line name="code-email" label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={errors.email} />
          <button className="btn btn--primary btn--wide" type="submit" disabled={busy} data-testid="code-send">
            {busy ? 'Sending…' : 'Send my code'}
          </button>
          <p className="otp__hint">
            {tab === 'login'
              ? 'We’ll email you a 6-digit code. No password needed.'
              : 'We’ll email you a 6-digit code to check it’s you. Then pick your role and add your CV.'}
          </p>
        </form>
      )}

      {step === 'code' && (
        <form className="otp__step" onSubmit={(e) => { e.preventDefault(); void verify(); }} noValidate key="code">
          <div className="otp__sentto">
            <span>Code sent to <strong data-testid="code-email-shown" title={email}>{maskEmail(email)}</strong></span>
            <button type="button" className="link-btn" onClick={() => { setStep('email'); onMessage(null); }}>Change</button>
          </div>
          {devCode && (
            <p className="otp__dev" data-testid="code-dev">Demo mode: email isn’t set up on this server, so here’s your code: <strong>{devCode}</strong></p>
          )}
          <div key={shake} className={`otp__boxes${errors.code ? ' has-error' : ''}${shake ? ' is-shaking' : ''}`} role="group" aria-label="6-digit code" onPaste={onPaste}>
            {digits.map((d, i) => (
              <input
                key={i} ref={(el) => { boxes.current[i] = el; }} value={d} inputMode="numeric" pattern="[0-9]*"
                autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6} aria-label={`Digit ${i + 1}`}
                onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => onKey(i, e)} disabled={busy} data-testid={`code-digit-${i}`}
              />
            ))}
          </div>
          {errors.code && <p className="line__error" role="alert">{errors.code}</p>}
          <button className="btn btn--primary btn--wide" type="submit" disabled={busy || digits.some((d) => !d)} data-testid="code-verify">
            {busy ? 'Checking…' : 'Verify'}
          </button>
          <p className="otp__hint">
            Didn’t get it? Check spam, or{' '}
            {resendIn > 0
              ? <span data-testid="code-resend-wait">send a new code in {resendIn}s</span>
              : <button type="button" className="link-btn" onClick={() => void sendCode()} data-testid="code-resend">send a new code</button>}
            .
          </p>
        </form>
      )}

      {step === 'role' && (
        <div className="otp__step" key="role">
          <p className="otp__ok">✓ {email} is verified. How will you use huddlex?</p>
          <div className="otp__roles" role="radiogroup" aria-label="Choose your role">
            {([
              ['member', 'Job Seeker', 'Find jobs and grow your career', 'CV recommended'],
              ['recruiter', 'Talent Partner', 'For recruiters: post jobs and find candidates', 'No CV needed'],
              ['mentor', 'Mentor', 'Guide others and run sessions', 'CV recommended'],
            ] as const).map(([id, title, desc, tag]) => (
              <button
                key={id} type="button" role="radio" aria-checked={role === id} aria-label={`${title}: ${desc}. ${tag}.`}
                className={`otp__role${role === id ? ' is-on' : ''}`} onClick={() => { setRole(id); setErrors({}); }} data-testid={`role-${id}`}
              >
                <strong>{title}</strong>
                <span>{desc}</span>
                <small className={id === 'recruiter' ? 'otp__tag otp__tag--free' : 'otp__tag'}>{tag}</small>
              </button>
            ))}
          </div>

          {role === 'recruiter' ? (
            <form className="otp__sub" onSubmit={recruiterSignUp} noValidate>
              <p className="otp__hint">Our team reviews talent partner access. You can use huddlex as a job seeker while you wait.</p>
              <Line name="code-name" label="Your name" type="text" autoComplete="name" maxLength={NAME_MAX} value={name} onChange={setName} error={errors.name} />
              <Line name="code-company" label="Company or organization" type="text" autoComplete="organization" value={company} onChange={setCompany} error={errors.recruiterCompany} />
              <Line name="code-website" label="Company website (optional)" type="url" autoComplete="url" value={website} onChange={setWebsite} error={errors.recruiterWebsite} />
              <div className={`line${errors.recruiterReason ? ' line--error' : ''}`}>
                <label htmlFor="code-reason">Why do you need talent partner access?</label>
                <textarea id="code-reason" className="pp-textarea" rows={3} maxLength={1200} value={reason} onChange={(e) => setReason(e.target.value)} />
                <span className="line__rule" />
                {errors.recruiterReason && <p className="line__error">{errors.recruiterReason}</p>}
              </div>
              <Consent checked={consent} onChange={setConsent} error={errors.consent} />
              <button className="btn btn--primary btn--wide" type="submit" disabled={busy} data-testid="code-create">
                {busy ? 'Creating your account…' : 'Create talent partner account'}
              </button>
            </form>
          ) : (
            <button
              type="button" className="btn btn--primary btn--wide" disabled={!role}
              onClick={() => { setStep('cv'); onMessage(null); }} data-testid="role-continue"
            >
              {role ? 'Continue' : 'Choose a role to continue'}
            </button>
          )}
        </div>
      )}

      {step === 'cv' && cvPhase === 'pick' && (
        <div className="otp__step" key="cv-pick">
          <label
            className={`otp__drop${dragOver ? ' is-over' : ''}${errors.cv ? ' has-error' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}
          >
            <strong>Drop your CV here or choose a file</strong>
            <span>PDF, DOC, DOCX or TXT, up to 5 MB. We’ll fill in your profile from it.</span>
            <input
              ref={fileInput} type="file" data-testid="cv-file"
              accept=".pdf,.doc,.docx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void readCv(f); }}
            />
          </label>
          {errors.cv && <p className="line__error" role="alert">{errors.cv}</p>}
          <div className="otp__row">
            {devCode && <button type="button" className="link-btn" onClick={sampleCv} data-testid="cv-sample">Try a sample CV</button>}
            <button type="button" className="link-btn" onClick={skipCv} data-testid="cv-skip">Skip for now</button>
            <button type="button" className="link-btn" onClick={() => setStep('role')}>← Change role</button>
          </div>
        </div>
      )}

      {step === 'cv' && cvPhase === 'reading' && (
        <div className="otp__step" key="cv-reading" aria-live="polite">
          <p className="otp__hint">Reading <strong>{cvFile?.name}</strong></p>
          <ol className="otp__stages" data-testid="cv-reading">
            {READ_STAGES.map((label, i) => (
              <li key={label} className={i < stage ? 'is-done' : i === stage ? 'is-on' : ''}>
                <span aria-hidden="true">{i < stage ? '✓' : i === stage ? <i className="otp__spin" /> : ''}</span>{label}
              </li>
            ))}
          </ol>
        </div>
      )}

      {step === 'cv' && cvPhase === 'review' && (
        <form className="otp__step" onSubmit={finish} noValidate key="cv-review" data-testid="cv-review">
          {cvFile ? (
            <div className="otp__ats" data-testid="ats-badge">
              <span className={`otp__score otp__score--${atsTone(ats.score)}`}>{ats.score}<small>/100</small></span>
              <span>ATS score · {ats.score >= 70 ? 'ready to apply' : 'you can raise it later from your CV page'}</span>
            </div>
          ) : (
            <p className="otp__hint">No CV yet. Add your name now and the rest from your profile later.</p>
          )}
          {cvFile && lowConfidence && <p className="otp__hint">We couldn’t read much from this file. Check the fields below.</p>}
          <Line name="cv-name" label="Full name" type="text" autoComplete="name" maxLength={NAME_MAX} value={name} onChange={setName} error={errors.name} />
          <Line name="cv-headline" label="Headline" type="text" autoComplete="organization-title" value={headline} onChange={setHeadline} />
          {experience.length > 0 && (
            <div className="otp__field">
              <span className="otp__label">Experience</span>
              <ul className="otp__list">
                {experience.map((x, i) => (
                  <li key={`${x.title}-${x.company}-${i}`}>
                    <span><strong>{x.title || 'Role'}</strong>{x.company ? ` · ${x.company}` : ''}{x.start || x.end ? <small> {[x.start, x.end].filter(Boolean).join(' – ')}</small> : null}</span>
                    <button type="button" className="otp__x" aria-label={`Remove ${x.title || 'role'}`} onClick={() => setExperience(experience.filter((_, j) => j !== i))}>×</button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="otp__field">
            <span className="otp__label">Skills</span>
            <div className="otp__tags">
              {skills.map((s) => (
                <span key={s} className="otp__chip">{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => setSkills(skills.filter((x) => x !== s))}>×</button></span>
              ))}
              <input
                className="otp__taginput" value={skillDraft} placeholder="Add a skill" aria-label="Add a skill" data-testid="skill-input"
                onChange={(e) => setSkillDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addSkill(); } }}
                onPaste={(e) => { const text = e.clipboardData.getData('text'); if (/[,;\n]/.test(text)) { e.preventDefault(); addSkill(skillDraft + text); } }}
                onBlur={() => addSkill()}
              />
            </div>
          </div>
          <Consent checked={consent} onChange={setConsent} error={errors.consent} />
          <button className="btn btn--primary btn--wide" type="submit" disabled={busy} data-testid="code-create">
            {busy ? 'Creating your account…' : role === 'mentor' ? 'Create mentor account' : 'Create my account'}
          </button>
          <button type="button" className="link-btn otp__back" onClick={() => { setCvPhase('pick'); setCvFile(null); }} data-testid="cv-change">
            {cvFile ? '← Use a different CV' : '← Add a CV instead'}
          </button>
        </form>
      )}

      {step === 'done' && welcome && (
        <div className="otp__step otp__welcome" key="done" role="status" data-testid="otp-welcome">
          <span className="otp__check" aria-hidden="true">✓</span>
          <h2>{welcome.title}</h2>
          <p>{welcome.detail}</p>
          <i className="otp__spin" aria-label="Opening your workspace" />
        </div>
      )}
    </div>
  );
}

function Consent({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <label className={`auth__consent${error ? ' has-error' : ''}`}>
      <input
        type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="code-consent"
        aria-label="I’m 18 or older and agree to the Terms and Privacy Policy" aria-invalid={!!error}
      />
      {/* not hidden from screen readers: the Terms and Privacy links must stay reachable */}
      <span>I’m 18 or older and agree to the <a href="/terms" target="_blank" rel="noreferrer">Terms</a> and <a href="/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.</span>
      {error && <small role="alert">{error}</small>}
    </label>
  );
}
