import { ApiError, profileCompletion, type Education, type Experience, type Profile } from '@vca/shared';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { cvErrorText, useProfile } from '../../profile/ProfileContext';
import { uploadFile } from '../../upload';
import { Line } from '../Line';
import { ProfileAvatar } from './common';

type Msg = { ok: boolean; text: string } | null;
type ProfileTab = 'account' | 'basics' | 'exp_edu' | 'preferences' | 'security' | 'privacy';
const toList = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function ProfessionalProfile({ profileTab, onCompletionChange, onEditCv }: { profileTab: ProfileTab; onCompletionChange: (completion: number) => void; onEditCv?: () => void }) {
  const { api, user } = useAuth();
  const [p, setP] = useState<Profile | null>(null);
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [location, setLocation] = useState('');
  const [expectedSalary, setExpectedSalary] = useState('');
  const [mobile, setMobile] = useState('');
  const [skills, setSkills] = useState('');
  const [focus, setFocus] = useState('');
  const [mentor, setMentor] = useState(false);
  const [mentee, setMentee] = useState(false);
  const [openToReferrals, setOpenToReferrals] = useState(false);
  const [experience, setExperience] = useState<Experience[]>([]);
  const [education, setEducation] = useState<Education[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  const [busyPhoto, setBusyPhoto] = useState(false);
  const [busyCv, setBusyCv] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const cvInput = useRef<HTMLInputElement>(null);

  const fill = (prof: Profile) => {
    setP(prof);
    setHeadline(prof.headline ?? '');
    setBio(prof.bio ?? '');
    setLocation(prof.location ?? '');
    setExpectedSalary(prof.expectedSalary ?? '');
    setMobile(prof.mobile ?? '');
    setSkills((prof.skills ?? []).join(', '));
    setFocus((prof.focusAreas ?? []).join(', '));
    setMentor(!!prof.mentor);
    setMentee(!!prof.mentee);
    setOpenToReferrals(!!prof.openToReferrals);
    setExperience(prof.experience ?? []);
    setEducation(prof.education ?? []);
  };

  // Seed the form from the shared profile once it arrives. Later refreshes (tab focus)
  // don't overwrite the form, so unsaved edits are never lost.
  const { profile: shared, save: saveShared, uploadCv, replace, syncMainCv } = useProfile();
  useEffect(() => {
    if (shared && !p) fill(shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed once
  }, [shared]);

  const fields = () => ({
    headline,
    bio,
    location,
    expectedSalary,
    mobile,
    skills: toList(skills),
    focusAreas: toList(focus),
    mentor,
    mentee,
    openToReferrals,
    experience: experience.filter((e) => e.title || e.company),
    education: education.filter((e) => e.school || e.degree),
  });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      const saved = await saveShared(fields());
      fill(saved);
      await syncMainCv(saved); // the main CV in My CVs gets the same content (design kept)
      setMsg({ ok: true, text: 'Profile saved. Your CV in My CVs is updated too.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : "Couldn't save your profile." });
    } finally {
      setSaving(false);
    }
  };

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyPhoto(true);
    setMsg(null);
    try {
      const photoKey = await uploadFile(api, 'photo', file);
      const { profile } = await api.saveProfile({ ...fields(), photoKey });
      replace(profile); // shared copy + avatars everywhere
      fill(profile);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof ApiError ? err.message : (err as Error).message });
    } finally {
      setBusyPhoto(false);
      if (photoInput.current) photoInput.current.value = '';
    }
  };

  // Read the CV, fill every empty field from it (the form's current values win),
  // upload and save — one step, and every screen sees the result immediately.
  const onCv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusyCv(true);
    setMsg(null);
    try {
      const { profile, filled, lowConfidence } = await uploadCv(file, fields());
      fill(profile);
      if (filled.length) setMsg({ ok: true, text: `CV uploaded and saved. Filled in from your CV: ${filled.join(', ')}. Check the details below.` });
      else if (lowConfidence) setMsg({ ok: true, text: 'CV uploaded and saved, but we couldn’t read details from it automatically, add them below and Save.' });
      else setMsg({ ok: true, text: 'CV uploaded and saved. Your profile already had these details, so nothing was changed.' });
    } catch (err) {
      setMsg({ ok: false, text: cvErrorText(err) });
    } finally {
      setBusyCv(false);
      if (cvInput.current) cvInput.current.value = '';
    }
  };

  const setExp = (i: number, patch: Partial<Experience>) => setExperience((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setEdu = (i: number, patch: Partial<Education>) => setEducation((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const completion = profileCompletion({ headline, bio, location, skills: toList(skills), experience, education, hasCv: !!p?.hasCv });
  const showBasics = profileTab === 'basics';
  const showExperience = profileTab === 'exp_edu';

  useEffect(() => {
    onCompletionChange(completion);
  }, [completion, onCompletionChange]);

  if (!p || !user || (!showBasics && !showExperience)) return null;

  return (
    <form className="card pp-profile-form" onSubmit={save} noValidate aria-labelledby="pp-h">
      <header className="card__head">
        <div>
          <h2 id="pp-h">Your professional profile</h2>
          <p>This is what members see. Private details (email, mobile, salary expectation, CV) show only to accepted connections.</p>
        </div>
      </header>

      {showBasics && <section className="pp-section" id="sec-basics">
        <div className="pp-section__head"><h3>Basics</h3><span className="pp-section__hint">Your photo, headline and summary</span></div>
        <div className="pp-photo">
          <ProfileAvatar profile={{ userId: user.id, name: user.name, photoUrl: p.photoUrl }} size={72} />
          <div>
            <button type="button" className="btn btn--secondary btn--small" disabled={busyPhoto} onClick={() => photoInput.current?.click()}>
              {busyPhoto ? 'Uploading…' : p.photoUrl ? 'Change photo' : 'Upload photo'}
            </button>
            <input ref={photoInput} type="file" accept="image/*" hidden onChange={(e) => void onPhoto(e)} />
          </div>
        </div>
        <div className="card__grid">
          <Line name="headline" label="Job role / headline" type="text" autoComplete="off" value={headline} onChange={setHeadline} />
          <Line name="location" label="Location" type="text" autoComplete="off" value={location} onChange={setLocation} />
          <Line name="expected-salary" label="Expected salary" type="text" autoComplete="off" value={expectedSalary} onChange={setExpectedSalary} placeholder="e.g. 120,000 USD per year" />
        </div>
        <label className="line pp-bio">
          <span>About you</span>
          <textarea className="pp-textarea" value={bio} onChange={(e) => setBio(e.target.value)} rows={3} placeholder="A short bio" />
        </label>
      </section>}

      {/* ─ Section: Contact ─ */}
      {showBasics && <section className="pp-section" id="sec-contact">
        <div className="pp-section__head"><h3>Contact</h3><span className="pp-section__hint">Mobile is shown only to accepted connections</span></div>
        <div className="card__grid">
          <Line name="mobile" label="Mobile (private)" type="text" autoComplete="off" value={mobile} onChange={setMobile} />
        </div>
      </section>}

      {/* ─ Section: Skills & interests ─ */}
      {showBasics && <section className="pp-section" id="sec-skills">
        <div className="pp-section__head"><h3>Skills &amp; interests</h3><span className="pp-section__hint">Skills power your job matches</span></div>
        <div className="card__grid">
          <Line name="skills" label="Skills (comma separated)" type="text" autoComplete="off" value={skills} onChange={setSkills} />
          <Line name="focus" label="Focus areas (comma separated)" type="text" autoComplete="off" value={focus} onChange={setFocus} />
        </div>
        <div className="pp-flags">
          <label><input type="checkbox" checked={mentee} onChange={(e) => setMentee(e.target.checked)} /> I&apos;m looking for mentorship</label>
          <label><input type="checkbox" checked={mentor} onChange={(e) => setMentor(e.target.checked)} /> I&apos;m available as a mentor</label>
          <label><input type="checkbox" checked={openToReferrals} onChange={(e) => setOpenToReferrals(e.target.checked)} /> I&apos;m open to referrals</label>
        </div>
      </section>}

      {/* ─ Section: CV / Resume ─ */}
      {showBasics && <section className="pp-section" id="sec-cv">
        <div className="pp-section__head"><h3>CV / Resume</h3><span className="pp-section__hint">Upload once: the same CV is used on your profile, in My CVs, Job match and Jobs</span></div>
        <div className="pp-cv">
          <span>
            {p.hasCv ? 'CV: ' : 'No CV uploaded'}
            {p.hasCv && p.cvUrl ? (
              <a href={p.cvUrl} target="_blank" rel="noopener noreferrer">{p.cvName || 'View CV'}</a>
            ) : p.hasCv ? (
              p.cvName || 'uploaded'
            ) : null}
          </span>
          <button type="button" className="btn btn--secondary btn--small" disabled={busyCv} onClick={() => cvInput.current?.click()} title="We'll read your CV and pre-fill your profile for you to review">
            {busyCv ? 'Reading CV…' : p.hasCv ? 'Replace CV' : 'Upload CV'}
          </button>
          {p.hasCv && onEditCv && (
            <button type="button" className="btn btn--secondary btn--small" onClick={onEditCv} data-testid="profile-edit-cv" title="Edit your CV's sections; its design stays the same">Edit my CV</button>
          )}
          <input ref={cvInput} type="file" accept=".pdf,.doc,.docx,.txt" hidden onChange={(e) => void onCv(e)} />
        </div>
      </section>}

      {/* ─ Section: Experience ─ */}
      {showExperience && <section className="pp-section pp-repeat" id="sec-experience">
        <div className="pp-section__head"><h3>Experience</h3><span className="pp-section__hint">{experience.length} entr{experience.length === 1 ? 'y' : 'ies'}</span></div>
        {experience.map((x, i) => (
          <div className="pp-entry" key={i}>
            <div className="pp-row">
              <input placeholder="Title" value={x.title} onChange={(e) => setExp(i, { title: e.target.value })} />
              <input placeholder="Company" value={x.company} onChange={(e) => setExp(i, { company: e.target.value })} />
              <input placeholder="From" value={x.start} onChange={(e) => setExp(i, { start: e.target.value })} />
              <input placeholder="To" value={x.end} onChange={(e) => setExp(i, { end: e.target.value })} />
              <button type="button" className="link-btn" onClick={() => setExperience((xs) => xs.filter((_, j) => j !== i))}>Remove</button>
            </div>
            <textarea className="pp-textarea pp-entry__desc" rows={2} placeholder="What you did there (optional)" value={x.description ?? ''} onChange={(e) => setExp(i, { description: e.target.value })} />
          </div>
        ))}
        <button type="button" className="link-btn" onClick={() => setExperience((xs) => [...xs, { title: '', company: '', start: '', end: '', description: '' }])}>
          + Add experience
        </button>
      </section>}

      {/* ─ Section: Education ─ */}
      {showExperience && <section className="pp-section pp-repeat" id="sec-education">
        <div className="pp-section__head"><h3>Education</h3><span className="pp-section__hint">{education.length} entr{education.length === 1 ? 'y' : 'ies'}</span></div>
        {education.map((x, i) => (
          <div className="pp-row" key={i}>
            <input placeholder="School" value={x.school} onChange={(e) => setEdu(i, { school: e.target.value })} />
            <input placeholder="Degree" value={x.degree} onChange={(e) => setEdu(i, { degree: e.target.value })} />
            <input placeholder="Year" value={x.year} onChange={(e) => setEdu(i, { year: e.target.value })} />
            <button type="button" className="link-btn" onClick={() => setEducation((xs) => xs.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <button type="button" className="link-btn" onClick={() => setEducation((xs) => [...xs, { school: '', degree: '', year: '' }])}>
          + Add education
        </button>
      </section>}

      <div className="pp-save">
        {msg && <p className={`form-msg${msg.ok ? ' form-msg--ok' : ''}`} role="status">{msg.text}</p>}
        <button className="btn btn--primary" type="submit" disabled={saving} data-testid="save-professional">
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </form>
  );
}
