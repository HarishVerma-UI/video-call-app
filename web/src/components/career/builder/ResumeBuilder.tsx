// "New CV" menu: a full resume builder inside the Resume studio.
// Routes: /career/builder (documents), /career/builder/apps, /career/builder/trash,
// /career/builder/<docId>[/<tab>].
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { useMasterCv } from '../MasterCv';
import { jobText } from '../JdMatcher';
import { Applications } from './Applications';
import { Ctx, useBuilder, type BuilderCtx, type View } from './ctx';
import { LetterEditor } from './LetterEditor';
import { Library } from './Library';
import { MASTER_TAG, defaultDesign, fromCvData, newResume, now, pushVersionOf, toCvData, tplFromCvPaper, type Doc, type ResumeDoc } from './model';
import { ResumeEditor } from './ResumeEditor';
import { I, Ic, syncText, useBuilderStore } from './tools';
import './builder.css';

const BASE = '/career/builder';
function viewFromPath(): View {
  const seg = location.pathname.split('/').filter(Boolean).slice(2);
  if (!seg.length) return { v: 'library' };
  if (seg[0] === 'apps') return { v: 'apps' };
  if (seg[0] === 'trash') return { v: 'trash' };
  return { v: 'doc', id: seg[0], tab: seg[1] };
}
const pathFor = (v: View) => (v.v === 'library' ? BASE : v.v === 'doc' ? `${BASE}/${v.id}${v.tab ? `/${v.tab}` : ''}` : `${BASE}/${v.v}`);

function SyncNote() {
  const { sync, savedAt, syncMsg, saveError } = useBuilder();
  return <span className={`rb-hint rb-subnav__note${sync === 'error' || sync === 'offline' ? ' is-warn' : ''}`} role="status" data-testid="rb-sync">{syncText(sync, savedAt, syncMsg, saveError && sync !== 'error')}</span>;
}

