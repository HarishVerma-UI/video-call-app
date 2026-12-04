// Job applications tracker: Board · List · Insights · Calendar, Saved → Offer,
// with contacts, notes, follow-ups, interviews (.ics), CSV import/export, and
// "Tailor a resume" / "Draft a cover letter" for a saved job.
import { useMemo, useRef, useState } from 'react';
import { useBuilder } from './ctx';
import {
  STATUSES, appsFromCsv, appsToCsv, draftLetter, icsFor, newApplication, newLetter, now, resumeBody, saveText, uid,
  type AppStatus, type Application, type ResumeDoc,
} from './model';
import { F, I, Ic } from './tools';

type ViewMode = 'board' | 'list' | 'insights' | 'calendar';

/** Guess role / company from a pasted posting (first lines, "at X", "Company: X"). */
function guessFromPosting(text: string): Partial<Application> {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const out: Partial<Application> = {};
  const co = /(?:company|employer|organisation|organization)\s*[:\-]\s*(.+)/i.exec(text)?.[1] ?? /\bat\s+([A-Z][\w&.\- ]{1,40})/.exec(lines[0] ?? '')?.[1];
  const loc = /(?:location)\s*[:\-]\s*(.+)/i.exec(text)?.[1];
  const sal = /(?:salary|ctc|compensation|pay)\s*[:\-]\s*(.+)/i.exec(text)?.[1];
  if (lines[0]) out.role = lines[0].replace(/\s+at\s+.*$/i, '').slice(0, 100);
  if (co) out.company = co.trim().slice(0, 80);
  if (loc) out.location = loc.trim().slice(0, 80);
  if (sal) out.salary = sal.trim().slice(0, 60);
  return out;
}

