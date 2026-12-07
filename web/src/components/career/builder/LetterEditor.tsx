// Cover letter editor: linked to a resume (sender details + design stay in sync)
// or independent; draft from a resume + job posting; versions; PDF/Word/MD/TXT.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder } from './ctx';
import {
  FONTS, PAGE, buildDocx, draftLetter, fileBase, fontCss, letterBody, letterMarkdown, letterParas, letterText, resumeBody, saveBlob, saveText,
  type LetterBody, type LetterDoc, type ResumeDoc,
} from './model';
import { LetterPage } from './Page';
import { VersionsPanel } from './ResumeEditor';
import { F, I, Ic, MOD, RichBox, downloadPagePdf, pushVersion, syncText, useFitScale, useHistory } from './tools';
import { confirmDialog } from '../../ConfirmDialog';

type Tab = 'write' | 'draft' | 'versions' | 'export';

export function LetterEditor({ doc }: { doc: LetterDoc }) {
  const { store, updateDoc, nav, savedAt, saveError, sync, syncMsg } = useBuilder();
  const [tab, setTab] = useState<Tab>('write');
  const [mobile, setMobile] = useState<'edit' | 'preview'>('edit');
  const [flash, setFlash] = useState('');
  const say = (t: string) => { setFlash(t); setTimeout(() => setFlash((x) => (x === t ? '' : x)), 2500); };
  const resumes = store.docs.filter((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt);
  const linked = resumes.find((r) => r.id === doc.resumeId) ?? null;
  // Linked letters follow the resume's colour and font.
  const view: LetterBody = useMemo(() => ({ ...letterBody(doc), ...(linked ? { primary: linked.design.primary, font: linked.design.font } : {}) }), [doc, linked]);
  const page = linked?.design.page ?? 'a4';

  const docRef = useRef(doc);
  docRef.current = doc;
  const hist = useHistory(doc.id, useCallback(() => letterBody(docRef.current), []), useCallback((b: LetterBody) => updateDoc(doc.id, (d) => ({ ...d, ...b })), [doc.id, updateDoc]));
  const set = (patch: Partial<LetterBody>, key = '') => {
    hist.record(key);
    updateDoc(doc.id, (d) => {
      const l = d as LetterDoc;
      const last = l.versions[0];
      const versions = !last || Date.now() - Date.parse(last.at) > 10 * 60e3 ? pushVersion(l.versions, letterBody(l), 'Autosave', true) : l.versions;
      return { ...l, ...patch, versions };
    });
  };
  const saveVersion = useCallback((name?: string) => {
    updateDoc(doc.id, (d) => ({ ...(d as LetterDoc), versions: pushVersion((d as LetterDoc).versions, letterBody(d as LetterDoc), name || `Saved ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`, false) }));
    say('Version saved');
  }, [doc.id, updateDoc]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); hist.undo(); }
      else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); hist.redo(); }
      else if (k === 's') { e.preventDefault(); saveVersion(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hist, saveVersion]);

  const [busy, setBusy] = useState('');
  const exportAs = async (k: 'pdf' | 'docx' | 'md' | 'txt') => {
    const base = fileBase(doc.name);
    setBusy(k);
    try {
      if (k === 'pdf') await downloadPagePdf(<LetterPage letter={view} docs={store.docs} page={page} />, { page, fileName: `${base}.pdf`, title: doc.name, text: letterText(view, store.docs) });
      else if (k === 'docx') saveBlob(await buildDocx(letterParas(view, store.docs), { title: doc.name, color: view.primary, font: fontCss({ font: view.font, customFont: '' }), page }), `${base}.docx`);
      else if (k === 'md') saveText(letterMarkdown(view, store.docs), `${base}.md`, 'text/markdown');
      else saveText(letterText(view, store.docs), `${base}.txt`);
    } catch { say('Export failed, please try again'); }
    finally { setBusy(''); }
  };

  const P = PAGE[page];
  const { ref, scale } = useFitScale(P.w);
  const sender = linked ? linked.basics : doc.sender;
  const setSender = (k: keyof typeof doc.sender, v: string) => set({ sender: { ...doc.sender, [k]: v } }, `sender.${k}`);

  return (
    <div className="rb-editor" data-testid="rb-letter-editor">
      <div className="rb-editor__bar">
        <button className="aa-btn aa-btn--sm" onClick={() => nav({ v: 'library' })}><Ic d={I.back} size={14} /> Documents</button>
        <input className="rb-editor__name" value={doc.name} aria-label="Letter name" onChange={(e) => updateDoc(doc.id, (d) => ({ ...d, name: e.target.value.slice(0, 120) }))} />
        <span className={`rb-saved${sync === 'error' || sync === 'offline' ? ' is-err' : ''}`} role="status">{syncText(sync, savedAt, syncMsg, saveError && sync !== 'error')}</span>
        {flash && <span className="rb-flash" role="status">{flash}</span>}
        <div className="rb-editor__tools">
          <button className="aa-iconbtn" onClick={hist.undo} disabled={!hist.canUndo} title={`Undo (${MOD} Z)`} aria-label="Undo"><Ic d={I.undo} /></button>
          <button className="aa-iconbtn" onClick={hist.redo} disabled={!hist.canRedo} title={`Redo (${MOD} ⇧ Z)`} aria-label="Redo"><Ic d={I.redo} /></button>
          <button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => void exportAs('pdf')} disabled={!!busy}>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</button>
        </div>
      </div>
      <div className="rb-mobile-toggle rb-seg" role="group" aria-label="Show">
        <button className={mobile === 'edit' ? 'is-on' : ''} onClick={() => setMobile('edit')}>Edit</button>
        <button className={mobile === 'preview' ? 'is-on' : ''} onClick={() => setMobile('preview')}>Preview</button>
      </div>
      <div className={`rb-editor__body is-${mobile}`}>
        <div className="rb-panel">
          <div className="rb-tabs" role="tablist">
            {([['write', 'Write'], ['draft', 'Draft from job'], ['versions', 'Versions'], ['export', 'Export']] as const).map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{l}</button>)}
          </div>
          <div className="rb-panel__body">
            {tab === 'write' && (
              <div className="rb-content">
                <section className="aa-card rb-card">
                  <h3>Sender</h3>
                  <F label="Linked resume" hint={linked ? 'Your details, colour and font come from this resume and stay in sync.' : 'Not linked: edit your details here.'}>
                    <select value={doc.resumeId ?? ''} onChange={(e) => {
                      const r = resumes.find((x) => x.id === e.target.value);
                      set({ resumeId: r?.id ?? null, sender: r ? { ...r.basics } : doc.sender, ...(r ? { primary: r.design.primary, font: r.design.font } : {}) });
                    }} data-testid="rb-letter-link">
                      <option value="">Not linked (customise independently)</option>
                      {resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </F>
                  {linked ? <p className="rb-hint">{[sender.name, sender.email, sender.phone].filter(Boolean).join(' · ') || 'The linked resume has no contact details yet.'}</p> : (
                    <div className="aa-form__grid rb-grid2">
                      <F label="Your name"><input value={sender.name} onChange={(e) => setSender('name', e.target.value)} /></F>
                      <F label="Headline"><input value={sender.headline} onChange={(e) => setSender('headline', e.target.value)} /></F>
                      <F label="Email"><input value={sender.email} onChange={(e) => setSender('email', e.target.value)} /></F>
                      <F label="Phone"><input value={sender.phone} onChange={(e) => setSender('phone', e.target.value)} /></F>
                      <F label="Location"><input value={sender.location} onChange={(e) => setSender('location', e.target.value)} /></F>
                      <F label="Accent"><input type="color" value={doc.primary} onChange={(e) => set({ primary: e.target.value }, 'primary')} /></F>
                      <F label="Font"><select value={doc.font} onChange={(e) => set({ font: e.target.value as LetterBody['font'] })}>{FONTS.filter((f) => f.id !== 'custom').map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></F>
                    </div>
                  )}
                </section>
                <section className="aa-card rb-card">
                  <h3>Recipient</h3>
                  <div className="aa-form__grid rb-grid2">
                    <F label="Name / title"><input value={doc.recipient} onChange={(e) => set({ recipient: e.target.value }, 'recipient')} placeholder="Hiring Manager" /></F>
                    <F label="Company"><input value={doc.company} onChange={(e) => set({ company: e.target.value }, 'company')} data-testid="rb-letter-company" /></F>
                    <F label="Address" wide><input value={doc.address} onChange={(e) => set({ address: e.target.value }, 'address')} /></F>
                    <F label="Date"><input type="date" value={doc.date} onChange={(e) => set({ date: e.target.value })} /></F>
                    <F label="Subject"><input value={doc.subject} onChange={(e) => set({ subject: e.target.value }, 'subject')} placeholder="Application for …" /></F>
                  </div>
                </section>
                <section className="aa-card rb-card">
                  <h3>Letter</h3>
                  <F label="Greeting" wide><input value={doc.greeting} onChange={(e) => set({ greeting: e.target.value }, 'greeting')} /></F>
                  <RichBox label="Body" rows={12} value={doc.body} onChange={(v) => set({ body: v }, 'body')} testId="rb-letter-body" />
                  <F label="Closing" wide><input value={doc.closing} onChange={(e) => set({ closing: e.target.value }, 'closing')} /></F>
                </section>
              </div>
            )}
            {tab === 'draft' && <DraftPanel doc={doc} resumes={resumes} onDraft={(b, meta) => { set({ body: b, ...meta }); setTab('write'); say('Draft written. Read it through and make it yours.'); }} />}
            {tab === 'versions' && <VersionsPanel versions={doc.versions} onSave={saveVersion}
              onRestore={(v) => { set(structuredClone(v.data)); say(`Restored “${v.name}”`); }}
              onDelete={(id) => updateDoc(doc.id, (d) => ({ ...(d as LetterDoc), versions: (d as LetterDoc).versions.filter((x) => x.id !== id) }))}
              render={(v) => <LetterPage letter={v.data} docs={store.docs} page={page} />} pageW={P.w} />}
            {tab === 'export' && (
              <section className="aa-card rb-card">
                <h3>Download</h3>
                <ul className="rb-formats">
                  {([['pdf', 'PDF', 'Exactly as previewed.'], ['docx', 'Word (.docx)', 'Editable in Word or Google Docs.'], ['md', 'Markdown', 'Plain text with formatting marks.'], ['txt', 'Plain text', 'For pasting into an application form or email.']] as const).map(([id, l, d]) => (
                    <li key={id}><span><strong>{l}</strong><small>{d}</small></span><button className="aa-btn aa-btn--sm" onClick={() => void exportAs(id)} disabled={!!busy}><Ic d={I.download} size={14} /> {busy === id ? 'Preparing…' : 'Download'}</button></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>
        <div className="rb-preview" ref={ref}>
          <div className="rb-preview__bar"><span>{P.label}</span></div>
          <div className="rb-preview__stage">
            <div className="rb-preview__scaler" style={{ width: P.w * scale, height: P.h * scale }}>
              <div className="rb-preview__page" style={{ transform: `scale(${scale})` }}><LetterPage letter={view} docs={store.docs} page={page} /></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function DraftPanel({ doc, resumes, onDraft }: { doc: LetterDoc; resumes: ResumeDoc[]; onDraft: (body: string, meta: Partial<LetterBody>) => void }) {
  const { store } = useBuilder();
  const [resumeId, setResumeId] = useState(doc.resumeId ?? resumes[0]?.id ?? '');
  const [appId, setAppId] = useState('');
  const app = store.apps.find((a) => a.id === appId);
  const [company, setCompany] = useState(doc.company);
  const [role, setRole] = useState('');
  const [posting, setPosting] = useState('');
  useEffect(() => { if (app) { setCompany(app.company); setRole(app.role); setPosting(app.posting); } }, [app]);
  const r = resumes.find((x) => x.id === resumeId);
  return (
    <section className="aa-card rb-card" data-testid="rb-draft">
      <h3>Draft from your resume and a job</h3>
      <p className="rb-hint">Writes a first draft using only facts from your resume (role, skills, results with numbers) and the keywords the job asks for. Nothing is invented; edit it into your own voice.</p>
      <div className="aa-form__grid rb-grid2">
        <F label="Resume"><select value={resumeId} onChange={(e) => setResumeId(e.target.value)}>{resumes.length === 0 && <option value="">No resumes yet</option>}{resumes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></F>
        <F label="Saved job (optional)"><select value={appId} onChange={(e) => setAppId(e.target.value)}><option value="">None</option>{store.apps.map((a) => <option key={a.id} value={a.id}>{a.role} · {a.company}</option>)}</select></F>
        <F label="Company"><input value={company} onChange={(e) => setCompany(e.target.value)} /></F>
        <F label="Role"><input value={role} onChange={(e) => setRole(e.target.value)} /></F>
      </div>
      <F label="Job posting (optional)" wide><textarea rows={6} value={posting} onChange={(e) => setPosting(e.target.value)} placeholder="Paste the job description" /></F>
      <div className="rb-inline">
        <button className="aa-btn aa-btn--primary aa-btn--sm" disabled={!r} data-testid="rb-draft-go" onClick={async () => {
          if (!r) return;
          if (doc.body.trim() && !(await confirmDialog({ title: 'Replace the letter?', message: 'The current letter body is replaced with a new draft. You can undo.', confirmLabel: 'Replace' }))) return;
          onDraft(draftLetter(resumeBody(r), { company, role, posting }), { company, subject: role ? `${role}${company ? ` at ${company}` : ''}` : doc.subject });
        }}>Write draft</button>
      </div>
    </section>
  );
}
