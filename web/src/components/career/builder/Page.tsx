// The resume / cover-letter page renderers. Every element carries a semantic
// class (rb-name, rb-section-title, rb-item, rb-date, …) that Custom Styles and
// the element picker use. Rendered at real paper size; previews scale it.
import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import {
  KINDS, PAGE, bareUrl, fmtRange, fontCss, letterSender, parseRich, safeUrl, tplInfo,
  type Doc, type Inline, type Item, type LetterBody, type ResumeBody, type Section,
} from './model';

export interface Pick { sectionId?: string; itemId?: string; cls: string }

export function Rich({ text, className = 'rb-desc' }: { text: string; className?: string }) {
  const blocks = parseRich(text);
  if (!blocks.length) return null;
  const inl = (xs: Inline[]) => xs.map((x, i) =>
    x.t === 'b' ? <strong key={i}>{x.v}</strong>
      : x.t === 'i' ? <em key={i}>{x.v}</em>
        : x.t === 'a' ? (x.href ? <a key={i} href={x.href} target="_blank" rel="noreferrer">{x.v}</a> : <span key={i}>{x.v}</span>)
          : <span key={i}>{x.v}</span>);
  return (
    <div className={className}>
      {blocks.map((b, i) => (b.t === 'ul'
        ? <ul key={i}>{b.lines.map((l, j) => <li key={j}>{inl(l)}</li>)}</ul>
        : <p key={i}>{b.lines.map((l, j) => <span key={j}>{j > 0 && <br />}{inl(l)}</span>)}</p>))}
    </div>
  );
}

const Link = ({ url, children }: { url: string; children: ReactNode }) => {
  const href = safeUrl(url);
  return href ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</>;
};

const COMPACT_KINDS = new Set(['skills', 'languages', 'interests', 'profiles']);

function ItemView({ s, i, body }: { s: Section; i: Item; body: ResumeBody }) {
  const k = KINDS[s.kind];
  const when = fmtRange(i, body.design.dateFormat, k.dates);
  const compact = COMPACT_KINDS.has(s.kind);
  const tags = i.keywords.split(',').map((x) => x.trim()).filter(Boolean);
  return (
    <div className={`rb-item${compact ? ' rb-item--compact' : ''}`} data-item-id={i.id}>
      {when && !compact && <div className="rb-date">{when}</div>}
      <div className="rb-item-body">
        <div className="rb-item-head">
          <div className="rb-item-titles">
            {i.title && <div className="rb-item-title">{s.kind === 'profiles' || !i.url ? i.title : <Link url={i.url}>{i.title}</Link>}</div>}
            {(i.subtitle || (i.location && !compact)) && (
              <div className="rb-item-sub">{[i.subtitle, compact ? '' : i.location].filter(Boolean).join(' · ')}</div>
            )}
          </div>
          {when && compact && <div className="rb-date">{when}</div>}
        </div>
        {s.kind === 'profiles' && i.url && <div className="rb-url"><Link url={i.url}>{bareUrl(i.url)}</Link></div>}
        {k.level && body.design.showLevels && i.level > 0 && (
          <div className="rb-level" aria-label={`${i.level} out of 5`}>
            {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= i.level ? 'is-on' : ''} />)}
          </div>
        )}
        {tags.length > 0 && (compact
          ? <div className="rb-tags">{tags.map((t) => <span key={t} className="rb-tag">{t}</span>)}</div>
          : <div className="rb-keywords"><span className="rb-keywords-label">{k.keywords}: </span>{tags.join(', ')}</div>)}
        {i.url && s.kind !== 'profiles' && !i.title && <div className="rb-url"><Link url={i.url}>{bareUrl(i.url)}</Link></div>}
        {i.description.trim() && <Rich text={i.description} />}
      </div>
    </div>
  );
}

function SectionView({ s, body }: { s: Section; body: ResumeBody }) {
  const items = s.items.filter((i) => !i.hidden);
  if (s.kind === 'summary' ? !s.text.trim() : !items.length) return null;
  return (
    <section className={`rb-section rb-section--${s.kind}`} data-section-id={s.id}>
      <h2 className="rb-section-title">{s.title}</h2>
      {s.kind === 'summary'
        ? <Rich text={s.text} className="rb-summary" />
        : <div className="rb-items">{items.map((i) => <ItemView key={i.id} s={s} i={i} body={body} />)}</div>}
    </section>
  );
}

export function pageVars(d: ResumeBody['design']): CSSProperties {
  return {
    ['--rb-primary' as string]: d.primary,
    ['--rb-text' as string]: d.text,
    ['--rb-bg' as string]: d.background,
    ['--rb-font' as string]: fontCss(d),
    ['--rb-size' as string]: `${d.fontSize}px`,
    ['--rb-lh' as string]: String(d.lineHeight),
    ['--rb-margin' as string]: `${d.margin}mm`,
    ['--rb-gap' as string]: `${d.gap}px`,
    ['--rb-side-w' as string]: `${d.sidebarWidth}%`,
    width: PAGE[d.page].w,
    minHeight: PAGE[d.page].h,
  };
}

