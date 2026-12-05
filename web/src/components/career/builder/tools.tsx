// Shared pieces for the builder: storage hook, undo history, offscreen render
// (PDF export, fit-to-page), rich-text box, structured date input, command bar.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { type ApiClient, type ApiError } from '@vca/shared';
import {
  MAX_UNDO, MAX_VERSIONS, MONTH_NAMES, PAGE, loadMeta, loadStore, mergeStores, normalizeStore, now, saveMeta, saveStore, uid,
  type Design, type Store, type SyncMeta, type Version,
} from './model';

/* ---------- icons ---------- */
export const I = {
  plus: 'M12 5v14M5 12h14', trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13', back: 'M15 18l-6-6 6-6',
  up: 'M18 15l-6-6-6 6', down: 'M6 9l6 6 6-6', copy: 'M9 9h10v10H9z|M5 15V5h10', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z|M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  eyeOff: 'M3 3l18 18|M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.6|M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 5.4-1.6',
  grip: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01', undo: 'M9 14L4 9l5-5|M4 9h11a5 5 0 0 1 0 10h-3', redo: 'M15 14l5-5-5-5|M20 9H9a5 5 0 0 0 0 10h3',
  search: 'm21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z', doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6',
  mail: 'M4 5h16v14H4z|M4 6l8 7 8-7', grid: 'M4 4h7v7H4z|M13 4h7v7h-7z|M4 13h7v7H4z|M13 13h7v7h-7z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  board: 'M4 4h4v16H4z|M10 4h4v10h-4z|M16 4h4v13h-4z', chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2', cal: 'M8 2v4M16 2v4M3 10h18|M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z',
  target: 'M12 12m-9 0a9 9 0 1 0 18 0 9 9 0 1 0-18 0|M12 12m-4 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0', download: 'M12 3v12M7 10l5 5 5-5|M5 21h14',
  upload: 'M12 21V9M7 14l5-5 5 5|M5 3h14', bolt: 'M13 2L4 14h7l-1 8 9-12h-7z', pick: 'M3 3l7 17 2-7 7-2z', columns: 'M4 4h7v16H4z|M13 4h7v16h-7z',
  restore: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', clock: 'M12 8v4l3 2|M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0', check: 'M20 6 9 17l-5-5', x: 'M18 6 6 18M6 6l12 12',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1|M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', tag: 'M20 12l-8 8-9-9V3h8z|M7 7h.01',
  zoomIn: 'M11 8v6M8 11h6|m21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z', zoomOut: 'M8 11h6|m21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z',
  cmd: 'M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
};
export function Ic({ d, size = 16 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d.split('|').map((p, i) => <path key={i} d={p} />)}</svg>;
}
export function F({ label, children, wide, hint }: { label: string; children: ReactNode; wide?: boolean; hint?: string }) {
  return <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}><span>{label}</span>{children}{hint && <small className="rb-hint">{hint}</small>}</label>;
}

/* ---------- storage: this browser at once, then your account ---------- */
export type SyncState = 'loading' | 'saving' | 'synced' | 'offline' | 'error';
/**
 * The workspace (documents, letters, job tracker). Every change is written to this
 * browser immediately, then synced to the member's account about a second later. If
 * another device saved in between, the server returns its copy and the two are merged
 * per document (newest edit wins). Documents that existed only in this browser are
 * merged into the account the first time this device syncs, so nothing is lost.
 */
