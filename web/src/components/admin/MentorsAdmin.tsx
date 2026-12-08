// Admin → Mentors: every mentor with their session price (set here, by admins only),
// rating, sessions and whether they use Google Meet. Saving a new price asks first and
// emails the mentor.
import { MENTOR_CATEGORIES, type AdminMentorRow } from '@vca/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { confirmDialog } from '../ConfirmDialog';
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

export function MentorsAdminPage() {
  const { api } = useAuth();
  const [data, setData] = useState<{ mentors: AdminMentorRow[]; currencies: string[] } | null>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const load = useCallback(() => { api.adminMentors().then(setData).catch((e) => setMsg(e instanceof Error ? e.message : 'Couldn’t load mentors.')); }, [api]);
  useEffect(() => load(), [load]);
  const currencies = data?.currencies ?? ['INR'];
  const defs = useMemo<ColumnDef<AdminMentorRow>[]>(() => [
    { id: 'name', label: 'Mentor', locked: true, render: (m) => <><div className="aa-u__name">{m.name}</div><div className="aa-u__mail">{m.headline || '-'}</div></>, csv: (m) => m.name },
    { id: 'tracks', label: 'Tracks', render: (m) => m.tracks.map((t) => MENTOR_CATEGORIES[t]).join(', ') || '-', csv: (m) => m.tracks.join(', ') },
    { id: 'price', label: 'Price per session', locked: true, render: (m) => <PriceEditor key={`${m.userId}-${m.price?.amount}-${m.price?.currency}`} m={m} currencies={currencies} onSaved={(t) => { setMsg(t); load(); }} />, csv: (m) => m.price?.label ?? '' },
    { id: 'status', label: 'Bookings', render: (m) => <span className={`aa-pill aa-pill--${m.accepting ? 'good' : 'muted'}`}><span className="aa-pdot" />{m.accepting ? `Open · ${m.openSlots} slots` : 'Paused'}</span>, csv: (m) => (m.accepting ? 'Open' : 'Paused') },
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