export function Applications() {
  const { store, setStore, updateApp, addDoc, toast } = useBuilder();
  const [mode, setMode] = useState<ViewMode>('board');
  const [editing, setEditing] = useState<Application | null>(null);
  const [q, setQ] = useState('');
  const [over, setOver] = useState<AppStatus | ''>('');
  const dragId = useRef('');
  const file = useRef<HTMLInputElement>(null);
  const resumes = store.docs.filter((d): d is ResumeDoc => d.kind === 'resume' && !d.deletedAt);

  const apps = useMemo(() => {
    const t = q.trim().toLowerCase();
    return store.apps.filter((a) => !t || `${a.company} ${a.role} ${a.location} ${a.contact}`.toLowerCase().includes(t)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [store.apps, q]);

  const save = (a: Application) => {
    const exists = store.apps.some((x) => x.id === a.id);
    setStore((s) => ({ ...s, apps: exists ? s.apps.map((x) => (x.id === a.id ? { ...a, updatedAt: now() } : x)) : [{ ...a, updatedAt: now() }, ...s.apps] }));
    setEditing(null);
  };
  const remove = (a: Application) => {
    setStore((s) => ({ ...s, apps: s.apps.filter((x) => x.id !== a.id) }));
    setEditing(null);
    toast(`Removed ${a.role || 'job'} at ${a.company || 'company'}.`, () => setStore((s) => ({ ...s, apps: [a, ...s.apps] })));
  };
  const setStatus = (id: string, status: AppStatus) => updateApp(id, (a) => ({ ...a, status }));

  const tailor = (a: Application) => {
    const base = resumes.find((r) => r.id === a.resumeId) ?? resumes[0];
    if (!base) { toast('Create a resume first, then tailor it.'); return; }
    const t = now();
    const copy: ResumeDoc = { ...structuredClone(base), id: uid(), name: `${base.name} · ${a.company || a.role}`, createdAt: t, updatedAt: t, versions: [], posting: a.posting, tags: [...new Set([...base.tags, 'tailored'])] };
    addDoc(copy, 'checks');
    save({ ...a, resumeId: copy.id });
  };
  const letter = (a: Application) => {
    const r = resumes.find((x) => x.id === a.resumeId) ?? resumes[0] ?? null;
    const l = newLetter(r);
    l.name = `Cover letter · ${a.company || a.role}`;
    l.company = a.company;
    l.subject = a.role ? `${a.role}${a.company ? ` at ${a.company}` : ''}` : '';
    if (r) l.body = draftLetter(resumeBody(r), { company: a.company, role: a.role, posting: a.posting });
    addDoc(l, true);
    save({ ...a, letterId: l.id });
  };

  const onCsv = async (f?: File) => {
    if (!f) return;
    try {
      const got = appsFromCsv(await f.text());
      if (!got.length) throw new Error('empty');
      setStore((s) => ({ ...s, apps: [...got, ...s.apps] }));
      toast(`Imported ${got.length} applications.`);
    } catch { toast('No applications found in that CSV. It needs at least company and role columns.'); }
    finally { if (file.current) file.current.value = ''; }
  };

  return (
    <div className="rb-apps" data-testid="rb-apps">
      <div className="rb-lib__bar">
        <div className="aa-search rb-lib__search"><Ic d={I.search} /><input placeholder="Search applications" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search applications" /></div>
        <div className="rb-seg" role="group" aria-label="View">
          {([['board', 'Board', I.board], ['list', 'List', I.list], ['insights', 'Insights', I.chart], ['calendar', 'Calendar', I.cal]] as const).map(([id, l, ic]) => (
            <button key={id} className={mode === id ? 'is-on' : ''} onClick={() => setMode(id)} aria-pressed={mode === id} data-testid={`rb-apps-${id}`}><Ic d={ic} size={14} /> {l}</button>
          ))}
        </div>
        <span className="aa-spacer" />
        <button className="aa-btn aa-btn--sm" onClick={() => file.current?.click()}><Ic d={I.upload} size={14} /> Import CSV</button>
        <button className="aa-btn aa-btn--sm" onClick={() => saveText(appsToCsv(store.apps), 'applications.csv', 'text/csv')} disabled={!store.apps.length}><Ic d={I.download} size={14} /> Export CSV</button>
        <button className="aa-btn aa-btn--primary" onClick={() => setEditing(newApplication())} data-testid="rb-app-new"><Ic d={I.plus} /> Save a job</button>
        <input ref={file} type="file" hidden accept=".csv,text/csv" onChange={(e) => void onCsv(e.target.files?.[0])} />
      </div>

      {store.apps.length === 0 ? (
        <div className="aa-card rb-empty">
          <h3>Track every application in one place</h3>
          <p>Save jobs you like, move them from Saved to Offer, set follow-ups and interviews, and tailor a resume or cover letter for each one.</p>
          <div className="rb-empty__btns"><button className="aa-btn aa-btn--primary" onClick={() => setEditing(newApplication())}>Save your first job</button></div>
        </div>
      ) : mode === 'board' ? (
        <div className="rb-board">
          {STATUSES.map((st) => {
            const col = apps.filter((a) => a.status === st.id);
            return (
              <div key={st.id} className={`rb-col${over === st.id ? ' is-over' : ''}`} data-testid={`rb-col-${st.id}`}
                onDragOver={(e) => { e.preventDefault(); setOver(st.id); }} onDragLeave={() => setOver('')}
                onDrop={(e) => { e.preventDefault(); setOver(''); if (dragId.current) setStatus(dragId.current, st.id); dragId.current = ''; }}>
                <div className="rb-col__head"><strong>{st.label}</strong><span className="rb-count">{col.length}</span></div>
                {col.map((a) => (
                  <button key={a.id} className="aa-card rb-jobcard" draggable onDragStart={() => { dragId.current = a.id; }} onClick={() => setEditing(a)} data-testid="rb-jobcard">
                    <strong>{a.role || 'Untitled role'}</strong>
                    <span>{a.company}{a.location ? ` · ${a.location}` : ''}</span>
                    {a.interviewAt && <small><Ic d={I.cal} size={12} /> {new Date(a.interviewAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small>}
                    {a.followUp && <small className={a.followUp < new Date().toISOString().slice(0, 10) ? 'is-late' : ''}><Ic d={I.clock} size={12} /> Follow up {a.followUp}</small>}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      ) : mode === 'list' ? (
        <div className="aa-card aa-table-wrap">
          <table className="rb-table">
            <thead><tr><th>Role</th><th>Company</th><th>Status</th><th>Location</th><th>Follow-up</th><th>Updated</th></tr></thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td><button className="rb-link" onClick={() => setEditing(a)}>{a.role || 'Untitled role'}</button></td>
                  <td>{a.company}</td>
                  <td><select value={a.status} onChange={(e) => setStatus(a.id, e.target.value as AppStatus)} aria-label={`Status of ${a.role}`}>{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></td>
                  <td>{a.location}</td><td>{a.followUp}</td><td>{new Date(a.updatedAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : mode === 'insights' ? <Insights apps={store.apps} /> : <Calendar apps={store.apps} open={setEditing} />}

      {editing && <JobModal app={editing} resumes={resumes} onClose={() => setEditing(null)} onSave={save} onDelete={store.apps.some((x) => x.id === editing.id) ? remove : undefined} onTailor={tailor} onLetter={letter} />}
    </div>
  );
}

function Insights({ apps }: { apps: Application[] }) {
  const by = (s: AppStatus) => apps.filter((a) => a.status === s).length;
  const applied = apps.filter((a) => a.status !== 'saved').length;
  const responded = by('interview') + by('offer');
  const max = Math.max(1, ...STATUSES.map((s) => by(s.id)));
  const today = new Date().toISOString().slice(0, 10);
  const due = apps.filter((a) => a.followUp && a.followUp <= today && a.status !== 'rejected' && a.status !== 'offer').length;
  const kpis = [
    { label: 'Total tracked', value: apps.length },
    { label: 'Applied', value: applied },
    { label: 'Response rate', value: applied ? `${Math.round((responded / applied) * 100)}%` : '–' },
    { label: 'Offers', value: by('offer') },
    { label: 'Follow-ups due', value: due },
  ];
  return (
    <div className="rb-insights" data-testid="rb-insights">
      <div className="rb-kpis">{kpis.map((k) => <div key={k.label} className="aa-card rb-kpi"><span>{k.label}</span><strong>{k.value}</strong></div>)}</div>
      <section className="aa-card rb-card">
        <h3>Pipeline</h3>
        <ul className="rb-parts">{STATUSES.map((s) => <li key={s.id}><span>{s.label}</span><span className="rb-bar"><i style={{ width: `${(by(s.id) / max) * 100}%` }} /></span><em>{by(s.id)}</em></li>)}</ul>
        <p className="rb-hint">Response rate = jobs that reached Interview or Offer, out of all jobs past Saved.</p>
      </section>
    </div>
  );
}

function Calendar({ apps, open }: { apps: Application[]; open: (a: Application) => void }) {
  const events = apps.flatMap((a) => [
    ...(a.interviewAt ? [{ a, when: a.interviewAt, kind: 'Interview' }] : []),
    ...(a.followUp ? [{ a, when: `${a.followUp}T09:00`, kind: 'Follow up' }] : []),
  ]).sort((x, y) => x.when.localeCompare(y.when));
  const today = new Date().toISOString().slice(0, 10);
  const groups = new Map<string, typeof events>();
  for (const e of events) { const d = e.when.slice(0, 10); groups.set(d, [...(groups.get(d) ?? []), e]); }
  return (
    <div className="rb-calendar" data-testid="rb-calendar">
      <div className="rb-inline">
        <p className="rb-hint">Interviews and follow-ups, in date order.</p>
        <span className="aa-spacer" />
        <button className="aa-btn aa-btn--sm" disabled={!events.length} onClick={() => saveText(icsFor(apps), 'job-applications.ics', 'text/calendar')}><Ic d={I.cal} size={14} /> Export to calendar (.ics)</button>
      </div>
      {events.length === 0 ? <div className="aa-card rb-empty"><p>No interviews or follow-ups yet. Add dates when you save a job.</p></div> : (
        [...groups.entries()].map(([d, list]) => (
          <section key={d} className={`aa-card rb-card rb-day${d < today ? ' is-past' : d === today ? ' is-today' : ''}`}>
            <h3>{new Date(d + 'T00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{d === today ? ' · Today' : ''}</h3>
            <ul className="rb-vlist">
              {list.map((e, i) => (
                <li key={i}><Ic d={e.kind === 'Interview' ? I.cal : I.clock} /><span><strong>{e.kind}: {e.a.role}</strong><small>{e.a.company}{e.kind === 'Interview' ? ` · ${new Date(e.when).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}` : ''}</small></span><button className="aa-btn aa-btn--sm" onClick={() => open(e.a)}>Open</button></li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function JobModal({ app, resumes, onClose, onSave, onDelete, onTailor, onLetter }: {
  app: Application; resumes: ResumeDoc[]; onClose: () => void; onSave: (a: Application) => void; onDelete?: (a: Application) => void;
  onTailor: (a: Application) => void; onLetter: (a: Application) => void;
}) {
  const [a, setA] = useState(app);
  const f = (k: keyof Application) => (e: { target: { value: string } }) => setA((x) => ({ ...x, [k]: e.target.value }));
  const valid = a.company.trim() || a.role.trim();
  return (
    <div className="rb-modal" role="dialog" aria-modal="true" aria-labelledby="rb-job-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="aa-card rb-jobmodal" onSubmit={(e) => { e.preventDefault(); if (valid) onSave(a); }} data-testid="rb-job-modal">
        <div className="rb-card__head"><h3 id="rb-job-title">{app.company || app.role ? `${app.role} · ${app.company}` : 'Save a job'}</h3><span className="aa-spacer" /><button type="button" className="aa-iconbtn" onClick={onClose} aria-label="Close"><Ic d={I.x} /></button></div>
        <div className="rb-jobmodal__body">
          <F label="Job posting" wide hint="Paste the description to keep it, match keywords and draft a letter.">
            <textarea rows={4} value={a.posting} onChange={f('posting')} data-testid="rb-job-posting" />
          </F>
          {a.posting.trim() && !a.role && !a.company && <button type="button" className="aa-btn aa-btn--sm" onClick={() => setA((x) => ({ ...x, ...guessFromPosting(x.posting) }))}>Fill details from the posting</button>}
          <div className="aa-form__grid rb-grid2">
            <F label="Role"><input value={a.role} onChange={f('role')} data-testid="rb-job-role" /></F>
            <F label="Company"><input value={a.company} onChange={f('company')} data-testid="rb-job-company" /></F>
            <F label="Status"><select value={a.status} onChange={f('status')} data-testid="rb-job-status">{STATUSES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></F>
            <F label="Location"><input value={a.location} onChange={f('location')} /></F>
            <F label="Link to the job"><input value={a.url} onChange={f('url')} placeholder="https://" /></F>
            <F label="Salary"><input value={a.salary} onChange={f('salary')} /></F>
            <F label="Contact"><input value={a.contact} onChange={f('contact')} placeholder="Talent Partner name, email" /></F>
            <F label="Follow up on"><input type="date" value={a.followUp} onChange={f('followUp')} /></F>
            <F label="Interview"><input type="datetime-local" value={a.interviewAt} onChange={f('interviewAt')} /></F>
            <F label="Outcome"><input value={a.outcome} onChange={f('outcome')} placeholder="e.g. Offer ₹18 LPA, declined" /></F>
            <F label="Resume sent"><select value={a.resumeId} onChange={f('resumeId')}><option value="">None</option>{resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></F>
          </div>
          <F label="Notes" wide><textarea rows={3} value={a.notes} onChange={f('notes')} /></F>
        </div>
        <div className="rb-jobmodal__foot">
          {onDelete && <button type="button" className="aa-btn aa-btn--sm aa-btn--danger" onClick={() => onDelete(app)}>Delete</button>}
          <button type="button" className="aa-btn aa-btn--sm" disabled={!valid} onClick={() => onTailor(a)} data-testid="rb-job-tailor"><Ic d={I.target} size={14} /> Tailor a resume</button>
          <button type="button" className="aa-btn aa-btn--sm" disabled={!valid} onClick={() => onLetter(a)} data-testid="rb-job-letter"><Ic d={I.mail} size={14} /> Draft cover letter</button>
          <span className="aa-spacer" />
          <button type="button" className="aa-btn aa-btn--sm" onClick={onClose}>Cancel</button>
          <button type="submit" className="aa-btn aa-btn--sm aa-btn--primary" disabled={!valid} data-testid="rb-job-save">Save</button>
        </div>
      </form>
    </div>
  );
}