export function ResumeBuilder({ goStudio }: { goStudio: BuilderCtx['goStudio'] }) {
  const { user, api } = useAuth();
  const { store, setStore, savedAt, saveError, sync, syncMsg } = useBuilderStore(user?.id ?? 'anon', api);
  const [view, setView] = useState<View>(viewFromPath);
  const [toastMsg, setToast] = useState<{ text: string; undo?: () => void; id: number } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onPop = () => { if (location.pathname.startsWith(BASE)) setView(viewFromPath()); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const nav = useCallback((v: View) => {
    const p = pathFor(v);
    if (location.pathname !== p) history.pushState(null, '', p);
    setView(v);
    window.scrollTo(0, 0);
  }, []);
  const toast = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo, id: Date.now() });
    toastTimer.current = setTimeout(() => setToast(null), undo ? 7000 : 3500);
  }, []);
  const updateDoc = useCallback((id: string, fn: (d: Doc) => Doc) => {
    setStore((s) => ({ ...s, docs: s.docs.map((d) => (d.id === id ? { ...fn(d), updatedAt: now() } : d)) }));
  }, [setStore]);
  const addDoc = useCallback((d: Doc, open?: boolean | string) => {
    setStore((s) => ({ ...s, docs: [d, ...s.docs] }));
    if (open) nav({ v: 'doc', id: d.id, tab: typeof open === 'string' ? open : undefined });
  }, [setStore, nav]);
  const updateApp = useCallback<BuilderCtx['updateApp']>((id, fn) => {
    setStore((s) => ({ ...s, apps: s.apps.map((a) => (a.id === id ? { ...fn(a), updatedAt: now() } : a)) }));
  }, [setStore]);

  // /career/builder?from=master[&tpl=<studio template>]: open the master CV here. One
  // "Master CV" document is reused; refreshing it saves the old content as a version first.
  const { cv: master, saveToProfile } = useMasterCv();
  const handledFrom = useRef(false);

  // The main CV: the resume tagged MASTER_TAG. Choosing it pushes it to masterCV + profile;
  // after that, its edits sync there too (debounced), so every page uses the same CV.
  const mainDoc = store.docs.find((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt && d.tags.includes(MASTER_TAG)) ?? null;
  const mainId = mainDoc?.id ?? null;
  const pushed = useRef<{ id: string | null; key: string }>({ id: null, key: '' });
  const makeMain = useCallback(async (id: string) => {
    const d = store.docs.find((x): x is ResumeDoc => x.id === id && x.kind === 'resume');
    if (!d) return false;
    setStore((s) => ({ ...s, docs: s.docs.map((x) => (x.kind !== 'resume' ? x : {
      ...x, tags: x.id === id ? [MASTER_TAG, ...x.tags.filter((t) => t !== MASTER_TAG)] : x.tags.filter((t) => t !== MASTER_TAG),
    })) }));
    const cv = toCvData(d);
    pushed.current = { id, key: JSON.stringify(cv) };
    try { await saveToProfile(cv); return true; } catch { return false; }
  }, [store.docs, setStore, saveToProfile]);
  useEffect(() => {
    if (!mainDoc) return;
    const cv = toCvData(mainDoc);
    const key = JSON.stringify(cv);
    // First sight of this main CV (page load, or it was just made main): nothing to push yet.
    if (pushed.current.id !== mainDoc.id) { pushed.current = { id: mainDoc.id, key }; return; }
    if (key === pushed.current.key) return;
    const t = setTimeout(() => {
      pushed.current = { id: mainDoc.id, key };
      saveToProfile(cv).catch(() => toast('Couldn’t sync your main CV to your profile. It will try again on your next edit.'));
    }, 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainDoc?.id, mainDoc?.updatedAt]);
  useEffect(() => {
    if (handledFrom.current) return;
    const q = new URLSearchParams(location.search);
    // ?tailor=<jobId> (Jobs → "Tailor my CV"): a copy of the master CV aimed at that job,
    // opened on Checks with the job description filled in.
    const tailor = q.get('tailor');
    if (tailor) {
      handledFrom.current = true;
      history.replaceState(null, '', BASE);
      api.job(tailor).then(({ job }) => {
        const d = newResume(`CV · ${job.title}${job.company ? ` at ${job.company}` : ''}`, fromCvData(master, defaultDesign('classic')));
        d.posting = jobText(job);
        d.tags = ['tailored'];
        setStore((s) => ({ ...s, docs: [d, ...s.docs] }));
        nav({ v: 'doc', id: d.id, tab: 'checks' });
        toast(`Made a copy of your CV for ${job.title}. Check the missing keywords below.`);
      }).catch(() => toast('Couldn’t open that job. It may have been closed.'));
      return;
    }
    if (q.get('from') !== 'master') return;
    handledFrom.current = true;
    const tpl = tplFromCvPaper(q.get('tpl'));
    const existing = store.docs.find((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt && d.tags.includes(MASTER_TAG));
    if (existing) {
      const body = fromCvData(master, tpl ? { ...existing.design, ...defaultDesign(tpl), page: existing.design.page } : existing.design);
      updateDoc(existing.id, (d) => ({ ...pushVersionOf(d as ResumeDoc, 'Before refresh from master CV'), basics: { ...body.basics, photo: (d as ResumeDoc).basics.photo, website: (d as ResumeDoc).basics.website }, sections: body.sections, design: body.design }));
      // This refresh came FROM the master CV; don't echo it back.
      pushed.current = { id: existing.id, key: JSON.stringify(toCvData({ ...existing, basics: { ...body.basics, photo: existing.basics.photo, website: existing.basics.website }, sections: body.sections, design: body.design })) };
      history.replaceState(null, '', `${BASE}/${existing.id}`);
      setView({ v: 'doc', id: existing.id });
    } else {
      const d = newResume('Master CV', fromCvData(master, defaultDesign(tpl ?? 'classic')));
      d.tags = [MASTER_TAG];
      setStore((s) => ({ ...s, docs: [d, ...s.docs] }));
      history.replaceState(null, '', `${BASE}/${d.id}`);
      setView({ v: 'doc', id: d.id });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ctx = useMemo<BuilderCtx>(() => ({ store, setStore, updateDoc, addDoc, updateApp, savedAt, saveError, sync, syncMsg, nav, toast, goStudio, mainId, makeMain }),
    [store, setStore, updateDoc, addDoc, updateApp, savedAt, saveError, sync, syncMsg, nav, toast, goStudio, mainId, makeMain]);

  const doc = view.v === 'doc' ? store.docs.find((d) => d.id === view.id && !d.deletedAt) : undefined;
  const counts = { docs: store.docs.filter((d) => !d.deletedAt).length, trash: store.docs.filter((d) => d.deletedAt).length, apps: store.apps.length };

  return (
    <Ctx.Provider value={ctx}>
      <div className="rb" data-testid="resume-builder">
        {view.v !== 'doc' && (
          <nav className="rb-subnav" aria-label="New CV">
            <button className={view.v === 'library' ? 'is-on' : ''} onClick={() => nav({ v: 'library' })} aria-current={view.v === 'library' ? 'page' : undefined} data-testid="rb-nav-docs"><Ic d={I.doc} /> Documents <span className="rb-count">{counts.docs}</span></button>
            <button className={view.v === 'apps' ? 'is-on' : ''} onClick={() => nav({ v: 'apps' })} aria-current={view.v === 'apps' ? 'page' : undefined} data-testid="rb-nav-apps"><Ic d={I.board} /> Applications <span className="rb-count">{counts.apps}</span></button>
            <button className={view.v === 'trash' ? 'is-on' : ''} onClick={() => nav({ v: 'trash' })} aria-current={view.v === 'trash' ? 'page' : undefined} data-testid="rb-nav-trash"><Ic d={I.trash} /> Trash <span className="rb-count">{counts.trash}</span></button>
            <span className="aa-spacer" />
            <SyncNote />
          </nav>
        )}
        {view.v === 'doc' ? (
          doc ? (doc.kind === 'resume' ? <ResumeEditor key={doc.id} doc={doc} initialTab={view.tab} /> : <LetterEditor key={doc.id} doc={doc} />) : (
            <div className="aa-card rb-empty"><h3>Document not found</h3><p>It may have been deleted or created in another browser.</p><button className="aa-btn aa-btn--primary" onClick={() => nav({ v: 'library' })}>Back to documents</button></div>
          )
        ) : view.v === 'apps' ? <Applications /> : <Library trash={view.v === 'trash'} />}
        {toastMsg && (
          <div className="rb-toast" role="status" key={toastMsg.id} data-testid="rb-toast">
            <span>{toastMsg.text}</span>
            {toastMsg.undo && <button onClick={() => { toastMsg.undo!(); setToast(null); }}>Undo</button>}
            <button onClick={() => setToast(null)} aria-label="Dismiss"><Ic d={I.x} size={14} /></button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}
