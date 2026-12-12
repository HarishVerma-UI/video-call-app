// Document library: resumes + cover letters, search, tags, sort, grid/list,
// create / import / duplicate / rename / trash (30-day recovery with Undo).
import { useMemo, useRef, useState } from 'react';
import type { ParsedCv } from '@vca/shared';
import { useAuth } from '../../../auth/AuthContext';
import { useMasterCv } from '../MasterCv';
import { useBuilder } from './ctx';
import {
  MASTER_TAG, TRASH_DAYS, fromCvData, fromJsonResume, fromLinkedIn, isJsonResume, newLetter, newResume, now, uid,
  type Doc, type ResumeBody, type ResumeDoc,
} from './model';
import { LetterPage, ResumePage } from './Page';
import { I, Ic, timeAgo } from './tools';
import { confirmDialog } from '../../ConfirmDialog';

type Sort = 'updated' | 'created' | 'name';

function Thumb({ d }: { d: Doc }) {
  const { store } = useBuilder();
  return (
    <div className="rb-thumb" aria-hidden="true">
      <div className="rb-thumb__page">
        {d.kind === 'resume' ? <ResumePage body={d} docId={`thumb-${d.id}`} /> : <LetterPage letter={d} docs={store.docs} />}
      </div>
    </div>
  );
}

/** Read any supported file into a resume body. */
async function importFiles(files: File[], parse: (f: File) => Promise<ParsedCv>): Promise<{ name: string; body: ResumeBody; doc?: ResumeDoc }[]> {
  const out: { name: string; body: ResumeBody; doc?: ResumeDoc }[] = [];
  const csvs: Record<string, string> = {};
  for (const f of files) {
    const ext = f.name.toLowerCase().split('.').pop() ?? '';
    if (ext === 'json') {
      const j = JSON.parse(await f.text()) as Record<string, unknown>;
      if (j.kind === 'resume' && Array.isArray(j.sections)) {
        const d = j as unknown as ResumeDoc;
        out.push({ name: d.name || f.name.replace(/\.json$/i, ''), body: { basics: d.basics, sections: d.sections, design: d.design }, doc: d });
      } else if (Array.isArray(j.sections) && j.basics) {
        out.push({ name: f.name.replace(/\.json$/i, ''), body: j as unknown as ResumeBody });
      } else if (isJsonResume(j)) {
        const body = fromJsonResume(j);
        out.push({ name: body.basics.name ? `${body.basics.name}${body.basics.headline ? ` · ${body.basics.headline}` : ''}` : f.name.replace(/\.json$/i, ''), body });
      } else throw new Error(`${f.name} isn't a huddlex resume or JSON Resume file.`);
    } else if (ext === 'zip') {
      const { unzipSync, strFromU8 } = await import('fflate');
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (e) => e.name.toLowerCase().endsWith('.csv') && e.originalSize < 5e6 });
      for (const [k, v] of Object.entries(entries)) csvs[k] = strFromU8(v);
    } else if (ext === 'csv') {
      csvs[f.name] = await f.text();
    } else if (['pdf', 'docx', 'txt'].includes(ext)) {
      const p = await parse(f);
      out.push({ name: p.name ? `${p.name} (imported)` : f.name.replace(/\.\w+$/, ''), body: fromCvData({ name: p.name, title: p.headline, email: p.email, phone: p.phone, location: p.location, summary: p.summary, skills: p.skills, experience: p.experience, education: p.education }) });
    } else throw new Error(`${f.name}: use JSON, a LinkedIn export (ZIP or CSV), PDF, Word (.docx) or .txt.`);
  }
  if (Object.keys(csvs).length) {
    const body = fromLinkedIn(csvs);
    if (!body) throw new Error('No LinkedIn profile, positions, education or skills were found in those files.');
    out.push({ name: `${body.basics.name || 'LinkedIn'} (LinkedIn)`, body });
  }
  return out;
}

