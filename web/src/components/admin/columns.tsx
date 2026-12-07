// "Columns" for every admin / talent partner table: show or hide columns, move them,
// reset. The choice is kept per table in localStorage (huddle:cols:<tableId>), and
// CSV export follows the columns on screen.
//
//   const cols = useColumns('partner.candidates', DEFS);
//   <ColumnsMenu cols={cols} />
//   <thead><tr><ColHead cols={cols} /></tr></thead>
//   <tbody>{rows.map((r) => <tr key={r.id}><ColCells cols={cols} row={r} /></tr>)}</tbody>
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

export interface ColumnDef<T> {
  id: string;
  label: string;
  render: (row: T) => ReactNode;
  /** Plain value for CSV export; leave out for columns that make no sense in a file (actions). */
  csv?: (row: T) => string | number;
  /** Shown before the user changes anything (default true). Extra columns set false. */
  default?: boolean;
  /** Can't be hidden (e.g. the name column). */
  locked?: boolean;
  /** Header cell style (width…). */
  style?: React.CSSProperties;
  /** Custom header cell content (e.g. a select-all checkbox); the menu still uses `label`. */
  head?: ReactNode;
  /** Cell class (e.g. aa-cellcheck). */
  className?: string;
}
export interface Columns<T> {
  tableId: string;
  all: ColumnDef<T>[];
  /** In the user's order. */
  order: string[];
  visible: ColumnDef<T>[];
  shown: Set<string>;
  toggle: (id: string) => void;
  move: (id: string, by: -1 | 1) => void;
  reset: () => void;
  /** Rows for CSV export: header + one line per row, visible columns only. */
  csvRows: (rows: T[]) => (string | number)[][];
}

interface Saved { shown: string[]; order: string[] }
const KEY = (id: string) => `huddle:cols:${id}`;
function load(id: string): Saved | null {
  try { const v = JSON.parse(localStorage.getItem(KEY(id)) || 'null'); return v && Array.isArray(v.shown) && Array.isArray(v.order) ? v : null; } catch { return null; }
}

export function useColumns<T>(tableId: string, defs: ColumnDef<T>[]): Columns<T> {
  const defaults = useMemo<Saved>(() => ({ shown: defs.filter((d) => d.default !== false || d.locked).map((d) => d.id), order: defs.map((d) => d.id) }), [defs]);
  const [saved, setSaved] = useState<Saved>(() => load(tableId) ?? defaults);
  useEffect(() => {
    if (saved === defaults) localStorage.removeItem(KEY(tableId));
    else localStorage.setItem(KEY(tableId), JSON.stringify(saved));
  }, [saved, defaults, tableId]);

  return useMemo(() => {
    const ids = new Set(defs.map((d) => d.id));
    // Columns added in a later release appear in their default place.
    const order = [...saved.order.filter((i) => ids.has(i)), ...defs.map((d) => d.id).filter((i) => !saved.order.includes(i))];
    const known = new Set(saved.order);
    const shown = new Set([
      ...saved.shown.filter((i) => ids.has(i)),
      ...defs.filter((d) => d.locked || (!known.has(d.id) && d.default !== false)).map((d) => d.id),
    ]);
    const byId = new Map(defs.map((d) => [d.id, d]));
    const visible = order.filter((i) => shown.has(i)).map((i) => byId.get(i)!);
    return {
      tableId, all: defs, order, visible, shown,
      toggle: (id) => {
        if (byId.get(id)?.locked) return;
        setSaved({ order, shown: shown.has(id) ? [...shown].filter((x) => x !== id) : [...shown, id] });
      },
      move: (id, by) => {
        const i = order.indexOf(id);
        const j = i + by;
        if (i < 0 || j < 0 || j >= order.length) return;
        const next = [...order];
        [next[i], next[j]] = [next[j]!, next[i]!];
        setSaved({ order: next, shown: [...shown] });
      },
      reset: () => setSaved(defaults),
      csvRows: (rows) => {
        const cols = visible.filter((c) => c.csv);
        return [cols.map((c) => c.label), ...rows.map((r) => cols.map((c) => c.csv!(r)))];
      },
    };
  }, [defs, saved, defaults, tableId]);
}

/** The "Columns" button + popover. */
export function ColumnsMenu<T>({ cols }: { cols: Columns<T> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const byId = new Map(cols.all.map((d) => [d.id, d]));
  const hidden = cols.all.length - cols.visible.length;
  return (
    <div className="aa-cols" ref={ref}>
      <button type="button" className="aa-btn aa-btn--sm" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} data-testid="columns-btn">
        <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M4 4h4v16H4zM10 4h4v16h-4zM16 4h4v16h-4z" /></svg>
        Columns{hidden > 0 ? <span className="aa-cols__n">+{hidden}</span> : null}
      </button>
      {open && (
        <div className="aa-cols__pop" role="dialog" aria-label="Show, hide and order columns" data-testid="columns-menu">
          <div className="aa-cols__head"><b>Columns</b><button type="button" className="aa-cols__reset" onClick={cols.reset}>Reset</button></div>
          <ul>
            {cols.order.map((id, i) => {
              const d = byId.get(id)!;
              if (!d.label) return null;
              return (
                <li key={id}>
                  <label>
                    <input type="checkbox" className="aa-check" checked={cols.shown.has(id)} disabled={d.locked} onChange={() => cols.toggle(id)} data-testid={`col-${id}`} />
                    <span>{d.label || id}</span>
                  </label>
                  <span className="aa-cols__mv">
                    <button type="button" aria-label={`Move ${d.label} up`} disabled={i === 0} onClick={() => cols.move(id, -1)}>↑</button>
                    <button type="button" aria-label={`Move ${d.label} down`} disabled={i === cols.order.length - 1} onClick={() => cols.move(id, 1)}>↓</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Header cells (inside your <tr>) + body cells for a column set. */
export function ColHead<T>({ cols }: { cols: Columns<T> }) {
  return <>{cols.visible.map((c) => (c.head !== undefined ? <Fragment key={c.id}>{c.head}</Fragment> : <th key={c.id} style={c.style} className={c.className}>{c.label}</th>))}</>;
}
export function ColCells<T>({ cols, row }: { cols: Columns<T>; row: T }) {
  return <>{cols.visible.map((c) => <td key={c.id} className={c.className}>{c.render(row)}</td>)}</>;
}
