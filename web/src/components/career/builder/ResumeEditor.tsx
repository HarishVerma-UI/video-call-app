// Resume editor: Content · Design · Checks · Versions · Export & share · Notes,
// with a live page preview (click-to-select, element picker, page guides, zoom),
// 200-step undo, autosave, keyboard shortcuts and a searchable command bar.
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { atsScore, atsTone } from '../ats';
import { CvExportBar, cvToCsv } from '../CvExport';
import { useMasterCv } from '../MasterCv';
import { useBuilder } from './ctx';
import {
  ADDABLE, FONTS, KINDS, PAGE, TEMPLATES, addSkillToResume, defaultDesign, emptyItem, fileBase, keywordMatch, newSection, readabilityChecks,
  resumeBody, resumeParas, buildDocx, cvPaperFor, fontCss, saveBlob, saveText, toCvData, toJsonResume, toMarkdown, toPlainText, tplInfo, uid,
  type Design, type Finding, type Item, type ResumeBody, type ResumeDoc, type Section, type SectionKind, type TplId, type Version,
} from './model';
import { ResumePage, type Pick } from './Page';
import {
  CommandBar, DateInput, F, I, Ic, MOD, RichBox, downloadPagePdf, fitDesign, photoToDataUrl, pushVersion, syncText, timeAgo, useFitScale, useHistory,
  type Command,
} from './tools';
import { confirmDialog } from '../../ConfirmDialog';
import { AUTO, SkillTargetPicker, targetFor } from './SkillTargetPicker';
import { originalCase } from '../skillPlace';

type Tab = 'content' | 'design' | 'checks' | 'versions' | 'export' | 'notes';
const TABS: { id: Tab; label: string }[] = [
  { id: 'content', label: 'Content' }, { id: 'design', label: 'Design' }, { id: 'checks', label: 'Checks' },
  { id: 'versions', label: 'Versions' }, { id: 'export', label: 'Export & share' }, { id: 'notes', label: 'Notes' },
];
const AUTO_VERSION_MS = 10 * 60e3;
const SWATCHES = ['#1f2937', '#4f46e5', '#0ea5e9', '#0f766e', '#16a34a', '#ca8a04', '#ea580c', '#be123c', '#9333ea', '#475569'];

interface Sel { sectionId?: string; itemId?: string; line?: number; n: number }

