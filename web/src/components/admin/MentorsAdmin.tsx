// Admin → Mentors: every mentor with their session price (set here, by admins only),
// the verified tick, their slots (an admin can open slots on their behalf), rating,
// sessions and whether they use Google Meet. Every change asks first and emails the mentor.
import { MENTOR_CATEGORIES, type AdminMentorRow, type AdminMentorSlots, type CvPrepConfig } from '@vca/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { confirmDialog } from '../ConfirmDialog';
import { SlotPicker } from '../mentors/SlotPicker';
import { fmtWhen, VerifiedTick } from '../mentors/shared';
import '../mentors/mentors.css';
import { ColCells, ColHead, ColumnsMenu, useColumns, type ColumnDef } from './columns';

const SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AUD: 'A$' };

function PriceEditor({ m, currencies, onSaved }: { m: AdminMentorRow; currencies: string[]; onSaved: (msg: string) => void }) {
  const { api } = useAuth();
  const [amount, setAmount] = useState(m.price ? String(m.price.amount) : '');
  const [currency, setCurrency] = useState(m.price?.currency ?? 'INR');
  const [busy, setBusy] = useState(false);
  const dirty = amount !== (m.price ? String(m.price.amount) : '') || currency !== (m.price?.currency ?? 'INR');
  const save = async () => {
    const n = Number(amount);
    if (amount.trim() === '' || !Number.isFinite(n) || n < 0) { onSaved('Enter a price (0 for free).'); return; }
    const label = n === 0 ? 'Free' : `${SYMBOL[currency] ?? currency}${Math.round(n).toLocaleString('en-IN')} per session`;
    if (!(await confirmDialog({ title: `Set ${m.name}’s price to ${label}?`, message: 'It shows on their profile and when people book them. We email them about the change.', confirmLabel: 'Save price' }))) return;
    setBusy(true);
    try {
      const r = await api.adminSetMentorPrice(m.userId, { amount: Math.round(n), currency });
      onSaved(`${m.name}: ${r.price.label}${r.emailed ? '. Emailed them.' : '.'}`);
    } catch (e) { onSaved(e instanceof Error ? e.message : 'Couldn’t save the price.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="aa-price" onClick={(e) => e.stopPropagation()}>
      <select value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label={`Currency for ${m.name}`}>
        {currencies.map((c) => <option key={c} value={c}>{SYMBOL[c] ?? c} {c}</option>)}
      </select>
      <input type="number" min={0} step={50} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0 = free" aria-label={`Price for ${m.name}`} data-testid="mentor-price-input" />
      <button type="button" className="aa-btn aa-btn--sm aa-btn--primary" disabled={!dirty || busy} onClick={() => void save()} data-testid="mentor-price-save">{busy ? 'Saving…' : 'Save'}</button>
    </div>
  );
}

function VerifiedSwitch({ m, onSaved }: { m: AdminMentorRow; onSaved: (msg: string) => void }) {
  const { api } = useAuth();
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    const on = !m.verified;
    if (!(await confirmDialog({
      title: on ? `Verify ${m.name}?` : `Remove ${m.name}’s verified tick?`,
      message: on ? 'A blue tick shows next to their name in the directory and on their profile. We email them.' : 'The blue tick disappears from their profile. We email them.',
      confirmLabel: on ? 'Verify mentor' : 'Remove tick', danger: !on,
    }))) return;
    setBusy(true);
    try {
      const r = await api.adminSetMentorVerified(m.userId, on);
      onSaved(`${m.name}: ${r.verified ? 'verified ✔' : 'tick removed'}${r.emailed ? '. Emailed them.' : '.'}`);
    } catch (e) { onSaved(e instanceof Error ? e.message : 'Couldn’t change it.'); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" role="switch" aria-checked={m.verified} disabled={busy} onClick={(e) => { e.stopPropagation(); void flip(); }}
      className={`aa-vswitch${m.verified ? ' is-on' : ''}`} data-testid="mentor-verify" aria-label={`Verified: ${m.name}`}>
      <i aria-hidden="true" /><span>{m.verified ? 'Verified' : 'Not verified'}</span>
    </button>
  );
}

/** Open or close a mentor's slots for them. Changes are saved together (one email). */
function SlotsDrawer({ m, onClose, onSaved }: { m: AdminMentorRow; onClose: () => void; onSaved: (msg: string) => void }) {
  const { api } = useAuth();
  const [data, setData] = useState<AdminMentorSlots | null>(null);
  const [slots, setSlots] = useState<string[]>([]);
  const [accepting, setAccepting] = useState(true);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.adminMentorSlots(m.userId).then((r) => { setData(r); setSlots(r.settings.slots.filter((x) => new Date(x).getTime() > Date.now())); setAccepting(r.settings.accepting); })
      .catch((e) => setMsg(e instanceof Error ? e.message : 'Couldn’t load the slots.'));
  }, [api, m.userId]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  const booked = useMemo(() => new Set(data?.booked ?? []), [data]);
  const before = useMemo(() => new Set((data?.settings.slots ?? []).filter((x) => new Date(x).getTime() > Date.now())), [data]);
  const opened = slots.filter((x) => !before.has(x));
  const closed = [...before].filter((x) => !slots.includes(x));
  const dirty = opened.length > 0 || closed.length > 0 || (!!data && accepting !== data.settings.accepting);
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const save = async () => {
    const parts = [opened.length && `open ${opened.length} slot${opened.length === 1 ? '' : 's'}`, closed.length && `close ${closed.length}`, data && accepting !== data.settings.accepting && (accepting ? 'turn bookings on' : 'pause bookings')].filter(Boolean);
    if (!(await confirmDialog({ title: `Save ${m.name}’s availability?`, message: `This will ${parts.join(', ')}. We email ${m.name.split(' ')[0]} the changes.`, confirmLabel: 'Save slots' }))) return;
    setBusy(true);
    try {
      const r = await api.adminSaveMentorSlots(m.userId, { slots, accepting });
      onSaved(`${m.name}: ${r.openSlots.length} open slot${r.openSlots.length === 1 ? '' : 's'}${r.emailed ? '. Emailed them.' : '.'}`);
      onClose();
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Couldn’t save the slots.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="aa-drawer" role="dialog" aria-modal="true" aria-label={`${m.name}: slots`} data-testid="mentor-slots-drawer">
      <div className="aa-drawer__scrim" onClick={onClose} />
      <aside className="aa-drawer__panel aa-drawer__panel--wide">
        <header className="aa-drawer__head">
          <div className="aa-drawer__who">
            <div className="aa-drawer__name">{m.name}{m.verified && <VerifiedTick size={16} />}</div>
            <div className="aa-drawer__mail">Open slots on their behalf · 30-min 1:1 sessions</div>
          </div>
          <button type="button" className="aa-iconbtn" onClick={onClose} aria-label="Close">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </header>
        <div className="aa-drawer__body">
          {!data ? <p className="aa-empty">{msg || 'Loading…'}</p> : (
            <>
              <p className="aa-form__hint">Times are in your time zone ({myTz}). {data.settings.tz && data.settings.tz !== myTz ? `${m.name.split(' ')[0]} is in ${data.settings.tz}; the email shows their local times.` : ''}</p>
              <label className="aa-checkline">
                <input type="checkbox" checked={accepting} onChange={(e) => setAccepting(e.target.checked)} data-testid="mentor-slots-accepting" className="aa-check" />
                <span>Taking bookings</span>
              </label>
              <SlotPicker slots={slots} booked={booked} testPrefix="admin-slot" onError={setMsg}
                onToggle={(iso, open) => setSlots((xs) => (open ? [...xs, iso].sort() : xs.filter((x) => x !== iso)))} />
              <div className="aa-slotsum" data-testid="mentor-slots-summary">
                <span><b>{slots.length}</b> open slot{slots.length === 1 ? '' : 's'}{booked.size ? ` · ${booked.size} booked` : ''}</span>
                {opened.length > 0 && <span className="aa-pill aa-pill--good">+{opened.length} new</span>}
                {closed.length > 0 && <span className="aa-pill aa-pill--muted">−{closed.length} closed</span>}
              </div>
              {slots.length > 0 && <ul className="aa-slotlist">{slots.slice(0, 40).map((x) => <li key={x}>{fmtWhen(x)}</li>)}</ul>}
              {msg && <p className="aa-msg aa-msg--warn" role="alert">{msg}</p>}
            </>
          )}
        </div>
        <footer className="aa-drawer__foot">
          <button type="button" className="aa-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="aa-btn aa-btn--primary" disabled={!dirty || busy} onClick={() => void save()} data-testid="mentor-slots-save">{busy ? 'Saving…' : 'Save slots'}</button>
        </footer>
      </aside>
    </div>
  );
}

/**
 * Who is suggested for CV prep when a member's ATS match for a job is under 70%:
 * CV mentors (CV Builder track, taking bookings) in turn, or one mentor an admin picks.
 * With no CV mentors, members see no suggestion at all.
 */
function CvPrepCard({ mentors, onSaved }: { mentors: AdminMentorRow[]; onSaved: (msg: string) => void }) {
  const { api } = useAuth();
  const [cfg, setCfg] = useState<CvPrepConfig | null>(null);
  const [choice, setChoice] = useState('rotate');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.adminCvPrep().then((c) => { setCfg(c); setChoice(c.mode === 'pick' && c.mentorId ? c.mentorId : 'rotate'); }).catch(() => setCfg({ mode: 'rotate', mentorId: '', pool: [] }));
  }, [api]);
  const current = cfg ? (cfg.mode === 'pick' && cfg.mentorId ? cfg.mentorId : 'rotate') : 'rotate';
  const nameOf = (id: string) => mentors.find((m) => m.userId === id)?.name ?? 'that mentor';
  const save = async () => {
    const pick = choice !== 'rotate';
    if (!(await confirmDialog({
      title: pick ? `Suggest only ${nameOf(choice)} for CV prep?` : 'Rotate between CV mentors?',
      message: pick ? 'Members with a low ATS match for a job see this mentor in the apply popup.' : 'Members with a low ATS match see CV mentors in turn, so requests are shared evenly.',
      confirmLabel: 'Save',
    }))) return;
    setBusy(true);
    try {
      const c = await api.adminSaveCvPrep(pick ? { mode: 'pick', mentorId: choice } : { mode: 'rotate' });
      setCfg(c);
      onSaved(pick ? `CV prep: ${nameOf(choice)} is suggested.` : 'CV prep: CV mentors take turns.');
    } catch (e) { onSaved(e instanceof Error ? e.message : 'Couldn’t save it.'); }
    finally { setBusy(false); }
  };
  const pool = cfg?.pool ?? [];
  return (
    <div className="aa-card aa-settings" data-testid="cv-prep-card">
      <div className="aa-setting" style={{ borderTop: 0 }}>
        <div className="aa-setting__text">
          <strong>CV prep mentors in the apply popup</strong>
          <p>When a member’s ATS match for a job is under 70%, the apply popup suggests a CV mentor. CV mentors are mentors with the CV Builder track who take bookings.
            {' '}{pool.length ? `${pool.length} CV mentor${pool.length === 1 ? '' : 's'} right now: ${pool.map((p) => p.name).join(', ')}.` : 'There are no CV mentors yet, so no mentor is suggested.'}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <select className="aa-status-select" value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="CV prep mentor" data-testid="cv-prep-select">
            <option value="rotate">Take turns (round robin){pool.length ? ` · ${pool.length}` : ''}</option>
            {mentors.filter((m) => m.accepting).map((m) => <option key={m.userId} value={m.userId}>Only {m.name}{m.tracks.includes('cv') ? '' : ' (no CV track)'}</option>)}
          </select>
          <button type="button" className="aa-btn aa-btn--primary aa-btn--sm" onClick={() => void save()} disabled={busy || !cfg || choice === current} data-testid="cv-prep-save">Save</button>
        </div>
      </div>
    </div>
  );
}

