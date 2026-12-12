// Admin → Site settings: switches that change the app for everyone.
//   · Resume section: show or hide My CVs, the CV builder, AI CV and Tailor my CV.
//     Hiding it changes nothing else: members still apply to jobs (with a CV they have,
//     one made from their profile, or their profile), and their CVs are kept.
//   · Direct apply: job categories (e.g. Telecalling & BPO) where members apply in one
//     click with their profile CV: no apply popup and no other CV.
import { JOB_CATEGORIES, type JobCategory, type SiteSettings } from '@vca/shared';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { setSiteSettings } from '../../siteSettings';
import { confirmDialog } from '../ConfirmDialog';

export function SiteSettingsPage() {
  const { api } = useAuth();
  const [s, setS] = useState<SiteSettings | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.adminSiteSettings().then(setS).catch((e) => setMsg({ ok: false, text: e instanceof Error ? e.message : 'Couldn’t load the settings.' })); }, [api]);

  const flipResume = async () => {
    if (!s) return;
    const on = !s.resume;
    const ok = await confirmDialog(on ? {
      title: 'Show the Resume section?',
      message: 'Members see Resume in the menu again, with My CVs, the CV builder, AI CV and Tailor my CV. Their CVs are all still there.',
      confirmLabel: 'Show Resume',
    } : {
      title: 'Hide the Resume section for everyone?',
      message: 'Resume leaves the menu and Tailor my CV leaves Jobs. Applying to jobs keeps working: members send a CV they already have, one made from their profile, or their profile. Nobody’s CVs are deleted.',
      confirmLabel: 'Hide Resume', danger: true,
    });
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      const next = await api.adminSaveSiteSettings({ resume: on });
      setS(next);
      setSiteSettings(next);
      setMsg({ ok: true, text: on ? 'The Resume section is shown again.' : 'The Resume section is hidden. Members see it on their next page load.' });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Couldn’t save.' }); }
    finally { setBusy(false); }
  };

  /** Call transcripts and AI session reports: simple on/off switches with a confirmation. */
  const flipCallFeature = async (key: 'callTranscripts' | 'sessionReports') => {
    if (!s) return;
    const on = !s[key];
    const copy = key === 'callTranscripts'
      ? (on ? { title: 'Turn on call transcripts?', message: 'Members can turn on live captions and a transcript in video calls. Mentor session calls start with it on, so the session report can be written.', confirmLabel: 'Turn on' }
        : { title: 'Turn off call transcripts?', message: 'No captions and no transcript in any call, including mentor sessions. Without a transcript, no new session reports are written.', confirmLabel: 'Turn off', danger: true })
      : (on ? { title: 'Turn on AI session reports?', message: 'After each 1:1 mentor session, AI writes a 2–3 page report from the call transcript and emails it to the mentor and mentee as a PDF.', confirmLabel: 'Turn on' }
        : { title: 'Turn off AI session reports?', message: 'No new reports are written or emailed. Reports already written stay until you delete them in Mentor sessions.', confirmLabel: 'Turn off', danger: true });
    if (!(await confirmDialog(copy))) return;
    setBusy(true); setMsg(null);
    try {
      const next = await api.adminSaveSiteSettings({ [key]: on });
      setS(next); setSiteSettings(next);
      setMsg({ ok: true, text: `${key === 'callTranscripts' ? 'Call transcripts' : 'AI session reports'} ${on ? 'are on' : 'are off'}.` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Couldn’t save.' }); }
    finally { setBusy(false); }
  };

  const [cats, setCats] = useState<JobCategory[] | null>(null);
  const picked = cats ?? s?.directApply ?? [];
  const catsChanged = !!s && cats !== null && [...cats].sort().join() !== [...s.directApply].sort().join();
  const toggleCat = (c: JobCategory) => setCats(picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c]);
  const saveCats = async () => {
    if (!s || cats === null) return;
    const names = JOB_CATEGORIES.filter((c) => cats.includes(c.value)).map((c) => c.label);
    const ok = await confirmDialog({
      title: names.length ? 'Turn on direct apply for these categories?' : 'Turn off direct apply everywhere?',
      message: names.length
        ? `${names.join(', ')}: members apply in one click with their profile CV. No apply popup, no other CV. Other categories keep the popup.`
        : 'Every job opens the apply popup again.',
      confirmLabel: 'Save',
    });
    if (!ok) return;
    setBusy(true); setMsg(null);
    try {
      const next = await api.adminSaveSiteSettings({ directApply: cats });
      setS(next); setCats(null); setSiteSettings(next);
      setMsg({ ok: true, text: names.length ? `Direct apply is on for ${names.join(', ')}.` : 'Direct apply is off. Every job opens the apply popup.' });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Couldn’t save.' }); }
    finally { setBusy(false); }
  };

  if (!s) return msg ? <p className="aa-msg" role="alert">{msg.text}</p> : <div className="aa-skeleton" />;
  return (
    <div className="aa-card aa-settings" data-testid="site-settings">
      <div className="aa-card__head"><h3>Features</h3><span className="aa-sub">Changes apply to every member</span></div>
      <div className="aa-setting">
        <div className="aa-setting__text">
          <strong>Resume section</strong>
          <p>My CVs, the CV builder, AI CV writer and <em>Tailor my CV</em> on Jobs. When it’s hidden, members still apply to jobs with a CV they have, a CV made from their profile, or their profile. Nothing is deleted.</p>
          <span className={`aa-pill aa-pill--${s.resume ? 'good' : 'muted'}`} data-testid="site-resume-state"><span className="aa-pdot" />{s.resume ? 'Shown to members' : 'Hidden'}</span>
        </div>
        <button type="button" role="switch" aria-checked={s.resume} aria-label="Show the Resume section" disabled={busy}
          className={`aa-vswitch aa-vswitch--lg${s.resume ? ' is-on' : ''}`} onClick={() => void flipResume()} data-testid="site-resume">
          <i aria-hidden="true" /><span>{s.resume ? 'On' : 'Off'}</span>
        </button>
      </div>
      {([
        ['callTranscripts', 'Call transcripts and captions', 'Live captions in video calls, and a transcript members can save. Each person’s own browser turns their speech into text; a banner shows whenever it’s on. Mentor session calls start with it on.', 'site-transcripts'],
        ['sessionReports', 'AI session reports', 'After a 1:1 mentor session, AI writes a 2–3 page report from the transcript (overview, the mentor’s guidance, action items, issues raised) and emails it to both as a PDF. It is also the record if there is a dispute.', 'site-reports'],
      ] as const).map(([key, title, text, id]) => (
        <div className="aa-setting" key={key}>
          <div className="aa-setting__text">
            <strong>{title}</strong>
            <p>{text}</p>
            <span className={`aa-pill aa-pill--${s[key] ? 'good' : 'muted'}`} data-testid={`${id}-state`}><span className="aa-pdot" />{s[key] ? 'On' : 'Off'}</span>
          </div>
          <button type="button" role="switch" aria-checked={s[key]} aria-label={title} disabled={busy}
            className={`aa-vswitch aa-vswitch--lg${s[key] ? ' is-on' : ''}`} onClick={() => void flipCallFeature(key)} data-testid={id}>
            <i aria-hidden="true" /><span>{s[key] ? 'On' : 'Off'}</span>
          </button>
        </div>
      ))}
      <div className="aa-setting aa-setting--stack" data-testid="site-direct">
        <div className="aa-setting__text">
          <strong>Direct apply (no apply popup)</strong>
          <p>For the categories you tick, members apply in one click with the CV on their profile: no popup, no other CV, no tailoring. Good for roles like telecalling where the CV matters less. Other categories keep the popup.</p>
          <span className={`aa-pill aa-pill--${s.directApply.length ? 'good' : 'muted'}`} data-testid="site-direct-state"><span className="aa-pdot" />{s.directApply.length ? `On for ${s.directApply.length} categor${s.directApply.length === 1 ? 'y' : 'ies'}` : 'Off: every job opens the popup'}</span>
        </div>
        <div className="aa-catgrid">
          {JOB_CATEGORIES.map((c) => (
            <label key={c.value} className="aa-catopt">
              <input type="checkbox" checked={picked.includes(c.value)} onChange={() => toggleCat(c.value)} disabled={busy} data-testid={`site-direct-${c.value}`} />
              {c.label}
            </label>
          ))}
        </div>
        <div className="aa-setting__actions">
          <button type="button" className="aa-btn aa-btn--primary aa-btn--sm" disabled={busy || !catsChanged} onClick={() => void saveCats()} data-testid="site-direct-save">Save categories</button>
          {catsChanged && <button type="button" className="aa-btn aa-btn--sm" disabled={busy} onClick={() => setCats(null)}>Undo changes</button>}
        </div>
      </div>
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status" data-testid="site-settings-msg">{msg.text}</p>}
    </div>
  );
}