export function Library({ trash = false }: { trash?: boolean }) {
  const { store, setStore, updateDoc, addDoc, nav, toast, mainId, makeMain } = useBuilder();
  const { api } = useAuth();
  const { cv } = useMasterCv();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('updated');
  const [mode, setMode] = useState<'grid' | 'list'>(() => { try { return (localStorage.getItem('rb.libMode') as 'grid' | 'list') || 'grid'; } catch { return 'grid'; } });
  const [type, setType] = useState<'all' | 'resume' | 'letter'>('all');
  const [tag, setTag] = useState('');
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const setModeSaved = (m: 'grid' | 'list') => { setMode(m); try { localStorage.setItem('rb.libMode', m); } catch { /* ignore */ } };
  const allTags = useMemo(() => [...new Set(store.docs.filter((d) => !d.deletedAt).flatMap((d) => d.tags).filter((t) => t !== MASTER_TAG))].sort(), [store.docs]);
  const docs = useMemo(() => {
    const t = q.trim().toLowerCase();
    return store.docs
      .filter((d) => (trash ? !!d.deletedAt : !d.deletedAt))
      .filter((d) => type === 'all' || d.kind === type)
      .filter((d) => !tag || d.tags.includes(tag))
      .filter((d) => !t || `${d.name} ${d.tags.join(' ')} ${d.kind === 'resume' ? `${d.basics.name} ${d.basics.headline}` : d.company}`.toLowerCase().includes(t))
      .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'created' ? b.createdAt.localeCompare(a.createdAt) : b.updatedAt.localeCompare(a.updatedAt)));
  }, [store.docs, q, sort, type, tag, trash]);

  const create = (kind: 'blank' | 'master' | 'letter') => {
    setMenu(false);
    if (kind === 'letter') { addDoc(newLetter(), true); return; }
    const r = kind === 'master' ? newResume(cv.name ? `${cv.name} · ${cv.title || 'Resume'}` : 'My resume', fromCvData(cv)) : newResume();
    addDoc(r, true);
  };
  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true); setErr(''); setMenu(false);
    try {
      const got = await importFiles([...list], async (f) => (await api.parseCv(f, f.type || undefined)).parsed);
      got.forEach((g, i) => {
        const d = newResume(g.name, g.body);
        if (g.doc) { d.tags = g.doc.tags ?? []; d.notes = g.doc.notes ?? ''; }
        addDoc(d, i === got.length - 1);
      });
      if (got.length > 1) toast(`Imported ${got.length} resumes.`);
    } catch (e) { setErr(e instanceof Error ? e.message : 'That file could not be imported.'); }
    finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  const duplicate = (d: Doc) => {
    const t = now();
    addDoc({ ...structuredClone(d), id: uid(), name: `${d.name} (copy)`, createdAt: t, updatedAt: t, deletedAt: null, versions: [] } as Doc);
    toast(`Duplicated “${d.name}”.`);
  };
  const toTrash = (d: Doc) => {
    updateDoc(d.id, (x) => ({ ...x, deletedAt: now() }));
    toast(`Moved “${d.name}” to Trash.`, () => updateDoc(d.id, (x) => ({ ...x, deletedAt: null })));
  };
  const setMain = async (d: Doc) => {
    if (d.kind !== 'resume' || d.id === mainId) return;
    if (mainId && !(await confirmDialog({ title: `Make “${d.name}” your main CV?`, message: 'Job match, your profile and job applications will use it instead.', confirmLabel: 'Make main CV' }))) return;
    toast((await makeMain(d.id)) ? `“${d.name}” is now your main CV. Job match, Templates, your profile and Jobs use it.` : 'Couldn’t save it to your profile. Please try again.');
  };
  const restore = (d: Doc) => { updateDoc(d.id, (x) => ({ ...x, deletedAt: null })); toast(`Restored “${d.name}”.`); };
  const purge = async (d: Doc) => {
    if (!(await confirmDialog({ title: `Delete “${d.name}” forever?`, message: 'This can’t be undone.', danger: true }))) return;
    setStore((s) => ({ ...s, docs: s.docs.filter((x) => x.id !== d.id) }));
  };
  const editTags = (d: Doc) => {
    const v = prompt('Tags, separated by commas', d.tags.join(', '));
    if (v === null) return;
    updateDoc(d.id, (x) => ({ ...x, tags: [...new Set(v.split(',').map((t) => t.trim()).filter(Boolean))].slice(0, 12) }));
  };
  const daysLeft = (d: Doc) => Math.max(0, TRASH_DAYS - Math.floor((Date.now() - Date.parse(d.deletedAt!)) / 864e5));

  return (
    <div className="rb-lib" data-testid={trash ? 'rb-trash' : 'rb-library'}>
      <div className="rb-lib__bar">
        <div className="aa-search rb-lib__search"><Ic d={I.search} /><input placeholder={trash ? 'Search trash' : 'Search resumes and letters'} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search documents" /></div>
        <select value={type} onChange={(e) => setType(e.target.value as typeof type)} aria-label="Document type">
          <option value="all">All documents</option><option value="resume">Resumes</option><option value="letter">Cover letters</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="updated">Last edited</option><option value="created">Newest</option><option value="name">Name A–Z</option>
        </select>
        <div className="rb-seg" role="group" aria-label="View">
          <button className={mode === 'grid' ? 'is-on' : ''} onClick={() => setModeSaved('grid')} aria-label="Grid view" aria-pressed={mode === 'grid'}><Ic d={I.grid} /></button>
          <button className={mode === 'list' ? 'is-on' : ''} onClick={() => setModeSaved('list')} aria-label="List view" aria-pressed={mode === 'list'}><Ic d={I.list} /></button>
        </div>
        {!trash && (
          <div className="rb-menuwrap">
            <button className="aa-btn aa-btn--primary" onClick={() => setMenu((m) => !m)} aria-expanded={menu} data-testid="rb-new"><Ic d={I.plus} /> New</button>
            {menu && (
              <div className="rb-menu" role="menu">
                <button role="menuitem" onClick={() => create('blank')} data-testid="rb-new-blank"><Ic d={I.doc} /><span><strong>Blank resume</strong><small>Start from the standard sections</small></span></button>
                <button role="menuitem" onClick={() => create('master')} data-testid="rb-new-master"><Ic d={I.star} /><span><strong>From my master CV</strong><small>Copy the CV from your Resume studio</small></span></button>
                <button role="menuitem" onClick={() => create('letter')} data-testid="rb-new-letter"><Ic d={I.mail} /><span><strong>Cover letter</strong><small>Standalone, or linked to a resume</small></span></button>
                <button role="menuitem" onClick={() => file.current?.click()} data-testid="rb-import"><Ic d={I.upload} /><span><strong>Import…</strong><small>JSON Resume, huddlex JSON, LinkedIn export (ZIP/CSV), PDF, Word, TXT</small></span></button>
              </div>
            )}
            <input ref={file} type="file" hidden multiple accept=".json,.zip,.csv,.pdf,.docx,.txt,application/json,application/zip,text/csv,application/pdf,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => void onFiles(e.target.files)} data-testid="rb-import-file" />
          </div>
        )}
      </div>
      {allTags.length > 0 && !trash && (
        <div className="rb-tagbar" aria-label="Filter by tag">
          <button className={`aa-chip${!tag ? ' is-on' : ''}`} onClick={() => setTag('')}>All tags</button>
          {allTags.map((t) => <button key={t} className={`aa-chip${tag === t ? ' is-on' : ''}`} onClick={() => setTag(tag === t ? '' : t)}>#{t}</button>)}
        </div>
      )}
      {busy && <p className="aa-msg aa-msg--ok" role="status">Importing…</p>}
      {err && <p className="aa-msg" role="alert">{err}</p>}
      {trash && <p className="rb-note">Items in Trash are deleted for good after {TRASH_DAYS} days.</p>}

      {docs.length === 0 ? (
        <div className="aa-card rb-empty">
          {trash ? <p>Trash is empty.</p> : store.docs.some((d) => !d.deletedAt) ? <p>Nothing matches your search.</p> : (
            <>
              <h3>Create your first resume</h3>
              <p>Start blank, copy your master CV, or import a JSON Resume, LinkedIn export or an existing PDF / Word CV.</p>
              <div className="rb-empty__btns">
                <button className="aa-btn aa-btn--primary" onClick={() => create('master')}>Start from my master CV</button>
                <button className="aa-btn" onClick={() => create('blank')}>Blank resume</button>
                <button className="aa-btn" onClick={() => file.current?.click()}>Import a file</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className={mode === 'grid' ? 'rb-lib__grid' : 'rb-lib__list'}>
          {docs.map((d) => (
            <article key={d.id} className={`aa-card rb-doc${d.id === mainId ? ' is-main' : ''}`} data-testid="rb-doc" data-doc-kind={d.kind} data-main={d.id === mainId || undefined}>
              <button className="rb-doc__open" onClick={() => !trash && nav({ v: 'doc', id: d.id })} disabled={trash} aria-label={`Open ${d.name}`}>
                {mode === 'grid' && <Thumb d={d} />}
              </button>
              <div className="rb-doc__info">
                {renaming === d.id ? (
                  <input className="rb-doc__rename" autoFocus defaultValue={d.name} aria-label="Document name"
                    onBlur={(e) => { const v = e.target.value.trim(); if (v) updateDoc(d.id, (x) => ({ ...x, name: v.slice(0, 120) })); setRenaming(null); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }} />
                ) : (
                  <button className="rb-doc__name" onClick={() => !trash && nav({ v: 'doc', id: d.id })} disabled={trash}>{d.name}</button>
                )}
                <div className="rb-doc__meta">
                  <span className={`aa-pill ${d.kind === 'resume' ? 'aa-pill--member' : 'aa-pill--recruiter'}`}>{d.kind === 'resume' ? 'Resume' : 'Cover letter'}</span>
                  {d.id === mainId && !trash && <span className="rb-main-badge" data-testid="rb-main-badge" title="Synced to Job match, Templates, your profile and Jobs"><Ic d={I.star} size={12} /> Main CV</span>}
                  <span>{trash ? `${daysLeft(d)} days left` : `Edited ${timeAgo(d.updatedAt)}`}</span>
                </div>
                {d.tags.some((t) => t !== MASTER_TAG) && <div className="rb-doc__tags">{d.tags.filter((t) => t !== MASTER_TAG).map((t) => <span key={t}>#{t}</span>)}</div>}
              </div>
              <div className="rb-doc__acts">
                {trash ? (
                  <>
                    <button className="aa-btn aa-btn--sm" onClick={() => restore(d)} data-testid="rb-restore"><Ic d={I.restore} size={14} /> Restore</button>
                    <button className="aa-btn aa-btn--sm aa-btn--danger" onClick={() => purge(d)}>Delete forever</button>
                  </>
                ) : (
                  <>
                    {d.kind === 'resume' && d.id !== mainId && (
                      <button className="aa-iconbtn" title="Make this my main CV (synced everywhere)" aria-label={`Make ${d.name} my main CV`} onClick={() => void setMain(d)} data-testid="rb-make-main"><Ic d={I.star} /></button>
                    )}
                    <button className="aa-iconbtn" title="Rename" aria-label={`Rename ${d.name}`} onClick={() => setRenaming(d.id)}><Ic d="M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></button>
                    <button className="aa-iconbtn" title="Tags" aria-label={`Tags for ${d.name}`} onClick={() => editTags(d)}><Ic d={I.tag} /></button>
                    <button className="aa-iconbtn" title="Duplicate" aria-label={`Duplicate ${d.name}`} onClick={() => duplicate(d)} data-testid="rb-duplicate"><Ic d={I.copy} /></button>
                    <button className="aa-iconbtn aa-iconbtn--danger" title="Move to Trash" aria-label={`Move ${d.name} to Trash`} onClick={() => toTrash(d)} data-testid="rb-trash-doc"><Ic d={I.trash} /></button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