export function MentorsAdminPage() {
  const { api } = useAuth();
  const [data, setData] = useState<{ mentors: AdminMentorRow[]; currencies: string[] } | null>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [slotsFor, setSlotsFor] = useState<AdminMentorRow | null>(null);
  const load = useCallback(() => { api.adminMentors().then(setData).catch((e) => setMsg(e instanceof Error ? e.message : 'Couldn’t load mentors.')); }, [api]);
  useEffect(() => load(), [load]);
  const currencies = data?.currencies ?? ['INR'];
  const defs = useMemo<ColumnDef<AdminMentorRow>[]>(() => [
    { id: 'name', label: 'Mentor', locked: true, render: (m) => <><div className="aa-u__name">{m.name}{m.verified && <VerifiedTick size={15} />}</div><div className="aa-u__mail">{m.headline || '-'}</div></>, csv: (m) => m.name },
    { id: 'tracks', label: 'Tracks', render: (m) => m.tracks.map((t) => MENTOR_CATEGORIES[t]).join(', ') || '-', csv: (m) => m.tracks.join(', ') },
    { id: 'price', label: 'Price per session', locked: true, render: (m) => <PriceEditor key={`${m.userId}-${m.price?.amount}-${m.price?.currency}`} m={m} currencies={currencies} onSaved={(t) => { setMsg(t); load(); }} />, csv: (m) => m.price?.label ?? '' },
    { id: 'verified', label: 'Verified', render: (m) => <VerifiedSwitch m={m} onSaved={(t) => { setMsg(t); load(); }} />, csv: (m) => (m.verified ? 'Yes' : 'No') },
    { id: 'status', label: 'Bookings', render: (m) => (
      <div className="aa-slotcell">
        <span className={`aa-pill aa-pill--${m.accepting ? 'good' : 'muted'}`}><span className="aa-pdot" />{m.accepting ? `Open · ${m.openSlots} slot${m.openSlots === 1 ? '' : 's'}` : 'Paused'}</span>
        <button type="button" className="aa-btn aa-btn--sm" onClick={(e) => { e.stopPropagation(); setSlotsFor(m); }} data-testid="mentor-slots">Slots</button>
      </div>
    ), csv: (m) => (m.accepting ? `Open (${m.openSlots})` : 'Paused') },
    { id: 'sessions', label: 'Sessions', render: (m) => <><b className="aa-tnum">{m.sessionsDone}</b> done{m.upcoming ? ` · ${m.upcoming} upcoming` : ''}</>, csv: (m) => m.sessionsDone },
    { id: 'rating', label: 'Rating', render: (m) => (m.rating != null ? `${m.rating} ★` : '-'), csv: (m) => m.rating ?? '' },
    { id: 'meet', label: 'Video', render: (m) => (m.googleMeet ? 'Google Meet' : 'huddlex room'), csv: (m) => (m.googleMeet ? 'Google Meet' : 'huddlex') },
  ], [currencies, load]);
  const cols = useColumns('admin.mentors', defs);
  const rows = (data?.mentors ?? []).filter((m) => !q.trim() || `${m.name} ${m.headline}`.toLowerCase().includes(q.trim().toLowerCase()));
  const unpriced = (data?.mentors ?? []).filter((m) => !m.price).length;
  return (
    <>
      <div className="aa-toolbar">
        <label className="aa-search"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search mentors…" aria-label="Search mentors" /></label>
        <span className="aa-spacer" />
        <ColumnsMenu cols={cols} />
      </div>
      {unpriced > 0 && <p className="aa-msg aa-msg--warn">{unpriced} mentor{unpriced === 1 ? ' has' : 's have'} no price yet. Their profile shows “Price on request”.</p>}
      {msg && <p className="aa-msg aa-msg--ok" role="status" data-testid="mentor-price-msg">{msg}</p>}
      {data && <CvPrepCard mentors={data.mentors} onSaved={(t) => setMsg(t)} />}
      {slotsFor && <SlotsDrawer m={slotsFor} onClose={() => setSlotsFor(null)} onSaved={(t) => { setMsg(t); load(); }} />}
      <div className="aa-card">
        <div className="aa-table-wrap">
          <table data-testid="admin-mentors">
            <thead><tr><ColHead cols={cols} /></tr></thead>
            <tbody>
              {!data && <tr><td colSpan={cols.visible.length} className="aa-empty">Loading…</td></tr>}
              {data && rows.length === 0 && <tr><td colSpan={cols.visible.length} className="aa-empty">{q ? 'No mentors match.' : 'No mentors yet. Members become mentors from their profile.'}</td></tr>}
              {rows.map((m) => <tr key={m.userId}><ColCells cols={cols} row={m} /></tr>)}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
