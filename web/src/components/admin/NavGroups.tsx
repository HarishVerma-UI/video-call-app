// The side menu, in collapsible groups. A heading folds its group away (remembered per
// browser), so more sections fit; the group with the open page always stays open.
import { useEffect, useState, type ReactNode } from 'react';

export interface NavSection<Id extends string> { id: Id; label: string; icon: string; group: string }

export function NavGroups<Id extends string>({ storeKey, groups, current, onGo, icon }: {
  storeKey: string;
  groups: { group: string; items: NavSection<Id>[] }[];
  current: Id;
  onGo: (id: Id) => void;
  icon: (d: string) => ReactNode;
}) {
  const [closed, setClosed] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(storeKey) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(storeKey, JSON.stringify(closed)); } catch { /* private mode */ } }, [storeKey, closed]);
  // Going to a page in a folded group opens that group.
  const currentGroup = groups.find((g) => g.items.some((s) => s.id === current))?.group;
  useEffect(() => { if (currentGroup) setClosed((c) => (c.includes(currentGroup) ? c.filter((x) => x !== currentGroup) : c)); }, [currentGroup]);
  const toggle = (g: string) => setClosed((c) => (c.includes(g) ? c.filter((x) => x !== g) : [...c, g]));

  return (
    <nav className="aa-nav">
      {groups.map((g) => {
        const single = g.items.length === 1 && g.items[0]!.label === g.group;
        const open = !closed.includes(g.group);
        const id = `nav-${storeKey}-${g.group}`.replace(/[^a-z0-9-]/gi, '-');
        const hasCurrent = g.group === currentGroup;
        return (
          <div key={g.group} className={`aa-nav__group${open ? ' is-open' : ''}`}>
            {!single && (
              <button type="button" className={`aa-nav__label aa-nav__toggle${hasCurrent ? ' has-current' : ''}`} aria-expanded={open} aria-controls={id} onClick={() => toggle(g.group)} data-testid="nav-group">
                <span>{g.group}</span>
                {!open && <span className="aa-nav__n" aria-label={`${g.items.length} sections`}>{g.items.length}</span>}
                <svg className="aa-nav__chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
            <div id={id} className="aa-nav__items" hidden={!open && !single}>
              {g.items.map((s) => (
                <button key={s.id} className={`aa-nav__item${current === s.id ? ' is-on' : ''}`} onClick={() => onGo(s.id)} aria-current={current === s.id ? 'true' : undefined}>
                  {icon(s.icon)}<span>{s.label}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