const SEMANTIC = /^rb-(name|headline|contact|photo|header|section-title|section|summary|item-title|item-sub|item|date|desc|tags|tag|keywords|level|url|side|main)$/;
function pickFrom(e: MouseEvent, onPick?: (p: Pick) => void) {
  if (!onPick) return;
  const el = e.target as HTMLElement;
  if (el.closest('a')) e.preventDefault();
  let cls = '';
  for (let n: HTMLElement | null = el; n && !cls; n = n.parentElement) {
    cls = [...n.classList].find((c) => SEMANTIC.test(c)) ?? '';
    if (n.classList.contains('rb-page')) break;
  }
  const sec = el.closest('[data-section-id]') as HTMLElement | null;
  const item = el.closest('[data-item-id]') as HTMLElement | null;
  onPick({ sectionId: sec?.dataset.sectionId, itemId: item?.dataset.itemId, cls: cls ? `.${cls}` : '.rb-page' });
}

/** Custom Styles are scoped to this page with CSS nesting. */
export function scopedCss(docId: string, css: string) {
  const safe = css.replace(/<\/?style/gi, '').replace(/@import[^;]*;?/gi, '');
  return safe.trim() ? `.rb-page[data-doc="${docId}"] {\n${safe}\n}` : '';
}

export function ResumePage({ body, docId, onPick }: { body: ResumeBody; docId: string; onPick?: (p: Pick) => void }) {
  const d = body.design;
  const t = tplInfo(d.template);
  const b = body.basics;
  const vis = body.sections.filter((s) => !s.hidden);
  const contact = [
    b.email && <a key="e" href={`mailto:${b.email}`}>{b.email}</a>,
    b.phone && <span key="p">{b.phone}</span>,
    b.location && <span key="l">{b.location}</span>,
    b.website && <Link key="w" url={b.website}>{bareUrl(b.website)}</Link>,
  ].filter(Boolean);
  const photo = d.showPhoto && b.photo && (safeUrl(b.photo) || b.photo.startsWith('data:image/'))
    ? <img className="rb-photo" src={b.photo} alt="" crossOrigin="anonymous" /> : null;
  const css = scopedCss(docId, d.customCss);
  return (
    <div className={`rb-page rb-t-${d.template} rb-cols-${t.columns} rb-sidebar-${d.sidebar}`} style={pageVars(d)} data-doc={docId} onClick={(e) => pickFrom(e, onPick)}>
      {css && <style>{css}</style>}
      <header className="rb-header">
        {photo}
        <div className="rb-header-text">
          <h1 className="rb-name">{b.name || 'Your name'}</h1>
          {b.headline && <div className="rb-headline">{b.headline}</div>}
          {contact.length > 0 && <div className="rb-contact">{contact}</div>}
        </div>
      </header>
      {t.columns === 2 ? (
        <div className="rb-body">
          <aside className="rb-side">{vis.filter((s) => s.column === 'side').map((s) => <SectionView key={s.id} s={s} body={body} />)}</aside>
          <main className="rb-main">{vis.filter((s) => s.column !== 'side').map((s) => <SectionView key={s.id} s={s} body={body} />)}</main>
        </div>
      ) : (
        <main className="rb-main">{vis.map((s) => <SectionView key={s.id} s={s} body={body} />)}</main>
      )}
    </div>
  );
}

export function LetterPage({ letter, docs, page = 'a4' }: { letter: LetterBody; docs: Doc[]; page?: 'a4' | 'letter' }) {
  const s = letterSender(letter, docs);
  const date = letter.date ? new Date(letter.date + 'T00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  return (
    <div className="rb-page rb-letter" style={{ ...pageVars({ ...defaultLetterDesign, primary: letter.primary, font: letter.font, page }) }}>
      <header className="rb-letter-head">
        <h1 className="rb-name">{s.name || 'Your name'}</h1>
        {s.headline && <div className="rb-headline">{s.headline}</div>}
        <div className="rb-contact">{[s.email, s.phone, s.location].filter(Boolean).map((x) => <span key={x}>{x}</span>)}</div>
      </header>
      <div className="rb-letter-body">
        {date && <p className="rb-date">{date}</p>}
        {(letter.recipient || letter.company || letter.address) && (
          <p className="rb-letter-to">{[letter.recipient, letter.company, letter.address].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && <br />}{x}</span>)}</p>
        )}
        {letter.subject && <p className="rb-letter-subject"><strong>Re: {letter.subject}</strong></p>}
        {letter.greeting && <p>{letter.greeting}</p>}
        <Rich text={letter.body} />
        <p className="rb-letter-close">{letter.closing}<br /><strong>{s.name}</strong></p>
      </div>
    </div>
  );
}
const defaultLetterDesign = {
  template: 'classic' as const, primary: '#4f46e5', text: '#1f2328', background: '#ffffff', font: 'inter' as const, customFont: '',
  fontSize: 12, lineHeight: 1.6, margin: 20, gap: 14, page: 'a4' as const, sidebar: 'left' as const, sidebarWidth: 32,
  showPhoto: false, showLevels: false, dateFormat: 'MMM YYYY' as const, customCss: '',
};
