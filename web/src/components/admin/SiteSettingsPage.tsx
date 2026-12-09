// Admin → Site settings: switches that change the app for everyone.
//   · Resume section: show or hide My CVs, the CV builder, AI CV and Tailor my CV.
//     Hiding it changes nothing else: members still apply to jobs (with a CV they have,
//     one made from their profile, or their profile), and their CVs are kept.
import type { SiteSettings } from '@vca/shared';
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
      {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status" data-testid="site-settings-msg">{msg.text}</p>}
    </div>
  );
}