export function useBuilderStore(userId: string, api: ApiClient | null) {
  const [store, setStoreRaw] = useState<Store>(() => loadStore(userId));
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [sync, setSync] = useState<SyncState>(api ? 'loading' : 'synced');
  const [syncMsg, setSyncMsg] = useState('');
  const [localError, setLocalError] = useState(false);
  const meta = useRef<SyncMeta>(loadMeta(userId));
  const loaded = useRef(!api);
  const latest = useRef(store);
  latest.current = store;
  const pushTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setMeta = (m: Partial<SyncMeta>) => { meta.current = { ...meta.current, ...m }; saveMeta(userId, meta.current); };

  const push = useCallback(async () => {
    if (!api || !loaded.current || !meta.current.pending) return;
    const body = latest.current;
    setSync('saving');
    try {
      const r = await api.saveCareerWorkspace({ store: body, baseRev: meta.current.rev });
      setMeta({ rev: r.rev, synced: true, pending: latest.current !== body });
      setSync(latest.current !== body ? 'saving' : 'synced'); setSyncMsg(''); setSavedAt(new Date());
      if (latest.current !== body) schedule(300);
    } catch (e) {
      const err = e as ApiError;
      if (err?.status === 409 && err.body?.store) {
        // Another device saved first: merge both, then save the result on top of theirs.
        const merged = mergeStores(normalizeStore(err.body.store as Partial<Store>), latest.current);
        setMeta({ rev: Number(err.body.rev) || 0, pending: true });
        setStoreRaw(merged);
        schedule(200);
      } else if (err?.status === 0) {
        setSync('offline'); setSyncMsg('Offline: saved on this device, will sync when you’re back online.'); schedule(15_000);
      } else {
        setSync('error'); setSyncMsg(err?.message || 'Couldn’t save to your account.'); schedule(30_000);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);
  const schedule = (ms: number) => { clearTimeout(pushTimer.current); pushTimer.current = setTimeout(() => void push(), ms); };

  // Load: this browser's copy first (instant), then the account's.
  useEffect(() => {
    setStoreRaw(loadStore(userId)); meta.current = loadMeta(userId); loaded.current = !api;
    if (!api) return;
    let off = false;
    const load = () => api.careerWorkspace().then((w) => {
      if (off) return;
      const local = latest.current;
      const hasLocal = local.docs.length > 0 || local.apps.length > 0;
      if (!w.store) {
        setMeta({ rev: w.rev, pending: hasLocal }); // first time: this browser's documents move to the account
      } else {
        const server = normalizeStore(w.store as Partial<Store>);
        if (hasLocal && (!meta.current.synced || meta.current.pending)) {
          setStoreRaw(meta.current.pending && meta.current.rev === w.rev ? local : mergeStores(server, local));
          setMeta({ rev: w.rev, pending: true });
        } else {
          setStoreRaw(server);
          setMeta({ rev: w.rev, pending: false, synced: true });
        }
      }
      loaded.current = true;
      setSync(meta.current.pending ? 'saving' : 'synced');
      if (meta.current.pending) schedule(100);
    }).catch((e: ApiError) => {
      if (off) return;
      setSync('offline'); setSyncMsg(e?.status === 0 ? 'Offline: saved on this device, will sync when you’re back online.' : 'Couldn’t reach your account, saved on this device for now.');
      setTimeout(() => { if (!off && !loaded.current) void load(); }, 20_000);
    });
    void load();
    return () => { off = true; clearTimeout(pushTimer.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, api]);

  // Every change: this browser now, the account shortly after.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const ok = saveStore(userId, store);
    setLocalError(!ok);
    if (!api) { if (ok) setSavedAt(new Date()); return; }
    if (meta.current.pending && loaded.current) schedule(1200);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, userId]);
  // User edits (not server loads) mark the workspace as needing a sync.
  const setStore = useCallback((fn: (s: Store) => Store) => {
    setMeta({ pending: true });
    if (api) setSync((st) => (st === 'offline' || st === 'error' ? st : 'saving')); // never claim "saved" while a save is queued
    setStoreRaw(fn);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // Back on this tab with nothing unsaved: pick up changes made on another device.
  useEffect(() => {
    if (!api) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || !loaded.current || meta.current.pending) return;
      api.careerWorkspace().then((w) => {
        if (meta.current.pending || !w.store || w.rev === meta.current.rev) return;
        setStoreRaw(normalizeStore(w.store as Partial<Store>));
        setMeta({ rev: w.rev, synced: true });
      }).catch(() => { /* offline: keep this copy */ });
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => { document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, userId]);

  useEffect(() => {
    const flush = () => { saveStore(userId, latest.current); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [userId]);
  /** Save to the account right now (the Save button). Resolves true when it's saved. */
  const saveNow = useCallback(async () => {
    clearTimeout(pushTimer.current);
    await new Promise((r) => setTimeout(r, 0)); // let the last edit land in `latest`
    saveStore(userId, latest.current);
    if (!api) return true;
    setMeta({ pending: true });
    await push();
    return !meta.current.pending;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, userId, push]);
  return { store, setStore, savedAt, saveError: localError || sync === 'error', sync, syncMsg, saveNow };
}

/* ---------- undo / redo (200 steps, typing is grouped) ---------- */
export function useHistory<T>(docId: string, get: () => T, set: (v: T) => void) {
  const past = useRef<T[]>([]);
  const future = useRef<T[]>([]);
  const last = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const [, bump] = useState(0);
  useEffect(() => { past.current = []; future.current = []; last.current = { key: '', at: 0 }; bump((n) => n + 1); }, [docId]);
  /** Call before a change. Same `key` within 800 ms = one undo step (typing). */
  const record = useCallback((key = '') => {
    const t = Date.now();
    if (key && key === last.current.key && t - last.current.at < 800) { last.current.at = t; return; }
    past.current.push(structuredClone(get()));
    if (past.current.length > MAX_UNDO) past.current.shift();
    future.current = [];
    last.current = { key, at: t };
    bump((n) => n + 1);
  }, [get]);
  const undo = useCallback(() => {
    const prev = past.current.pop();
    if (prev === undefined) return;
    future.current.push(structuredClone(get()));
    last.current = { key: '', at: 0 };
    set(prev); bump((n) => n + 1);
  }, [get, set]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    if (next === undefined) return;
    past.current.push(structuredClone(get()));
    last.current = { key: '', at: 0 };
    set(next); bump((n) => n + 1);
  }, [get, set]);
  return { record, undo, redo, canUndo: past.current.length > 0, canRedo: future.current.length > 0, steps: past.current.length };
}

export function pushVersion<T>(versions: Version<T>[], data: T, name: string, auto: boolean): Version<T>[] {
  const v = { id: uid(), name, at: now(), auto, data: structuredClone(data) };
  const next = [v, ...versions];
  // Keep every named version; trim the oldest automatic ones.
  while (next.length > MAX_VERSIONS) {
    const i = next.map((x) => x.auto).lastIndexOf(true);
    if (i < 0) break;
    next.splice(i, 1);
  }
  return next;
}

/* ---------- offscreen render: measure, PDF ---------- */
export function renderOffscreen<R>(node: ReactNode, width: number, fn: (el: HTMLElement) => R | Promise<R>): Promise<R> {
  const host = document.createElement('div');
  host.className = 'rb-offscreen';
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  return Promise.resolve()
    .then(() => fn(host.firstElementChild as HTMLElement))
    .finally(() => { root.unmount(); host.remove(); });
}

type PdfOpts = { page: 'a4' | 'letter'; fileName: string; title: string; text: string };
export async function downloadPagePdf(node: ReactNode, opts: PdfOpts) {
  const { pdf, pages } = await buildPagePdf(node, opts);
  pdf.save(opts.fileName);
  return pages;
}
/** The same PDF as a Blob (to attach to a job application instead of downloading). */
export async function pagePdfBlob(node: ReactNode, opts: Omit<PdfOpts, 'fileName'>): Promise<Blob> {
  const { pdf } = await buildPagePdf(node, { ...opts, fileName: '' });
  return pdf.output('blob');
}
async function buildPagePdf(node: ReactNode, opts: PdfOpts) {
  const [{ toPng }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  const P = PAGE[opts.page];
  return renderOffscreen(node, P.w, async (paper) => {
    await document.fonts?.ready;
    const imgs = [...paper.querySelectorAll('img')];
    await Promise.all(imgs.map((im) => (im.complete ? null : new Promise((r) => { im.onload = im.onerror = r; }))));
    const w = paper.offsetWidth;
    const h = Math.max(paper.offsetHeight, P.h);
    const png = await toPng(paper, { pixelRatio: 2, width: w, height: h, style: { boxShadow: 'none', transform: 'none' } });
    const pdf = new jsPDF({ unit: 'mm', format: opts.page, compress: true });
    const imgH = (h * P.mmW) / w;
    const pages = Math.max(1, Math.ceil(imgH / P.mmH - 0.02));
    for (let i = 0; i < pages; i++) {
      if (i) pdf.addPage();
      pdf.addImage(png, 'PNG', 0, -i * P.mmH, P.mmW, imgH, 'page', 'FAST');
    }
    // Invisible text layer, so the PDF is searchable and readable by ATS software.
    pdf.setPage(1);
    pdf.setFontSize(6);
    pdf.text(pdf.splitTextToSize(opts.text.replace(/[^\x20-\x7E\n -ÿ•–]/g, ' '), P.mmW - 20), 10, 10, { renderingMode: 'invisible' });
    pdf.setProperties({ title: opts.title, creator: 'Huddle Resume' });
    return { pdf, pages };
  });
}

/**
 * Shrink spacing, then line height, then text size until the page fits in
 * `pages` pages. Returns the new design, or null when it can't fit.
 */
export async function fitDesign(render: (d: Design) => ReactNode, design: Design, pages: number): Promise<{ design: Design; fits: boolean }> {
  const P = PAGE[design.page];
  const limit = P.h * pages;
  const measure = (d: Design) => renderOffscreen(render(d), P.w, (el) => el.offsetHeight);
  let d = { ...design };
  if ((await measure(d)) <= limit + 2) return { design: d, fits: true };
  const steps: ((x: Design) => Design | null)[] = [
    (x) => (x.gap > 6 ? { ...x, gap: x.gap - 2 } : null),
    (x) => (x.margin > 8 ? { ...x, margin: x.margin - 1 } : null),
    (x) => (x.lineHeight > 1.2 ? { ...x, lineHeight: Math.round((x.lineHeight - 0.05) * 100) / 100 } : null),
    (x) => (x.fontSize > 8.5 ? { ...x, fontSize: x.fontSize - 0.5 } : null),
  ];
  for (let round = 0; round < 40; round++) {
    let changed = false;
    for (const step of steps) {
      const next = step(d);
      if (!next) continue;
      d = next; changed = true;
      if ((await measure(d)) <= limit + 2) return { design: d, fits: true };
    }
    if (!changed) break;
  }
  return { design: d, fits: false };
}

/** Resize an uploaded photo to a small square JPEG data URL. */
export function photoToDataUrl(file: File, size = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) { reject(new Error('Choose a PNG, JPG or WebP image.')); return; }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That image could not be read.')); };
    img.src = url;
  });
}

/* ---------- rich text box ---------- */
export function RichBox({ value, onChange, rows = 4, label, focusLine, testId }: {
  value: string; onChange: (v: string) => void; rows?: number; label: string; focusLine?: number; testId?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const ta = ref.current;
    if (!ta || !focusLine) return;
    const lines = value.split('\n');
    const start = lines.slice(0, focusLine - 1).reduce((n, l) => n + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(start, start + (lines[focusLine - 1]?.length ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusLine]);
  const wrap = (a: string, b = a, placeholder = 'text') => {
    const ta = ref.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const sel = value.slice(s, e) || placeholder;
    const next = value.slice(0, s) + a + sel + b + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(s + a.length, s + a.length + sel.length); });
  };
  const bullets = () => {
    const ta = ref.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const ls = value.lastIndexOf('\n', s - 1) + 1;
    const le = value.indexOf('\n', e) === -1 ? value.length : value.indexOf('\n', e);
    const block = value.slice(ls, le).split('\n');
    const allOn = block.every((l) => /^\s*[-•]\s/.test(l));
    const out = block.map((l) => (allOn ? l.replace(/^\s*[-•]\s/, '') : /^\s*[-•]\s/.test(l) ? l : `- ${l}`)).join('\n');
    onChange(value.slice(0, ls) + out + value.slice(le));
    requestAnimationFrame(() => ta.focus());
  };
  return (
    <div className="aa-field aa-field--wide rb-rich">
      <span>{label}</span>
      <div className="rb-rich__bar" role="toolbar" aria-label={`${label} formatting`}>
        <button type="button" onClick={() => wrap('**')} title="Bold" aria-label="Bold"><b>B</b></button>
        <button type="button" onClick={() => wrap('*')} title="Italic" aria-label="Italic"><i>I</i></button>
        <button type="button" onClick={bullets} title="Bullet list" aria-label="Bullet list">•</button>
        <button type="button" onClick={() => wrap('[', '](https://)', 'link text')} title="Link" aria-label="Link"><Ic d={I.link} size={13} /></button>
        <small>**bold** · *italic* · - bullet</small>
      </div>
      <textarea ref={ref} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} data-testid={testId} />
    </div>
  );
}

/* ---------- structured date (month optional) ---------- */
export function DateInput({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean }) {
  const [y, m] = (value || '').split('-');
  const set = (yy: string, mm: string) => onChange(yy ? (mm ? `${yy}-${mm}` : yy) : '');
  return (
    <div className="aa-field rb-date-in">
      <span>{label}</span>
      <div>
        <select aria-label={`${label} month`} value={m ?? ''} disabled={disabled || !y} onChange={(e) => set(y, e.target.value)}>
          <option value="">Month</option>
          {MONTH_NAMES.map((n, i) => <option key={n} value={String(i + 1).padStart(2, '0')}>{n}</option>)}
        </select>
        <input aria-label={`${label} year`} inputMode="numeric" placeholder="Year" maxLength={4} value={y ?? ''} disabled={disabled}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 4); set(v, v.length === 4 ? m ?? '' : ''); }} />
      </div>
    </div>
  );
}

