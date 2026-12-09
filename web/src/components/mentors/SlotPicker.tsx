// The slot grid: pick a day, tap a time to open or close a 30-min slot, or add a custom
// time. Used by the Mentor Studio and by admins opening slots on a mentor's behalf.
import { useState } from 'react';
import { fmtWhen } from './shared';

const DAY_TIMES = ['09:00', '10:00', '11:30', '14:00', '16:30', '18:00', '19:30', '21:00'];
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atLocal = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00`).toISOString();

export function SlotPicker({ slots, booked, onToggle, onError, testPrefix = 'slot' }: {
  slots: string[];
  /** Times with a pending or confirmed session (can't be closed). */
  booked: Set<string>;
  onToggle: (iso: string, open: boolean) => void;
  onError: (msg: string) => void;
  testPrefix?: string;
}) {
  const [day, setDay] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); return dayKey(d); });
  const [custom, setCustom] = useState('20:00');
  const now = Date.now();
  const slotSet = new Set(slots);
  const daySlots = [...new Set([...DAY_TIMES.map((t) => atLocal(day, t)), ...slots.filter((s) => dayKey(new Date(s)) === day)])].sort();
  return (
    <>
      <input type="date" className="mn-input mn-input--date" value={day} min={dayKey(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" data-testid={`${testPrefix}-day`} />
      <div className="mn-slotgrid">
        {daySlots.map((iso) => {
          const isBooked = booked.has(iso);
          const past = new Date(iso).getTime() < now;
          const open = slotSet.has(iso);
          return (
            <button key={iso} type="button" disabled={isBooked || past} onClick={() => onToggle(iso, !open)} aria-pressed={open}
              className={`mn-tslot${open ? ' is-open' : ''}${isBooked ? ' is-booked' : ''}`} data-testid={`${testPrefix}-toggle`}>
              <span>{fmtWhen(iso, { day: false })}</span>
              <small>{isBooked ? 'Booked' : past ? 'Past' : open ? 'Open' : 'Off'}</small>
            </button>
          );
        })}
      </div>
      <div className="mn-addslot">
        <input type="time" className="mn-input" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom time" step={900} />
        <button type="button" className="btn btn--secondary btn--small" data-testid={`${testPrefix}-add`}
          onClick={() => { const iso = atLocal(day, custom); if (new Date(iso).getTime() <= now) { onError('Pick a time in the future.'); return; } if (!slotSet.has(iso)) onToggle(iso, true); }}>+ Add slot</button>
      </div>
    </>
  );
}
