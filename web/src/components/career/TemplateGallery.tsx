import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CvPaper, type CV_LABELS, type CvData, type TemplateId } from './CvPaper';

export type TemplateCategory = 'Tech' | 'Executive' | 'Minimal';
export interface GalleryTemplate { id: TemplateId; name: string; desc: string; category: TemplateCategory }

export type TemplateFilter = TemplateCategory | 'All';
const CATS: TemplateFilter[] = ['All', 'Tech', 'Executive', 'Minimal'];

/** The All / Tech / Executive / Minimal chips; render them anywhere (e.g. in a toolbar). */
export function TemplateFilters({ value, onChange, total }: { value: TemplateFilter; onChange: (c: TemplateFilter) => void; total: number }) {
  return (
    <div className="tg__cats" role="group" aria-label="Template category">
      {CATS.map((c) => (
        <button key={c} type="button" className={`tg__cat${value === c ? ' is-on' : ''}`} onClick={() => onChange(c)} aria-pressed={value === c}>
          {c === 'All' ? `All ${total}` : c}
        </button>
      ))}
    </div>
  );
}

/**
 * A coverflow-style template browser: each card is the member's REAL CV rendered
 * in that template, so they pick a layout by seeing their own data in it. Glide
 * with the arrows, arrow keys, a swipe, or by clicking a side card; the centered
 * card is the selected template for the editor and preview below.
 */
export function TemplateGallery({ templates, cv, tpl, onSelect, t, title, cta, cat: catProp, onCat }: {
  templates: GalleryTemplate[];
  cv: CvData;
  tpl: TemplateId;
  onSelect: (id: TemplateId) => void;
  t: typeof CV_LABELS;
  /** Shown at the start of the filter row (keeps the header to one line). */
  title?: ReactNode;
  /** Action next to the selected template's name, e.g. "Use this template". */
  cta?: ReactNode;
  /** Controlled filter: pass both to show the filters elsewhere (the row here is then hidden). */
  cat?: TemplateFilter;
  onCat?: (c: TemplateFilter) => void;
}) {
  const [catState, setCatState] = useState<TemplateFilter>('All');
  const controlled = catProp !== undefined && !!onCat;
  const cat = controlled ? catProp : catState;
  const setCat = controlled ? onCat : setCatState;
  const list = useMemo(() => (cat === 'All' ? templates : templates.filter((x) => x.category === cat)), [cat, templates]);
  const [idx, setIdx] = useState(() => Math.max(0, templates.findIndex((x) => x.id === tpl)));

  // Keep the centered card in sync with the selected template / active filter.
  useEffect(() => {
    const i = list.findIndex((x) => x.id === tpl);
    setIdx(i >= 0 ? i : 0);
  }, [list, tpl]);

  const go = useCallback((delta: number) => {
    if (!list.length) return;
    const n = (idx + delta + list.length) % list.length;
    onSelect(list[n].id);
  }, [idx, list, onSelect]);

  const pick = (i: number) => { if (list[i]) onSelect(list[i].id); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return; // don't hijack typing
      if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  const touchX = useRef<number | null>(null);
  const num = (id: TemplateId) => templates.findIndex((x) => x.id === id) + 1;
  const active = list[idx];

  return (
    <div className="tg">
      {!controlled && (
        <div className="tg__filters">
          {title}
          <TemplateFilters value={cat} onChange={setCat} total={templates.length} />
          <span className="tg__hint" aria-hidden="true">← → to glide · click a side card</span>
        </div>
      )}

      <div
        className="tg__stage"
        role="listbox"
        aria-label="CV templates"
        onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => {
          if (touchX.current == null) return;
          const d = touchX.current - e.changedTouches[0].clientX;
          if (Math.abs(d) > 35) go(d > 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        {list.map((x, i) => {
          const offset = i - idx;
          const abs = Math.abs(offset);
          const sign = offset < 0 ? -1 : 1;
          let style: CSSProperties;
          if (abs > 3) {
            style = { opacity: 0, pointerEvents: 'none', transform: `translate3d(${offset * 180}px,0,-460px) scale(.6)` };
          } else if (offset === 0) {
            style = { zIndex: 30, opacity: 1, transform: 'translate3d(0,0,40px) rotateY(0deg) scale(1.03)' };
          } else {
            style = {
              zIndex: 20 - abs,
              opacity: Math.max(0.9 - (abs - 1) * 0.26, 0.32),
              filter: abs > 1 ? 'blur(.6px)' : 'none',
              transform: `translate3d(${sign * (170 + (abs - 1) * 112)}px,0,${-110 * abs}px) rotateY(${-sign * Math.min(28 + (abs - 1) * 8, 42)}deg) scale(${Math.max(0.86 - (abs - 1) * 0.08, 0.7)})`,
            };
          }
          return (
            <button
              key={x.id}
              type="button"
              className={`tg__card${offset === 0 ? ' is-center' : ''}`}
              style={style}
              onClick={() => pick(i)}
              aria-selected={offset === 0}
              aria-label={`${x.name} template`}
              title={x.name}
            >
              <span className="tg__badge">#{num(x.id)} · {x.category}</span>
              <div className="tg__paper" aria-hidden="true"><CvPaper cv={cv} tpl={x.id} t={t} /></div>
            </button>
          );
        })}
      </div>

      <div className="tg__meta">
        <button type="button" className="tg__nav" onClick={() => go(-1)} aria-label="Previous template">‹</button>
        <div className="tg__meta-text">
          {active && <>
            <div className="tg__meta-name"><b>{active.name}</b><span>#{num(active.id)} / {templates.length}</span></div>
            <div className="tg__meta-desc">{active.desc}</div>
          </>}
        </div>
        <button type="button" className="tg__nav" onClick={() => go(1)} aria-label="Next template">›</button>
        {controlled && <span className="tg__hint tg__hint--meta" aria-hidden="true">← → to glide · click a side card</span>}
        {cta && <div className="tg__cta">{cta}</div>}
      </div>
    </div>
  );
}