export function ResumeEditor({ doc, initialTab }: { doc: ResumeDoc; initialTab?: string }) {
  const { updateDoc, nav, savedAt, saveError, sync, syncMsg, saveDoc, mainId } = useBuilder();
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initialTab) ? initialTab as Tab : 'content');
  const [sel, setSel] = useState<Sel>({ n: 0 });
  const [open, setOpen] = useState<Set<string>>(() => new Set(doc.sections.slice(0, 2).map((s) => s.id)));
  const [cmd, setCmd] = useState(false);
  const [picker, setPicker] = useState(false);
  const [guides, setGuides] = useState(true);
  const [mobile, setMobile] = useState<'edit' | 'preview'>('edit');
  const [flash, setFlash] = useState('');
  const body = useMemo(() => resumeBody(doc), [doc]);

  // ---- history + versions ----
  const docRef = useRef(doc);
  docRef.current = doc;
  const getBody = useCallback(() => resumeBody(docRef.current), []);
  const setBody = useCallback((b: ResumeBody) => updateDoc(doc.id, (d) => ({ ...d, ...b })), [doc.id, updateDoc]);
  const hist = useHistory(doc.id, getBody, setBody);
  const change = useCallback((fn: (b: ResumeBody) => ResumeBody, key = '') => {
    hist.record(key);
    updateDoc(doc.id, (d) => {
      const r = d as ResumeDoc;
      const cur = resumeBody(r);
      const last = r.versions.find((v) => v.auto) ?? r.versions[0];
      const versions = !last || Date.now() - Date.parse(last.at) > AUTO_VERSION_MS ? pushVersion(r.versions, cur, 'Autosave', true) : r.versions;
      return { ...r, ...fn(cur), versions };
    });
  }, [doc.id, hist, updateDoc]);
  const say = (t: string) => { setFlash(t); setTimeout(() => setFlash((x) => (x === t ? '' : x)), 2500); };
  const saveVersion = useCallback((name?: string) => {
    updateDoc(doc.id, (d) => ({ ...(d as ResumeDoc), versions: pushVersion((d as ResumeDoc).versions, resumeBody(d as ResumeDoc), name || `Saved ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`, false) }));
    say('Version saved');
  }, [doc.id, updateDoc]);

  // ---- helpers ----
  const setSection = (id: string, fn: (s: Section) => Section, key = '') => change((b) => ({ ...b, sections: b.sections.map((s) => (s.id === id ? fn(s) : s)) }), key);
  const setItem = (sid: string, iid: string, fn: (i: Item) => Item, key = '') => setSection(sid, (s) => ({ ...s, items: s.items.map((i) => (i.id === iid ? fn(i) : i)) }), key);
  const addSection = (kind: SectionKind, title?: string) => {
    const s = newSection(kind, { title: title || KINDS[kind].label, items: kind === 'summary' ? [] : [emptyItem()] });
    change((b) => ({ ...b, sections: [...b.sections, s] }));
    setOpen((o) => new Set(o).add(s.id));
    setTab('content');
    select({ sectionId: s.id });
  };
  const select = (p: Omit<Sel, 'n'>) => {
    if (p.sectionId) setOpen((o) => new Set(o).add(p.sectionId!));
    setSel((s) => ({ ...p, n: s.n + 1 }));
    setMobile('edit');
  };
  useEffect(() => {
    const id = sel.itemId ?? sel.sectionId;
    if (!id) return;
    const t = setTimeout(() => document.getElementById(`rb-ed-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    return () => clearTimeout(t);
  }, [sel]);
  const setDesign = (patch: Partial<Design>, key = '') => change((b) => ({ ...b, design: { ...b.design, ...patch } }), key);

  const onPick = (p: Pick) => {
    if (picker) {
      setDesign({ customCss: `${body.design.customCss.trimEnd()}${body.design.customCss.trim() ? '\n\n' : ''}${p.cls} {\n  \n}` });
      setPicker(false); setTab('design'); say(`Added ${p.cls} to Custom styles`);
      return;
    }
    if (p.sectionId || p.itemId) { setTab('content'); select({ sectionId: p.sectionId, itemId: p.itemId }); }
    else if (p.cls.match(/name|headline|contact|photo|header/)) { setTab('content'); select({ sectionId: 'basics' }); }
  };

  // ---- export ----
  const [busy, setBusy] = useState('');
  const exportAs = async (kind: ExportKind) => {
    const base = fileBase(doc.name);
    setBusy(kind);
    try {
      if (kind === 'pdf') {
        const pages = await downloadPagePdf(<ResumePage body={body} docId={doc.id} />, { page: body.design.page, fileName: `${base}.pdf`, title: body.basics.name || doc.name, text: toPlainText(body) });
        say(`PDF downloaded (${pages} page${pages > 1 ? 's' : ''})`);
      } else if (kind === 'docx') saveBlob(await buildDocx(resumeParas(body), { title: doc.name, color: body.design.primary, font: fontCss(body.design), page: body.design.page }), `${base}.docx`);
      else if (kind === 'md') saveText(toMarkdown(body), `${base}.md`, 'text/markdown');
      else if (kind === 'txt') saveText(toPlainText(body), `${base}.txt`);
      else if (kind === 'csv') saveText(cvToCsv(toCvData(body)), `${base}.csv`, 'text/csv');
      else if (kind === 'json') saveText(JSON.stringify({ ...doc, versions: [] }, null, 2), `${base}.huddle.json`, 'application/json');
      else saveText(JSON.stringify(toJsonResume(body), null, 2), `${base}.resume.json`, 'application/json');
    } catch { say('Export failed, please try again'); }
    finally { setBusy(''); }
  };
  const fit = async (pages: number) => {
    setBusy('fit');
    try {
      const r = await fitDesign((d) => <ResumePage body={{ ...body, design: d }} docId={doc.id} />, body.design, pages);
      setDesign(r.design);
      say(r.fits ? `Fits on ${pages} page${pages > 1 ? 's' : ''}` : 'Tightened as far as it goes, trim some content to fit');
    } finally { setBusy(''); }
  };

  // ---- keyboard + commands ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); hist.undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); hist.redo(); }
      else if (k === 'k') { e.preventDefault(); setCmd((c) => !c); }
      else if (k === 's') { e.preventDefault(); saveVersion(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hist, saveVersion]);
  const commands: Command[] = [
    ...TABS.map((t) => ({ id: `tab-${t.id}`, group: 'Go to', label: t.label, run: () => setTab(t.id) })),
    { id: 'undo', group: 'Edit', label: 'Undo', hint: `${MOD} Z`, run: hist.undo },
    { id: 'redo', group: 'Edit', label: 'Redo', hint: `${MOD} ⇧ Z`, run: hist.redo },
    { id: 'version', group: 'Edit', label: 'Save a version', hint: `${MOD} S`, run: () => saveVersion() },
    ...ADDABLE.map((k) => ({ id: `add-${k}`, group: 'Add section', label: KINDS[k].label, run: () => addSection(k) })),
    ...TEMPLATES.map((t) => ({ id: `tpl-${t.id}`, group: 'Template', label: `${t.name} (${t.columns === 1 ? 'one column' : 'two columns'}${t.atsSafe ? ', ATS-safe' : ''})`, run: () => setDesign({ template: t.id, primary: t.primary }) })),
    { id: 'fit1', group: 'Layout', label: 'Fit to one page', run: () => void fit(1) },
    { id: 'fit2', group: 'Layout', label: 'Fit to two pages', run: () => void fit(2) },
    { id: 'a4', group: 'Layout', label: 'Paper: A4', run: () => setDesign({ page: 'a4' }) },
    { id: 'letter', group: 'Layout', label: 'Paper: US Letter', run: () => setDesign({ page: 'letter' }) },
    { id: 'guides', group: 'View', label: guides ? 'Hide page breaks' : 'Show page breaks', run: () => setGuides((g) => !g) },
    { id: 'pick', group: 'View', label: 'Pick an element to style', run: () => setPicker(true) },
    { id: 'pdf', group: 'Export', label: 'Download PDF', run: () => void exportAs('pdf') },
    { id: 'docx', group: 'Export', label: 'Download Word (.docx)', run: () => void exportAs('docx') },
    { id: 'md', group: 'Export', label: 'Download Markdown', run: () => void exportAs('md') },
    { id: 'json', group: 'Export', label: 'Download JSON (huddlex)', run: () => void exportAs('json') },
    { id: 'jr', group: 'Export', label: 'Download JSON Resume', run: () => void exportAs('jsonresume') },
    { id: 'lib', group: 'Go to', label: 'Back to documents', run: () => nav({ v: 'library' }) },
  ];

  const P = PAGE[body.design.page];
  const panel = (() => {
    switch (tab) {
      case 'design': return <DesignPanel body={body} setDesign={setDesign} fit={fit} busy={busy} picker={picker} setPicker={setPicker} />;
      case 'checks': return <ChecksPanel doc={doc} body={body} go={(f) => { setTab('content'); select({ sectionId: f.sectionId, itemId: f.itemId, line: f.line }); }} setPosting={(p) => updateDoc(doc.id, (d) => ({ ...d, posting: p }))} addSkill={(k, key) => {
        // Into the member's own skills section / group, written as the job ad writes it.
        change((b) => addSkillToResume(b, originalCase(k, doc.posting), targetFor(b, key)));
      }} />;
      case 'versions': return <VersionsPanel versions={doc.versions} onSave={saveVersion}
        onRestore={(v) => { change(() => structuredClone(v.data)); say(`Restored “${v.name}”`); }}
        onDelete={(id) => updateDoc(doc.id, (d) => ({ ...(d as ResumeDoc), versions: (d as ResumeDoc).versions.filter((x) => x.id !== id) }))}
        render={(v) => <ResumePage body={v.data} docId={`v-${v.id}`} />} pageW={P.w} />;
      case 'export': return <ExportPanel docId={doc.id} body={body} exportAs={exportAs} busy={busy} />;
      case 'notes': return <NotesPanel doc={doc} />;
      default: return <ContentPanel body={body} change={change} setSection={setSection} setItem={setItem} addSection={addSection} open={open} setOpen={setOpen} sel={sel} />;
    }
  })();

  return (
    <div className="rb-editor" data-testid="rb-editor">
      <div className="rb-editor__bar">
        <button className="aa-btn aa-btn--sm" onClick={() => nav({ v: 'library' })}><Ic d={I.back} size={14} /> Documents</button>
        <input className="rb-editor__name" value={doc.name} aria-label="Resume name" onChange={(e) => updateDoc(doc.id, (d) => ({ ...d, name: e.target.value.slice(0, 120) }))} />
        <span className={`rb-saved${sync === 'error' || sync === 'offline' ? ' is-err' : ''}`} role="status" data-testid="rb-saved">
          {syncText(sync, savedAt, syncMsg, saveError && sync !== 'error')}
        </span>
        {flash && <span className="rb-flash" role="status">{flash}</span>}
        <div className="rb-editor__tools">
          <button className="aa-iconbtn" onClick={hist.undo} disabled={!hist.canUndo} title={`Undo (${MOD} Z)`} aria-label="Undo" data-testid="rb-undo"><Ic d={I.undo} /></button>
          <button className="aa-iconbtn" onClick={hist.redo} disabled={!hist.canRedo} title={`Redo (${MOD} ⇧ Z)`} aria-label="Redo" data-testid="rb-redo"><Ic d={I.redo} /></button>
          <button className="aa-btn aa-btn--sm" onClick={() => setCmd(true)} title={`Command bar (${MOD} K)`} data-testid="rb-cmd"><Ic d={I.search} size={14} /> Commands <kbd>{MOD} K</kbd></button>
          <button className="aa-btn aa-btn--sm" onClick={() => void exportAs('pdf')} disabled={!!busy} data-testid="rb-pdf">{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
          <button className="aa-btn aa-btn--sm aa-btn--primary" disabled={saving} data-testid="rb-save"
            title={mainId === doc.id ? 'Save, and update your profile, Job match and Jobs' : 'Save to your account'}
            onClick={async () => {
              setSaving(true);
              updateDoc(doc.id, (d) => ({ ...(d as ResumeDoc), versions: pushVersion((d as ResumeDoc).versions, resumeBody(d as ResumeDoc), `Saved ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`, false) }));
              const r = await saveDoc(doc.id);
              setSaving(false);
              say(!r.ok ? 'Couldn’t save to your account. Your changes are kept on this device; press Save to try again.' : r.everywhere ? 'Saved everywhere ✓' : 'Saved ✓');
            }}>
            <Ic d={I.check} size={14} /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
      <div className="rb-mobile-toggle rb-seg" role="group" aria-label="Show">
        <button className={mobile === 'edit' ? 'is-on' : ''} onClick={() => setMobile('edit')}>Edit</button>
        <button className={mobile === 'preview' ? 'is-on' : ''} onClick={() => setMobile('preview')}>Preview</button>
      </div>
      <div className={`rb-editor__body is-${mobile}`}>
        <div className="rb-panel">
          <div className="rb-tabs" role="tablist">
            {TABS.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => setTab(t.id)} data-testid={`rb-tab-${t.id}`}>{t.label}</button>)}
          </div>
          <div className="rb-panel__body">{panel}</div>
        </div>
        <Preview body={body} docId={doc.id} onPick={onPick} picker={picker} setPicker={setPicker} guides={guides} setGuides={setGuides} />
      </div>
      {cmd && <CommandBar commands={commands} onClose={() => setCmd(false)} />}
    </div>
  );
}

/* ================= preview ================= */
function Preview({ body, docId, onPick, picker, setPicker, guides, setGuides }: {
  body: ResumeBody; docId: string; onPick: (p: Pick) => void; picker: boolean; setPicker: (v: boolean) => void; guides: boolean; setGuides: (v: boolean) => void;
}) {
  const P = PAGE[body.design.page];
  const { ref, scale: fitScale } = useFitScale(P.w);
  const [zoom, setZoom] = useState<number | null>(null);
  const scale = zoom ?? fitScale;
  const pageRef = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(P.h);
  useEffect(() => {
    const el = pageRef.current?.firstElementChild as HTMLElement | null;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [body.design.page]);
  const pages = Math.max(1, Math.ceil(h / P.h - 0.01));
  return (
    <div className="rb-preview" ref={ref}>
      <div className="rb-preview__bar">
        <span data-testid="rb-pages">{pages} page{pages > 1 ? 's' : ''} · {P.label}</span>
        <span className="aa-spacer" />
        <button className="aa-iconbtn" onClick={() => setZoom(Math.max(0.3, scale - 0.1))} aria-label="Zoom out"><Ic d={I.zoomOut} /></button>
        <button className="aa-btn aa-btn--sm" onClick={() => setZoom(zoom === null ? 1 : null)}>{zoom === null ? 'Fit width' : `${Math.round(scale * 100)}%`}</button>
        <button className="aa-iconbtn" onClick={() => setZoom(Math.min(1.6, scale + 0.1))} aria-label="Zoom in"><Ic d={I.zoomIn} /></button>
        <button className={`aa-iconbtn${guides ? ' is-on' : ''}`} onClick={() => setGuides(!guides)} aria-pressed={guides} title="Page breaks" aria-label="Show page breaks"><Ic d="M3 12h3M9 12h6M18 12h3|M5 3h14v6H5z|M5 15h14v6H5z" /></button>
        <button className={`aa-iconbtn${picker ? ' is-on' : ''}`} onClick={() => setPicker(!picker)} aria-pressed={picker} title="Pick an element to style" aria-label="Element picker" data-testid="rb-picker"><Ic d={I.pick} /></button>
      </div>
      {picker && <p className="rb-picker-note" role="status">Click any part of the page to add a Custom style for it. <button onClick={() => setPicker(false)}>Cancel</button></p>}
      <div className="rb-preview__stage">
        <div className="rb-preview__scaler" style={{ width: P.w * scale, height: Math.max(h, P.h) * scale }}>
          <div ref={pageRef} className={`rb-preview__page${picker ? ' is-picking' : ''}`} style={{ transform: `scale(${scale})` }} title={picker ? 'Click to style this element' : 'Click to edit'} data-testid="rb-preview">
            <ResumePage body={body} docId={docId} onPick={onPick} />
            {guides && Array.from({ length: pages - 1 }, (_, i) => <div key={i} className="rb-break" style={{ top: (i + 1) * P.h }}><span>Page {i + 2}</span></div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= content ================= */
function ContentPanel({ body, change, setSection, setItem, addSection, open, setOpen, sel }: {
  body: ResumeBody; change: (fn: (b: ResumeBody) => ResumeBody, key?: string) => void;
  setSection: (id: string, fn: (s: Section) => Section, key?: string) => void;
  setItem: (sid: string, iid: string, fn: (i: Item) => Item, key?: string) => void;
  addSection: (k: SectionKind, title?: string) => void;
  open: Set<string>; setOpen: (fn: (o: Set<string>) => Set<string>) => void; sel: Sel;
}) {
  const b = body.basics;
  const [photoErr, setPhotoErr] = useState('');
  const setB = (k: keyof typeof b, v: string) => change((x) => ({ ...x, basics: { ...x.basics, [k]: v } }), `basics.${k}`);
  const drag = useRef<{ type: 'section' | 'item'; id: string; sid?: string } | null>(null);
  const [over, setOver] = useState('');
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const move = <T,>(xs: T[], from: number, to: number) => { const c = [...xs]; const [m] = c.splice(from, 1); c.splice(to, 0, m); return c; };
  const moveSection = (id: string, to: number) => change((x) => ({ ...x, sections: move(x.sections, x.sections.findIndex((s) => s.id === id), Math.max(0, Math.min(x.sections.length - 1, to))) }));
  const moveItem = (sid: string, iid: string, to: number) => setSection(sid, (s) => ({ ...s, items: move(s.items, s.items.findIndex((i) => i.id === iid), Math.max(0, Math.min(s.items.length - 1, to))) }));
  const two = tplInfo(body.design.template).columns === 2;
  const [addKind, setAddKind] = useState<SectionKind | ''>('');

  return (
    <div className="rb-content">
      <div className={`aa-card rb-sec${open.has('basics') ? ' is-open' : ''}${sel.sectionId === 'basics' ? ' is-sel' : ''}`} id="rb-ed-basics">
        <div className="rb-sec__head">
          <button className="rb-sec__toggle" onClick={() => toggle('basics')} aria-expanded={open.has('basics')}><Ic d={open.has('basics') ? I.down : 'M9 6l6 6-6 6'} /> <strong>Personal details</strong></button>
        </div>
        {open.has('basics') && (
          <div className="rb-sec__body">
            <div className="aa-form__grid rb-grid2">
              <F label="Full name"><input value={b.name} onChange={(e) => setB('name', e.target.value)} data-testid="rb-name" /></F>
              <F label="Headline"><input value={b.headline} onChange={(e) => setB('headline', e.target.value)} placeholder="e.g. Senior Front-End Engineer" data-testid="rb-headline" /></F>
              <F label="Email"><input type="email" value={b.email} onChange={(e) => setB('email', e.target.value)} data-testid="rb-email" /></F>
              <F label="Phone"><input value={b.phone} onChange={(e) => setB('phone', e.target.value)} data-testid="rb-phone" /></F>
              <F label="Location"><input value={b.location} onChange={(e) => setB('location', e.target.value)} /></F>
              <F label="Website"><input value={b.website} onChange={(e) => setB('website', e.target.value)} placeholder="yourname.dev" /></F>
            </div>
            <div className="rb-photo-row">
              {b.photo ? <img src={b.photo} alt="Your photo" className="rb-photo-thumb" /> : <span className="rb-photo-thumb rb-photo-thumb--empty"><Ic d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2|M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" size={22} /></span>}
              <label className="aa-btn aa-btn--sm">Upload photo<input type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = '';
                if (!f) return;
                try { setPhotoErr(''); const url = await photoToDataUrl(f); change((x) => ({ ...x, basics: { ...x.basics, photo: url } })); } catch (er) { setPhotoErr((er as Error).message); }
              }} /></label>
              {b.photo && <button className="aa-btn aa-btn--sm" onClick={() => change((x) => ({ ...x, basics: { ...x.basics, photo: '' } }))}>Remove</button>}
              <small className="rb-hint">Shown on templates with a photo; turn it off in Design. Many ATS-heavy employers prefer no photo.</small>
            </div>
            {photoErr && <p className="aa-msg" role="alert">{photoErr}</p>}
          </div>
        )}
      </div>

      {body.sections.map((s, si) => {
        const k = KINDS[s.kind];
        const isOpen = open.has(s.id);
        return (
          <div key={s.id} id={`rb-ed-${s.id}`} data-testid="rb-section" data-kind={s.kind}
            className={`aa-card rb-sec${isOpen ? ' is-open' : ''}${s.hidden ? ' is-hidden' : ''}${sel.sectionId === s.id && !sel.itemId ? ' is-sel' : ''}${over === s.id ? ' is-over' : ''}`}
            onDragOver={(e) => { if (drag.current?.type === 'section') { e.preventDefault(); setOver(s.id); } }}
            onDragLeave={() => setOver((o) => (o === s.id ? '' : o))}
            onDrop={(e) => { e.preventDefault(); setOver(''); if (drag.current?.type === 'section') moveSection(drag.current.id, si); drag.current = null; }}>
            <div className="rb-sec__head">
              <span className="rb-grip" draggable onDragStart={(e) => { drag.current = { type: 'section', id: s.id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.id); }} title="Drag to reorder" aria-hidden="true"><Ic d={I.grip} /></span>
              <button className="rb-sec__toggle" onClick={() => toggle(s.id)} aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${s.title}`}><Ic d={isOpen ? I.down : 'M9 6l6 6-6 6'} /></button>
              <input className="rb-sec__title" value={s.title} aria-label={`Section title (${k.label})`} onChange={(e) => setSection(s.id, (x) => ({ ...x, title: e.target.value }), `title.${s.id}`)} data-testid="rb-section-title" />
              {s.kind !== 'summary' && <span className="rb-count">{s.items.length}</span>}
              <span className="aa-spacer" />
              {two && <button className={`aa-iconbtn${s.column === 'side' ? ' is-on' : ''}`} onClick={() => setSection(s.id, (x) => ({ ...x, column: x.column === 'side' ? 'main' : 'side' }))} title={s.column === 'side' ? 'In sidebar, move to main column' : 'In main column, move to sidebar'} aria-label={`Column: ${s.column === 'side' ? 'sidebar' : 'main'}`}><Ic d={I.columns} /></button>}
              <button className="aa-iconbtn" onClick={() => setSection(s.id, (x) => ({ ...x, hidden: !x.hidden }))} title={s.hidden ? 'Show on page' : 'Hide from page'} aria-label={s.hidden ? `Show ${s.title}` : `Hide ${s.title}`} data-testid="rb-section-hide"><Ic d={s.hidden ? I.eyeOff : I.eye} /></button>
              <button className="aa-iconbtn" onClick={() => moveSection(s.id, si - 1)} disabled={si === 0} aria-label={`Move ${s.title} up`}><Ic d={I.up} /></button>
              <button className="aa-iconbtn" onClick={() => moveSection(s.id, si + 1)} disabled={si === body.sections.length - 1} aria-label={`Move ${s.title} down`}><Ic d={I.down} /></button>
              <button className="aa-iconbtn aa-iconbtn--danger" onClick={() => { const drop = () => change((x) => ({ ...x, sections: x.sections.filter((y) => y.id !== s.id) })); if (s.items.length === 0 && !s.text.trim()) drop(); else void confirmDialog({ title: `Delete the “${s.title}” section?`, message: `Its ${s.items.length} entries are removed too. You can undo.`, danger: true }).then((ok) => { if (ok) drop(); }); }} aria-label={`Delete ${s.title}`}><Ic d={I.trash} /></button>
            </div>
            {isOpen && (
              <div className="rb-sec__body">
                {s.kind === 'summary' ? (
                  <RichBox label="Summary" rows={5} value={s.text} onChange={(v) => setSection(s.id, (x) => ({ ...x, text: v }), `text.${s.id}`)} testId="rb-summary" />
                ) : (
                  <>
                    {s.items.map((it, ii) => (
                      <ItemCard key={it.id} s={s} it={it} idx={ii} count={s.items.length} sel={sel} over={over === it.id}
                        set={(fn, key) => setItem(s.id, it.id, fn, key)}
                        move={(to) => moveItem(s.id, it.id, to)}
                        dup={() => setSection(s.id, (x) => ({ ...x, items: [...x.items.slice(0, ii + 1), { ...structuredClone(it), id: uid() }, ...x.items.slice(ii + 1)] }))}
                        del={() => setSection(s.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))}
                        dragStart={() => { drag.current = { type: 'item', id: it.id, sid: s.id }; }}
                        dragOver={(e) => { if (drag.current?.type === 'item' && drag.current.sid === s.id) { e.preventDefault(); e.stopPropagation(); setOver(it.id); } }}
                        drop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(''); if (drag.current?.type === 'item' && drag.current.sid === s.id) moveItem(s.id, drag.current.id, ii); drag.current = null; }}
                      />
                    ))}
                    <button className="aa-btn aa-btn--sm rb-additem" onClick={() => setSection(s.id, (x) => ({ ...x, items: [...x.items, emptyItem()] }))} data-testid="rb-add-item"><Ic d={I.plus} size={14} /> Add {k.title.toLowerCase()}</button>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}

      <div className="aa-card rb-addsec">
        <select value={addKind} onChange={(e) => setAddKind(e.target.value as SectionKind)} aria-label="Section to add" data-testid="rb-add-kind">
          <option value="">Add a section…</option>
          {!body.sections.some((s) => s.kind === 'summary') && <option value="summary">Summary</option>}
          {ADDABLE.map((k) => <option key={k} value={k}>{KINDS[k].label}</option>)}
        </select>
        <button className="aa-btn aa-btn--primary aa-btn--sm" disabled={!addKind} data-testid="rb-add-section" onClick={() => {
          if (!addKind) return;
          const title = addKind === 'custom' ? prompt('Name of the new section', 'Custom section') : undefined;
          if (title === null) return;
          addSection(addKind, title || undefined); setAddKind('');
        }}><Ic d={I.plus} size={14} /> Add section</button>
      </div>
    </div>
  );
}

function ItemCard({ s, it, idx, count, sel, over, set, move, dup, del, dragStart, dragOver, drop }: {
  s: Section; it: Item; idx: number; count: number; sel: Sel; over: boolean;
  set: (fn: (i: Item) => Item, key?: string) => void; move: (to: number) => void; dup: () => void; del: () => void;
  dragStart: () => void; dragOver: (e: DragEvent) => void; drop: (e: DragEvent) => void;
}) {
  const k = KINDS[s.kind];
  const selected = sel.itemId === it.id;
  const [open, setOpen] = useState(!it.title);
  useEffect(() => { if (selected) setOpen(true); }, [selected, sel.n]);
  const f = (key: keyof Item) => (e: { target: { value: string } }) => set((i) => ({ ...i, [key]: e.target.value }), `${it.id}.${key}`);
  const label = it.title || it.subtitle || `New ${k.title.toLowerCase()}`;
  return (
    <div id={`rb-ed-${it.id}`} className={`rb-item-card${selected ? ' is-sel' : ''}${it.hidden ? ' is-hidden' : ''}${over ? ' is-over' : ''}`} onDragOver={dragOver} onDrop={drop} data-testid="rb-item">
      <div className="rb-item-card__head">
        <span className="rb-grip" draggable onDragStart={(e) => { dragStart(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', it.id); }} title="Drag to reorder" aria-hidden="true"><Ic d={I.grip} size={14} /></span>
        <button className="rb-item-card__label" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <strong>{label}</strong>{it.subtitle && it.title && <small>{it.subtitle}</small>}
        </button>
        <button className="aa-iconbtn" onClick={() => set((i) => ({ ...i, hidden: !i.hidden }))} aria-label={it.hidden ? `Show ${label}` : `Hide ${label}`} title={it.hidden ? 'Show on page' : 'Hide from page'}><Ic d={it.hidden ? I.eyeOff : I.eye} size={14} /></button>
        <button className="aa-iconbtn" onClick={() => move(idx - 1)} disabled={idx === 0} aria-label={`Move ${label} up`}><Ic d={I.up} size={14} /></button>
        <button className="aa-iconbtn" onClick={() => move(idx + 1)} disabled={idx === count - 1} aria-label={`Move ${label} down`}><Ic d={I.down} size={14} /></button>
        <button className="aa-iconbtn" onClick={dup} aria-label={`Duplicate ${label}`}><Ic d={I.copy} size={14} /></button>
        <button className="aa-iconbtn aa-iconbtn--danger" onClick={del} aria-label={`Delete ${label}`}><Ic d={I.trash} size={14} /></button>
      </div>
      {open && (
        <div className="rb-item-card__body">
          <div className="aa-form__grid rb-grid2">
            <F label={k.title}><input value={it.title} onChange={f('title')} data-testid="rb-item-title" /></F>
            {k.subtitle && <F label={k.subtitle}><input value={it.subtitle} onChange={f('subtitle')} data-testid="rb-item-subtitle" /></F>}
            {k.location && <F label="Location"><input value={it.location} onChange={f('location')} /></F>}
            {k.url && <F label="Link"><input value={it.url} onChange={f('url')} placeholder="https://" /></F>}
            {k.dates === 'range' && (
              <>
                <DateInput label="Start" value={it.start} onChange={(v) => set((i) => ({ ...i, start: v }), `${it.id}.start`)} />
                <DateInput label="End" value={it.end} disabled={it.current} onChange={(v) => set((i) => ({ ...i, end: v }), `${it.id}.end`)} />
                <label className="aa-checkline rb-current"><input type="checkbox" checked={it.current} onChange={(e) => set((i) => ({ ...i, current: e.target.checked, end: e.target.checked ? '' : i.end }))} /> I currently {s.kind === 'education' ? 'study' : 'work'} here</label>
              </>
            )}
            {k.dates === 'single' && <DateInput label="Date" value={it.start} onChange={(v) => set((i) => ({ ...i, start: v }), `${it.id}.start`)} />}
            {k.level && (
              <F label="Level">
                <div className="rb-levelpick" role="radiogroup" aria-label="Level">
                  {[0, 1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={it.level === n} className={n && n <= it.level ? 'is-on' : ''} onClick={() => set((i) => ({ ...i, level: n }))} aria-label={n ? `${n} of 5` : 'No level'}>{n ? '' : '–'}</button>)}
                </div>
              </F>
            )}
            {k.keywords && <F label={k.keywords} wide><input value={it.keywords} onChange={f('keywords')} placeholder="Comma separated" /></F>}
          </div>
          {k.description && <RichBox label={k.description} value={it.description} onChange={(v) => set((i) => ({ ...i, description: v }), `${it.id}.description`)} focusLine={selected ? sel.line : undefined} rows={s.kind === 'experience' ? 5 : 3} testId="rb-item-desc" />}
        </div>
      )}
    </div>
  );
}

/* ================= design ================= */
function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="aa-field rb-slider"><span>{label} <em>{value}{unit}</em></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
    </label>
  );
}
function DesignPanel({ body, setDesign, fit, busy, picker, setPicker }: {
  body: ResumeBody; setDesign: (p: Partial<Design>, key?: string) => void; fit: (n: number) => Promise<void>; busy: string; picker: boolean; setPicker: (v: boolean) => void;
}) {
  const d = body.design;
  const [filter, setFilter] = useState<'all' | '1' | '2' | 'ats'>('all');
  const list = TEMPLATES.filter((t) => filter === 'all' || (filter === 'ats' ? t.atsSafe : String(t.columns) === filter));
  return (
    <div className="rb-design">
      <section className="aa-card rb-card">
        <div className="rb-card__head"><h3>Template</h3>
          <div className="rb-seg" role="group" aria-label="Template filter">
            {([['all', 'All'], ['1', 'One column'], ['2', 'Two columns'], ['ats', 'ATS-safe']] as const).map(([id, l]) => <button key={id} className={filter === id ? 'is-on' : ''} onClick={() => setFilter(id)}>{l}</button>)}
          </div>
        </div>
        <div className="rb-tpls">
          {list.map((t) => (
            <button key={t.id} className={`rb-tpl${d.template === t.id ? ' is-on' : ''}`} onClick={() => setDesign({ template: t.id, primary: d.template === t.id ? d.primary : t.primary })} aria-pressed={d.template === t.id} data-testid={`rb-tpl-${t.id}`}>
              <div className="rb-tpl__thumb"><div className="rb-tpl__page"><ResumePage body={{ ...body, design: { ...d, template: t.id as TplId, primary: d.template === t.id ? d.primary : t.primary } }} docId={`tpl-${t.id}`} /></div></div>
              <strong>{t.name}</strong>
              <small>{t.columns === 1 ? 'One column' : 'Two columns'}{t.atsSafe ? ' · ATS-safe' : ''}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="aa-card rb-card">
        <h3>Colours</h3>
        <div className="rb-swatches" role="group" aria-label="Accent colour">
          {SWATCHES.map((c) => <button key={c} style={{ background: c }} className={d.primary === c ? 'is-on' : ''} onClick={() => setDesign({ primary: c })} aria-label={`Accent ${c}`} />)}
        </div>
        <div className="rb-grid3">
          <F label="Accent"><input type="color" value={d.primary} onChange={(e) => setDesign({ primary: e.target.value }, 'primary')} data-testid="rb-primary" /></F>
          <F label="Text"><input type="color" value={d.text} onChange={(e) => setDesign({ text: e.target.value }, 'text')} /></F>
          <F label="Background"><input type="color" value={d.background} onChange={(e) => setDesign({ background: e.target.value }, 'bg')} /></F>
        </div>
      </section>

      <section className="aa-card rb-card">
        <h3>Typography</h3>
        <div className="rb-grid2">
          <F label="Font"><select value={d.font} onChange={(e) => setDesign({ font: e.target.value as Design['font'] })} data-testid="rb-font">{FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></F>
          {d.font === 'custom' && <F label="Font name" hint="Any font installed on this device, e.g. Lato"><input value={d.customFont} onChange={(e) => setDesign({ customFont: e.target.value }, 'cf')} /></F>}
        </div>
        <Slider label="Text size" value={d.fontSize} min={8} max={14} step={0.5} unit="px" onChange={(v) => setDesign({ fontSize: v }, 'fs')} />
        <Slider label="Line height" value={d.lineHeight} min={1.1} max={1.9} step={0.05} unit="" onChange={(v) => setDesign({ lineHeight: v }, 'lh')} />
      </section>

      <section className="aa-card rb-card">
        <h3>Layout</h3>
        <div className="rb-grid2">
          <F label="Paper"><select value={d.page} onChange={(e) => setDesign({ page: e.target.value as Design['page'] })} data-testid="rb-paper"><option value="a4">A4 (210 × 297 mm)</option><option value="letter">US Letter (8.5 × 11 in)</option></select></F>
          <F label="Date format"><select value={d.dateFormat} onChange={(e) => setDesign({ dateFormat: e.target.value as Design['dateFormat'] })}><option value="MMM YYYY">Jan 2024</option><option value="MM/YYYY">01/2024</option><option value="YYYY">2024</option></select></F>
          {tplInfo(d.template).columns === 2 && (
            <F label="Sidebar"><select value={d.sidebar} onChange={(e) => setDesign({ sidebar: e.target.value as Design['sidebar'] })}><option value="left">Left</option><option value="right">Right</option></select></F>
          )}
        </div>
        <Slider label="Page margins" value={d.margin} min={6} max={25} step={1} unit="mm" onChange={(v) => setDesign({ margin: v }, 'mg')} />
        <Slider label="Section spacing" value={d.gap} min={4} max={28} step={1} unit="px" onChange={(v) => setDesign({ gap: v }, 'gap')} />
        {tplInfo(d.template).columns === 2 && <Slider label="Sidebar width" value={d.sidebarWidth} min={22} max={45} step={1} unit="%" onChange={(v) => setDesign({ sidebarWidth: v }, 'sw')} />}
        <label className="aa-checkline"><input type="checkbox" checked={d.showPhoto} onChange={(e) => setDesign({ showPhoto: e.target.checked })} /> Show photo</label>
        <label className="aa-checkline"><input type="checkbox" checked={d.showLevels} onChange={(e) => setDesign({ showLevels: e.target.checked })} /> Show skill / language levels</label>
        <div className="rb-fit">
          <span>Too long? Tighten spacing and text size automatically:</span>
          <button className="aa-btn aa-btn--sm" onClick={() => void fit(1)} disabled={!!busy} data-testid="rb-fit-1">{busy === 'fit' ? 'Fitting…' : 'Fit to 1 page'}</button>
          <button className="aa-btn aa-btn--sm" onClick={() => void fit(2)} disabled={!!busy}>Fit to 2 pages</button>
        </div>
      </section>

      <section className="aa-card rb-card">
        <div className="rb-card__head"><h3>Custom styles</h3>
          <button className={`aa-btn aa-btn--sm${picker ? ' is-on' : ''}`} onClick={() => setPicker(!picker)}><Ic d={I.pick} size={14} /> {picker ? 'Click the page…' : 'Pick element'}</button>
        </div>
        <p className="rb-hint">CSS applied only to this resume. Use the semantic classes: <code>.rb-name</code> <code>.rb-headline</code> <code>.rb-contact</code> <code>.rb-section-title</code> <code>.rb-item-title</code> <code>.rb-item-sub</code> <code>.rb-date</code> <code>.rb-desc</code> <code>.rb-tag</code> <code>.rb-side</code> <code>.rb-main</code>.</p>
        <textarea className="aa-json rb-css" rows={7} spellCheck={false} value={d.customCss} placeholder={'.rb-section-title {\n  letter-spacing: 0.12em;\n}'} onChange={(e) => setDesign({ customCss: e.target.value.slice(0, 8000) }, 'css')} aria-label="Custom CSS" data-testid="rb-css" />
      </section>
      <button className="aa-btn aa-btn--sm" onClick={() => { void confirmDialog({ title: 'Reset the design?', message: 'Colours, fonts and spacing go back to the template defaults. Your template stays the same.', confirmLabel: 'Reset' }).then((ok) => { if (ok) setDesign({ ...defaultDesign(d.template) }); }); }}>Reset design</button>
    </div>
  );
}

/* ================= checks ================= */
function ChecksPanel({ doc, body, go, setPosting, addSkill }: { doc: ResumeDoc; body: ResumeBody; go: (f: Finding) => void; setPosting: (p: string) => void; addSkill: (k: string, target: string) => void }) {
  const [target, setTarget] = useState(AUTO);
  const findings = useMemo(() => readabilityChecks(body), [body]);
  const cv = useMemo(() => toCvData(body), [body]);
  const ats = useMemo(() => atsScore(cv, { hasUploadedCV: true }), [cv]);
  const match = useMemo(() => (doc.posting.trim() ? keywordMatch(body, doc.posting) : null), [body, doc.posting]);
  const text = useMemo(() => toPlainText(body), [body]);
  const [copied, setCopied] = useState(false);
  const counts = { error: findings.filter((f) => f.severity === 'error').length, warn: findings.filter((f) => f.severity === 'warn').length, tip: findings.filter((f) => f.severity === 'tip').length };
  const two = tplInfo(body.design.template).columns === 2;
  return (
    <div className="rb-checks">
      <section className="aa-card rb-card" data-testid="rb-ats">
        <div className="rb-card__head"><h3>ATS score</h3><span className={`rb-score rb-score--${atsTone(ats.score)}`}>{ats.score}</span></div>
        <ul className="rb-parts">{ats.parts.map((p) => <li key={p.id}><span>{p.label}</span><span className="rb-bar"><i style={{ width: `${(p.got / p.max) * 100}%` }} /></span><em>{p.got}/{p.max}</em></li>)}</ul>
        {ats.missing.length > 0 && <p className="rb-hint">Common {ats.role.label} keywords not found: {ats.missing.slice(0, 8).join(', ')}.</p>}
        {two && <p className="rb-hint">Two-column layouts look great to people, but some older ATS read columns out of order. Use an ATS-safe template for online applications.</p>}
      </section>

      <section className="aa-card rb-card" data-testid="rb-findings">
        <div className="rb-card__head"><h3>Readability</h3>
          <span className="rb-counts"><span className="aa-pill aa-pill--crit">{counts.error} to fix</span><span className="aa-pill aa-pill--warn">{counts.warn} warnings</span><span className="aa-pill aa-pill--muted">{counts.tip} tips</span></span>
        </div>
        {findings.length === 0 ? <p className="rb-ok"><Ic d={I.check} /> No issues found. Nice work.</p> : (
          <ul className="rb-findings">
            {findings.map((f) => (
              <li key={f.id} className={`is-${f.severity}`}>
                <span className="rb-findings__dot" aria-label={f.severity} />
                <span>{f.text}</span>
                {(f.sectionId || f.itemId) && <button className="aa-btn aa-btn--sm" onClick={() => go(f)}>{f.line ? `Line ${f.line}` : 'Show'}</button>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="aa-card rb-card" data-testid="rb-jobmatch">
        <h3>Match a job posting</h3>
        <textarea className="aa-json" rows={5} value={doc.posting} onChange={(e) => setPosting(e.target.value.slice(0, 20000))} placeholder="Paste the job description here to see which of its keywords your resume covers." aria-label="Job posting" data-testid="rb-posting" />
        {match && (
          <>
            <div className="rb-card__head"><strong>Keyword match</strong><span className={`rb-score rb-score--${atsTone(match.score)}`} data-testid="rb-match-score">{match.score}%</span></div>
            <div className="rb-kw">
              {match.matched.map((k) => <span key={k} className="rb-kw__on"><Ic d={I.check} size={12} /> {k}</span>)}
              {match.missing.map((k) => <button key={k} className="rb-kw__off" onClick={() => addSkill(k, target)} title="Add to your skills (only if you really have it)" data-testid="rb-add-kw">+ {originalCase(k, doc.posting)}</button>)}
            </div>
            {match.missing.length > 0 && <SkillTargetPicker body={body} value={target} onChange={setTarget} />}
            <p className="rb-hint">Click a missing keyword to add it to Skills, only if it's true. Better still, work it into a bullet that shows you used it.</p>
          </>
        )}
      </section>

      <section className="aa-card rb-card">
        <div className="rb-card__head"><h3>What hiring software reads</h3>
          <button className="aa-btn aa-btn--sm" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } }}>{copied ? 'Copied' : 'Copy text'}</button>
        </div>
        <p className="rb-hint">This is the plain text in your PDF's text layer, in reading order. If something is missing here, an ATS won't see it.</p>
        <pre className="rb-plain" data-testid="rb-plain">{text}</pre>
      </section>
    </div>
  );
}

/* ================= versions (shared with letters) ================= */
export function VersionsPanel<T>({ versions, onSave, onRestore, onDelete, render, pageW }: {
  versions: Version<T>[]; onSave: (name?: string) => void; onRestore: (v: Version<T>) => void; onDelete: (id: string) => void; render: (v: Version<T>) => ReactNode; pageW: number;
}) {
  const [name, setName] = useState('');
  const [peek, setPeek] = useState<Version<T> | null>(null);
  const { ref, scale } = useFitScale(pageW, 40);
  return (
    <div className="rb-versions" data-testid="rb-versions">
      <section className="aa-card rb-card">
        <h3>Save a version</h3>
        <p className="rb-hint">Named versions are kept until you delete them. An automatic version is also saved every 10 minutes while you edit.</p>
        <div className="rb-inline">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Sent to Acme" aria-label="Version name" onKeyDown={(e) => { if (e.key === 'Enter') { onSave(name.trim() || undefined); setName(''); } }} data-testid="rb-version-name" />
          <button className="aa-btn aa-btn--primary aa-btn--sm" onClick={() => { onSave(name.trim() || undefined); setName(''); }} data-testid="rb-version-save">Save version</button>
        </div>
      </section>
      <section className="aa-card rb-card">
        <h3>History</h3>
        {versions.length === 0 ? <p className="rb-hint">No versions yet.</p> : (
          <ul className="rb-vlist">
            {versions.map((v) => (
              <li key={v.id} data-testid="rb-version">
                <Ic d={v.auto ? I.clock : I.star} />
                <span><strong>{v.name}</strong><small>{timeAgo(v.at)}</small></span>
                <button className="aa-btn aa-btn--sm" onClick={() => setPeek(v)}>Preview</button>
                <button className="aa-btn aa-btn--sm" onClick={() => { void confirmDialog({ title: `Restore “${v.name}”?`, message: 'You can undo this.', confirmLabel: 'Restore' }).then((ok) => { if (ok) onRestore(v); }); }} data-testid="rb-version-restore">Restore</button>
                <button className="aa-iconbtn aa-iconbtn--danger" onClick={() => onDelete(v.id)} aria-label={`Delete version ${v.name}`}><Ic d={I.trash} size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {peek && (
        <div className="rb-modal" role="dialog" aria-modal="true" aria-label={`Preview of ${peek.name}`} onMouseDown={(e) => e.target === e.currentTarget && setPeek(null)}>
          <div className="rb-peek" ref={ref}>
            <div className="rb-card__head"><h3>{peek.name}</h3><small>{new Date(peek.at).toLocaleString()}</small><span className="aa-spacer" />
              <button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => { onRestore(peek); setPeek(null); }}>Restore this version</button>
              <button className="aa-iconbtn" onClick={() => setPeek(null)} aria-label="Close"><Ic d={I.x} /></button>
            </div>
            <div className="rb-peek__stage"><div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: pageW }}>{render(peek)}</div></div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ================= export & share ================= */
type ExportKind = 'pdf' | 'docx' | 'md' | 'json' | 'jsonresume' | 'txt' | 'csv';
function ExportPanel({ docId, body, exportAs, busy }: { docId: string; body: ResumeBody; exportAs: (k: ExportKind) => Promise<void>; busy: string }) {
  const { cv: master } = useMasterCv();
  const { goStudio, mainId, makeMain } = useBuilder();
  const isMain = mainId === docId;
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cv = useMemo(() => toCvData(body), [body]);
  const formats: { id: ExportKind; label: string; desc: string }[] = [
    { id: 'pdf', label: 'PDF', desc: 'Exactly as previewed, with a searchable text layer for ATS.' },
    { id: 'docx', label: 'Word (.docx)', desc: 'Editable in Word or Google Docs; clean, ATS-friendly structure.' },
    { id: 'md', label: 'Markdown', desc: 'Plain text with headings, for GitHub, Notion or a personal site.' },
    { id: 'txt', label: 'Plain text', desc: 'For pasting into application forms.' },
    { id: 'csv', label: 'CSV', desc: 'One row per entry, opens in Excel or Google Sheets.' },
    { id: 'json', label: 'JSON (huddlex)', desc: 'Full backup including design. Import it again any time.' },
    { id: 'jsonresume', label: 'JSON Resume', desc: 'The open jsonresume.org format, works with other tools.' },
  ];
  const save = async () => {
    if (master.name && body.basics.name && master.name !== body.basics.name && !(await confirmDialog({ title: 'Replace your profile CV?', message: `Your profile CV is for “${master.name}”. Replace it with this resume (${body.basics.name})?`, confirmLabel: 'Replace' }))) return;
    setSaving(true); setMsg(null);
    const ok = await makeMain(docId);
    setMsg(ok
      ? { ok: true, text: 'Saved to your profile. This is now your main CV: Jobs, applications, talent partners and the studio use it, and your edits here keep syncing.' }
      : { ok: false, text: 'Could not save to your profile. Please try again.' });
    setSaving(false);
  };
  return (
    <div className="rb-export">
      <section className="aa-card rb-card" data-testid="rb-share">
        <h3>Use on huddlex</h3>
        {isMain
          ? <p className="rb-hint"><strong>This is your main CV.</strong> Edits here sync to Job match, Templates, your profile and job applications automatically.</p>
          : <p className="rb-hint">Make this resume your <strong>main CV</strong>: the one talent partners see, used for job applications and every Resume tool. Later edits keep syncing.</p>}
        <div className="rb-inline">
          {!isMain && <button className="aa-btn aa-btn--primary aa-btn--sm" onClick={() => void save()} disabled={saving} data-testid="rb-save-profile">{saving ? 'Saving…' : 'Make this my main CV'}</button>}
          {msg?.ok && <button className="aa-btn aa-btn--sm" onClick={() => goStudio('sync')}>View my profile →</button>}
        </div>
        {msg && <p className={`aa-msg${msg.ok ? ' aa-msg--ok' : ''}`} role="status">{msg.text}</p>}
      </section>
      <section className="aa-card rb-card" data-testid="rb-public">
        <h3>Public link</h3>
        <p className="rb-hint">Share this CV with anyone at <code>{location.host}/cv/your-name</code>, no sign-in needed. It looks exactly like your design here. Your phone and email stay hidden unless you choose to show them.</p>
        <CvExportBar cv={cv} tpl={cvPaperFor(body.design.template)} linkOnly resume={body} />
      </section>
      <section className="aa-card rb-card">
        <h3>Download</h3>
        <ul className="rb-formats">
          {formats.map((f) => (
            <li key={f.id}>
              <span><strong>{f.label}</strong><small>{f.desc}</small></span>
              <button className="aa-btn aa-btn--sm" onClick={() => void exportAs(f.id)} disabled={!!busy} data-testid={`rb-export-${f.id}`}><Ic d={I.download} size={14} /> {busy === f.id ? 'Preparing…' : 'Download'}</button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function NotesPanel({ doc }: { doc: ResumeDoc }) {
  const { updateDoc } = useBuilder();
  return (
    <div className="rb-notes">
      <section className="aa-card rb-card">
        <h3>Tags</h3>
        <input className="rb-input" defaultValue={doc.tags.join(', ')} placeholder="frontend, remote, 2026" aria-label="Tags"
          onBlur={(e) => updateDoc(doc.id, (d) => ({ ...d, tags: [...new Set(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 12) }))} />
      </section>
      <section className="aa-card rb-card">
        <h3>Private notes</h3>
        <p className="rb-hint">Only you see these. They never appear on the resume or in exports.</p>
        <textarea className="aa-json" rows={10} value={doc.notes} onChange={(e) => updateDoc(doc.id, (d) => ({ ...d, notes: e.target.value.slice(0, 20000) }))} aria-label="Private notes" />
      </section>
    </div>
  );
}