/* ---------- command bar (Ctrl/⌘ + K) ---------- */
export interface Command { id: string; label: string; group: string; hint?: string; run: () => void }
export function CommandBar({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? commands.filter((c) => `${c.group} ${c.label}`.toLowerCase().includes(t)) : commands;
  }, [q, commands]);
  useEffect(() => setSel(0), [q]);
  const run = (c?: Command) => { if (!c) return; onClose(); c.run(); };
  return (
    <div className="rb-modal" role="dialog" aria-modal="true" aria-label="Command bar" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rb-cmd">
        <div className="rb-cmd__in">
          <Ic d={I.search} />
          <input autoFocus placeholder="Type a command or search…" value={q} onChange={(e) => setQ(e.target.value)} data-testid="cmd-input"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(list.length - 1, s + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === 'Enter') run(list[sel]);
            }} />
          <kbd>Esc</kbd>
        </div>
        <ul className="rb-cmd__list" role="listbox">
          {list.length === 0 && <li className="rb-cmd__empty">No matching commands</li>}
          {list.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === sel} className={i === sel ? 'is-on' : ''} onMouseEnter={() => setSel(i)} onClick={() => run(c)}>
              <span className="rb-cmd__group">{c.group}</span><span>{c.label}</span>{c.hint && <kbd>{c.hint}</kbd>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';
export function timeAgo(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Scale a fixed-size page to its container's width. */
export function useFitScale(pageW: number, pad = 32) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.max(0.2, Math.min(1.4, (el.clientWidth - pad) / pageW))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageW, pad]);
  return { ref, scale };
}

/** "Saved to your account 12:03" / "Saving…" / offline / error, from the builder context. */
export function syncText(sync: SyncState, savedAt: Date | null, syncMsg: string, localError: boolean): string {
  if (sync === 'saving' || sync === 'loading') return sync === 'loading' ? 'Loading your documents…' : 'Saving…';
  if (sync === 'offline' || sync === 'error') return syncMsg || 'Not saved to your account yet.';
  if (localError) return 'Saved to your account (this browser’s storage is full).';
  return savedAt ? `Saved to your account ${savedAt.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : 'Saved to your account';
}
