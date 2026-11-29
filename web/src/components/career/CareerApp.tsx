// Resume (route /career) — a full-screen member app built the same way as the admin and
// recruiter consoles (the isolated .admin-app / aa- shell), bundling every career
// tool: a multi-template CV generator with live preview, the AI CV builder chat,
// and expert CV session requests. Real profile data comes from Huddle.
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type FormEvent, type ReactNode,
} from 'react';
import type { CvChatMessage } from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import { Aperture } from '../Aperture';
import { cvErrorText } from '../../profile/ProfileContext';
import { useMoney } from '../../i18n';
import { CvExportBar } from './CvExport';
import { ProfileSyncPage, StudioDashboard, StudioStatus, type StudioSection } from './CareerDashboard';
import { EMPTY_CV, MasterCvProvider, PERSONAS, useMasterCv } from './MasterCv';
import { CV_LABELS, CvPaper, initials, type CvData, type TemplateId } from './CvPaper';
import { TemplateFilters, TemplateGallery, type GalleryTemplate, type TemplateFilter } from './TemplateGallery';
import { ResumeBuilder } from './builder/ResumeBuilder';
import '../../admin.css';
import './career.css';

/* ================= model ================= */

const TEMPLATES: GalleryTemplate[] = [
  { id: 'modern-tech', name: 'Modern Tech Clean', desc: 'Two columns, dark rail, pill skills', category: 'Tech' },
  { id: 'executive-classic', name: 'Executive Classic', desc: 'Serif, centered header, formal', category: 'Executive' },
  { id: 'minimalist-creative', name: 'Minimalist Creative', desc: 'Whitespace, oversized name', category: 'Minimal' },
  { id: 'startup-compact', name: 'Startup & Compact', desc: 'Dense one-page, two columns', category: 'Tech' },
  { id: 'ats-pro', name: 'ATS & Ivy League', desc: 'ATS-safe, clean hierarchy', category: 'Minimal' },
  { id: 'split-banner', name: 'Split Banner Pro', desc: 'Full-width header, two-column body', category: 'Executive' },
  { id: 'timeline-eng', name: 'Timeline Engineer', desc: 'Career timeline, monospace accents', category: 'Tech' },
  { id: 'nordic-right', name: 'Nordic Right Rail', desc: 'Soft sidebar, crisp grid', category: 'Minimal' },
  { id: 'bold-editorial', name: 'Bold Editorial', desc: 'Left accent bar, split header', category: 'Executive' },
  { id: 'modern-geometric', name: 'Modern Geometric', desc: 'Tinted header and initials badge', category: 'Tech' },
];

/* ================= helpers ================= */
function Ic({ d, size = 18 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{d.split('|').map((p, i) => <path key={i} d={p} />)}</svg>;
}
const ICON = {
  dash: 'M4 4h6v8H4z|M14 4h6v5h-6z|M14 13h6v7h-6z|M4 16h6v4H4z',
  cv: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z|M14 2v6h6M9 13h6M9 17h4',
  wand: 'M15 4V2M15 10V8M12.5 6.5h-2M19.5 6.5h-2|M5 19l9-9|M17 13l4 4-2 2-4-4z',
  target: 'M12 12m-9 0a9 9 0 1 0 18 0 9 9 0 1 0-18 0|M12 12m-5 0a5 5 0 1 0 10 0 5 5 0 1 0-10 0|M12 12m-1 0a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  expert: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2|M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8|M20 8v6M23 11h-6',
  clock: 'M12 8v4l3 2|M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z|M5 11a7 7 0 0 0 14 0M12 18v4',
  calendar: 'M8 2v4M16 2v4M3 10h18|M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z',
  shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z|M9 12l2 2 4-4',
  search: 'm21 21-4.3-4.3|M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z',
  next: 'M5 12h14|M13 6l6 6-6 6',
  copy: 'M9 9h10v10H9z|M5 15V5h10',
  print: 'M6 9V3h12v6|M6 18H4v-6h16v6h-2|M8 14h8v6H8z',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13',
  back: 'M15 18l-6-6 6-6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  check: 'M20 6 9 17l-5-5',
  sync: 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5|M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z',
  layers: 'M12 2 2 7l10 5 10-5-10-5z|M2 17l10 5 10-5|M2 12l10 5 10-5',
  edit: 'M12 20h9|M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
};
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}
function cvToText(cv: CvData, t: typeof CV_LABELS): string {
  const lines = [cv.name, cv.title, [cv.email, cv.phone, cv.location].filter(Boolean).join(' · '), '', t.summary.toUpperCase(), cv.summary, ''];
  lines.push(t.experience.toUpperCase());
  cv.experience.forEach((e) => { lines.push(`${e.title}, ${e.company} (${[e.start, e.end].filter(Boolean).join('–')})`); if (e.description) lines.push(e.description); lines.push(''); });
  lines.push(t.education.toUpperCase());
  cv.education.forEach((e) => lines.push(`${e.degree}, ${e.school} ${e.year ?? ''}`.trim()));
  lines.push('', t.skills.toUpperCase(), cv.skills.join(', '));
  return lines.join('\n');
}

/* ================= CV GENERATOR ================= */
function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`aa-field${wide ? ' aa-field--wide' : ''}`}><span>{label}</span>{children}</label>;
}
/** Shared top toolbar for both CV build views (sync, sample, copy, export). */
/** `middle`: extra controls between the left and right groups (e.g. template filters). */
function CvToolbar({ tpl, middle }: { tpl: TemplateId; middle?: ReactNode }) {
  const { cv, meta, pullFromProfile, loadSample } = useMasterCv();
  const [msg, setMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const t = CV_LABELS;
  const syncFromProfile = async () => {
    if (meta.dirty && !confirm('Replace your unsaved changes with your saved profile?')) return;
    setSyncing(true); setMsg('');
    try { await pullFromProfile(); setMsg('Synced from your Huddle profile.'); }
    catch { setMsg('Could not reach your profile, nothing changed.'); }
    finally { setSyncing(false); }
  };
  const copy = async () => setMsg((await copyText(cvToText(cv, t))) ? 'CV text copied to clipboard.' : 'Copy failed, select the preview manually.');
  return (
    <>
      <div className="cp-toolbar aa-toolbar cp-noprint">
        <button className="aa-btn cp-iconbtn" onClick={syncFromProfile} disabled={syncing} aria-label="Sync from my profile" title="Sync from my profile"><Ic d={ICON.sync} size={15} />{syncing && <span>Syncing…</span>}</button>
        <DemoMenu onPick={(p) => {
          if (meta.dirty && !confirm('Replace your unsaved changes with this demo CV?')) return;
          loadSample(p.id);
          setMsg(`Demo loaded: ${p.label}. It's an editable copy; your profile isn't changed.`);
        }} />
        {middle}
        <span className="aa-spacer" />
        <button className="aa-btn cp-iconbtn" onClick={copy} aria-label="Copy CV text" title="Copy CV text"><Ic d={ICON.copy} size={15} /></button>
        <CvExportBar cv={cv} tpl={tpl} />
      </div>
      {msg && <p className="aa-msg aa-msg--ok cp-noprint" role="status">{msg}</p>}
    </>
  );
}

/** "Start from a demo CV": recruiter-grade demo personas in one compact dropdown. */
function DemoMenu({ onPick }: { onPick: (p: (typeof PERSONAS)[number]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="cp-demo" ref={ref}>
      <button className="aa-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" title="Start from a recruiter-grade demo CV" data-testid="demo-menu">
        <Ic d={ICON.spark} size={15} /> Demo CV <Ic d="M6 9l6 6 6-6" size={14} />
      </button>
      {open && (
        <div className="cp-demo__menu" role="menu">
          <p className="cp-demo__hint">Recruiter-grade demos. Loads an editable copy, your profile isn't changed.</p>
          {PERSONAS.map((p) => {
            const [industry, role] = p.label.split(': ');
            return (
              <button key={p.id} role="menuitem" className="cp-demo__item" onClick={() => { setOpen(false); onPick(p); }}>
                <span className="cp-demo__ind">{industry}</span><span className="cp-demo__role">{role ?? p.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** 3D Template Stage — browse every template pre-filled with the member's real CV. */
function TemplateStagePage({ tpl, setTpl, go }: { tpl: TemplateId; setTpl: (id: TemplateId) => void; go: (s: StudioSection) => void }) {
  const { cv } = useMasterCv();
  const [cat, setCat] = useState<TemplateFilter>('All');
  return (
    <div className="cp-workspace cp-stage-page">
      <CvToolbar tpl={tpl} middle={(
        <div className="cp-tplbar" data-testid="template-filters">
          <span className="tg__title">Choose a template</span>
          <TemplateFilters value={cat} onChange={setCat} total={TEMPLATES.length} />
        </div>
      )} />
      <div className="aa-card cp-card cp-noprint cp-stage-card">
        <TemplateGallery
          templates={TEMPLATES} cv={cv} tpl={tpl} onSelect={setTpl} t={CV_LABELS} cat={cat} onCat={setCat}
          cta={<button className="aa-btn aa-btn--primary" onClick={() => go('editor')} data-testid="stage-use">Use this template &amp; edit <Ic d={ICON.next} size={15} /></button>}
        />
      </div>
    </div>
  );
}

/* ================= AI ROLE BUILDER ================= */
/* ─── AI CV builder: chat with Gemini (server-side), live CV preview ─── */
const CHAT_KEY = 'huddle.cvChat.v3'; // v3: the CV itself lives in masterCV
/** The conversation only — the CV it builds is masterCV, shared with every other screen. */
type ChatState = { messages: CvChatMessage[]; progress: number; suggestions: string[] };

function AiCvChatPage({ go }: { go: (s: StudioSection) => void }) {
  const { cv, setCv, saveToProfile: saveMaster, ats } = useMasterCv();
  const { api, user } = useAuth();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [state, setState] = useState<ChatState | null>(() => {
    try { const raw = sessionStorage.getItem(CHAT_KEY); return raw ? JSON.parse(raw) as ChatState : null; } catch { return null; }
  });
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  // Corner chat box: 'open' (docked), 'max' (large), 'min' (just the header). Remembered per tab.
  const [view, setViewState] = useState<'open' | 'max' | 'min'>(() => {
    try { const v = sessionStorage.getItem('huddle.cvBot.view'); return v === 'max' || v === 'min' ? v : 'open'; } catch { return 'open'; }
  });
  const [unread, setUnread] = useState(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const setView = (v: 'open' | 'max' | 'min') => {
    setViewState(v);
    if (v !== 'min') setUnread(0);
    try { sessionStorage.setItem('huddle.cvBot.view', v); } catch { /* ignore */ }
  };
  useEffect(() => {
    if (view !== 'max') return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setView('open'); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const [scale, setScale] = useState(0.6);

  useEffect(() => { api.cvChatStatus().then((r) => setConfigured(r.configured)).catch(() => setConfigured(false)); }, [api]);

  // Start a conversation from the current masterCV (so known facts aren't asked again).
  const fresh = useCallback((): ChatState => {
    const draft = cv;
    const first = (user?.name ?? '').split(' ')[0];
    const known = draft.title ? ` I can see you're a ${draft.title}, I'll use what's on your profile.` : '';
    return {
      messages: [{ role: 'assistant', text: `Hi${first ? ` ${first}` : ''}! 👋 I'm your AI CV Co-Pilot. Answer 3 quick questions (or just tap a suggestion) and I'll write a job-ready CV for you.${known}\n\nFirst: what job are you looking for?` }],
      progress: draft.experience.length ? 25 : 5,
      suggestions: draft.title
        ? [draft.title, 'A senior role in my field', 'Switch to a new field', 'Not sure yet, help me']
        : ['Customer support / BPO', 'Software engineer', 'Sales executive', 'Nurse / healthcare', 'Chef / hospitality', 'Fresher / first job'],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.name, cv.title, cv.experience.length]);
  useEffect(() => { if (!state && user) setState(fresh()); }, [state, user, fresh]);
  useEffect(() => { try { if (state) sessionStorage.setItem(CHAT_KEY, JSON.stringify(state)); } catch { /* ignore */ } }, [state]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [state?.messages.length, busy, view]);
  useEffect(() => {
    const fit = () => { const w = previewRef.current?.clientWidth; if (w) setScale(Math.min(1, Math.max(0.36, (w - 24) / 794))); };
    fit();
    // Re-fit when the preview's width changes (window resize, chat box docked / minimised).
    const ro = new ResizeObserver(fit);
    if (previewRef.current) ro.observe(previewRef.current);
    return () => ro.disconnect();
  }, []);

  const send = async (text: string) => {
    const msg = text.trim();
    if (!msg || busy || !state) return;
    const messages: CvChatMessage[] = [...state.messages, { role: 'user', text: msg }];
    setState({ ...state, messages, suggestions: [] });
    setInput(''); setErr(''); setNote(''); setBusy(true); setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 8000);
    try {
      const r = await api.cvChat({ messages, cv });
      setCv(() => ({ ...EMPTY_CV, ...r.cv }), 'ai'); // straight into masterCV — every screen updates
      setState({ messages: [...messages, { role: 'assistant', text: r.reply }], progress: r.progress, suggestions: r.suggestions });
      if (viewRef.current === 'min') setUnread((n) => n + 1); // reply arrived while minimised
    } catch (e) {
      setErr(cvErrorText(e));
      setState((s) => (s ? { ...s, messages: messages.slice(0, -1) } : s)); // let them resend
      setInput(msg);
    } finally {
      clearTimeout(slowTimer); setBusy(false); setSlow(false);
    }
  };

  const openInGenerator = () => go('editor'); // same masterCV — nothing to copy
  const saveToProfile = async () => {
    try { await saveMaster(); setNote('Saved to your profile. Jobs, applications and every Resume tool now use it.'); }
    catch (e) { setErr(cvErrorText(e)); }
  };
  const restart = () => { setState(fresh()); setErr(''); setNote(''); setInput(''); };
  // The AI marks missing numbers as [X+ calls/day] etc. — they must be filled in before use.
  const placeholders = useMemo(() => [...new Set(JSON.stringify(cv).match(/\[[^\]"]{1,40}\]/g) ?? [])], [cv]);

  if (configured === false) {
    return <div className="aa-card"><p className="cp-help">The AI CV builder isn’t set up on this server yet. An administrator needs to add a Gemini API key.</p></div>;
  }
  if (!state) return <div className="aa-card"><p className="cp-help">Loading…</p></div>;

  const minimised = view === 'min';
  return (
    <div className={`cp-role cp-role--${view}`}>
      <div className="aa-card cp-chat-cv">
        <div className="cp-chat-cv__head">
          <div><strong>Your CV</strong><span>{state.progress}% complete · ATS <b data-testid="chat-ats">{ats.score}</b> · builds live as you chat</span></div>
          <div className="cp-chat-cv__actions">
            <button className="aa-btn aa-btn--sm" onClick={() => void saveToProfile()} disabled={busy} data-testid="chat-save-profile"><Ic d={ICON.check} size={14} /> Save to my profile</button>
            <button className="aa-btn aa-btn--sm" onClick={openInGenerator} disabled={busy} data-testid="chat-open-generator" title="Change template or edit by hand in New CV"><Ic d={ICON.cv} size={14} /> Edit</button>
            <CvExportBar cv={cv} tpl="modern-tech" />
          </div>
        </div>
        <div className="cp-chat-cv__bar"><span style={{ width: `${state.progress}%` }} /></div>
        {placeholders.length > 0 && (
          <p className="aa-msg cp-chat-cv__todo" data-testid="chat-placeholders">
            Replace {placeholders.length} placeholder{placeholders.length > 1 ? 's' : ''} like <b>{placeholders[0]}</b> with your real numbers before you download or share, tell the AI or edit them in New CV.
          </p>
        )}
        {note && <p className="aa-msg aa-msg--ok">{note}</p>}
        <div className="cp-chat-cv__paper" ref={previewRef} data-testid="chat-preview">
          <div style={{ width: 794 * scale, height: 1123 * scale, margin: '0 auto' }}>
            <div style={{ width: 794, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
              <CvPaper cv={cv} tpl="modern-tech" t={CV_LABELS} />
            </div>
          </div>
        </div>
      </div>

      {/* The Co-Pilot lives in a corner chat box: minimise, restore or maximise it. */}
      <section className={`cp-bot cp-bot--${view}`} data-testid="cv-chat" aria-label="Huddle AI CV Co-Pilot chat">
        <header className="cp-bot__head" onClick={minimised ? () => setView('open') : undefined}>
          <span className="cp-bot__avatar"><Aperture open={0.42} className="mark" /></span>
          <div className="cp-bot__who">
            <strong>Huddle AI CV Co-Pilot</strong>
            <span>{busy ? 'Writing your CV…' : minimised ? `${state.progress}% complete · tap to chat` : 'Online · your CV builds as you answer'}</span>
          </div>
          {minimised && unread > 0 && <span className="cp-bot__badge" aria-label={`${unread} new message${unread > 1 ? 's' : ''}`} data-testid="chat-unread">{unread}</span>}
          <div className="cp-bot__btns" onClick={(e) => e.stopPropagation()}>
            {!minimised && <button className="cp-bot__btn" onClick={restart} disabled={busy} aria-label="Start over" title="Start over"><Ic d={ICON.sync} size={15} /></button>}
            {minimised
              ? <button className="cp-bot__btn" onClick={() => setView('open')} aria-label="Restore chat" title="Restore" data-testid="chat-restore"><Ic d="M18 15l-6-6-6 6" size={16} /></button>
              : <button className="cp-bot__btn" onClick={() => setView('min')} aria-label="Minimise chat" title="Minimise" data-testid="chat-minimise"><Ic d="M5 12h14" size={16} /></button>}
            {view === 'max'
              ? <button className="cp-bot__btn" onClick={() => setView('open')} aria-label="Restore chat size" title="Restore size" data-testid="chat-unmaximise"><Ic d="M9 4v5H4|M15 4v5h5|M9 20v-5H4|M15 20v-5h5" size={15} /></button>
              : <button className="cp-bot__btn" onClick={() => setView('max')} aria-label="Maximise chat" title="Maximise" data-testid="chat-maximise"><Ic d="M4 9V4h5|M20 9V4h-5|M4 15v5h5|M20 15v5h-5" size={15} /></button>}
          </div>
        </header>
        {!minimised && (
          <div className="cp-bot__body">
            <div className="cp-bot__progress" aria-label={`${state.progress}% complete`}><span style={{ width: `${state.progress}%` }} /></div>
            <div className="cp-chat__list" ref={listRef} aria-live="polite">
              {state.messages.map((m, i) => (
                <div key={i} className={`cp-msg cp-msg--${m.role}`} data-testid={`chat-${m.role}`}>{m.text}</div>
              ))}
              {busy && (
                <div className="cp-msg cp-msg--assistant cp-msg--typing" aria-label="Writing">
                  <span /><span /><span />{slow && <em>Polishing your CV, this can take up to a minute…</em>}
                </div>
              )}
            </div>
            {err && <p className="aa-msg cp-chat__err" role="alert">{err} <button className="aa-btn aa-btn--sm" onClick={() => void send(input)}>Retry</button></p>}
            {!busy && state.suggestions.length > 0 && (
              <div className="cp-chat__chips">{state.suggestions.map((s) => <button key={s} className="cp-chip" onClick={() => void send(s)}>{s}</button>)}</div>
            )}
            <form className="cp-chat__input" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
              <textarea
                value={input} rows={2} maxLength={2000} disabled={busy} data-testid="chat-input" aria-label="Your answer"
                placeholder="Type your answer… (Enter to send, Shift+Enter for a new line)"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              />
              <button className="aa-btn aa-btn--primary" type="submit" disabled={busy || !input.trim()} data-testid="chat-send" aria-label="Send"><Ic d={ICON.next} size={15} /></button>
            </form>
            <p className="cp-chat__fine">AI suggestions: check every detail before you use your CV. It won’t invent jobs, dates or numbers.</p>
          </div>
        )}
      </section>
    </div>
  );
}
/* ================= EXPERT CV REVIEW ================= */
type ExpertSessionMode = 'generate' | 'review';
interface CvExpert {
  id: string; name: string; role: string; specialty: string; industry: string;
  rating: string; reviews: number; price: number; initials: string; color: string;
}
interface BookingDate { id: string; label: string; date: string; }
interface ExpertBooking {
  id: string; expertId: string; expertName: string; expertRole: string;
  modeTitle: string; dateId: string; date: string; slot: string; time: string; targetRole: string; cvIncluded: boolean;
}
interface ExpertBookingDraft {
  expertId: string; dateId: string; date: string; slot: string; time: string; targetRole: string; cvIncluded: boolean;
}

const CV_EXPERTS: CvExpert[] = [
  { id: 'rohan', name: 'Rohan Kulkarni', role: 'Staff Frontend Architect', specialty: 'Frontend & platform CVs', industry: 'Engineering & Tech', rating: '4.98', reviews: 184, price: 799, initials: 'RK', color: 'indigo' },
  { id: 'meera', name: 'Dr. Meera Nair', role: 'Senior Dietitian Physician', specialty: 'Clinical & healthcare careers', industry: 'Doctor & Healthcare', rating: '4.99', reviews: 142, price: 899, initials: 'MN', color: 'emerald' },
  { id: 'ananya', name: 'Ananya Sharma', role: 'Director of Talent Acquisition', specialty: 'Leadership & hiring strategy', industry: 'HR & Talent Acquisition', rating: '4.97', reviews: 226, price: 599, initials: 'AS', color: 'amber' },
  { id: 'vikram', name: 'Vikramaditya Rao', role: 'Principal Architect & Hiring Lead', specialty: 'System design & senior roles', industry: 'Engineering & Tech', rating: '4.95', reviews: 98, price: 799, initials: 'VR', color: 'indigo' },
  { id: 'priya', name: 'Priya Menon', role: 'Engineering Manager', specialty: 'Product engineering & leadership', industry: 'Engineering & Tech', rating: '4.96', reviews: 117, price: 699, initials: 'PM', color: 'emerald' },
  { id: 'arjun', name: 'Dr. Arjun Rao', role: 'Consultant Cardiologist', specialty: 'Clinical CVs & fellowships', industry: 'Doctor & Healthcare', rating: '4.93', reviews: 86, price: 999, initials: 'AR', color: 'amber' },
  { id: 'asha', name: 'Dr. Asha Iyer', role: 'Senior Medical Researcher', specialty: 'Research & academic CVs', industry: 'Doctor & Healthcare', rating: '4.97', reviews: 103, price: 899, initials: 'AI', color: 'indigo' },
  { id: 'kavita', name: 'Kavita Desai', role: 'People & Culture Director', specialty: 'HR, people ops & leadership', industry: 'HR & Talent Acquisition', rating: '4.94', reviews: 91, price: 649, initials: 'KD', color: 'emerald' },
  { id: 'rahul', name: 'Rahul Khanna', role: 'Executive Recruiter', specialty: 'Executive search & interviews', industry: 'HR & Talent Acquisition', rating: '4.96', reviews: 135, price: 699, initials: 'RK', color: 'amber' },
  { id: 'nikhil', name: 'Chef Nikhil Batra', role: 'Executive Chef & Restaurateur', specialty: 'Culinary leadership & hospitality', industry: 'Culinary & Hospitality', rating: '4.92', reviews: 74, price: 599, initials: 'NB', color: 'indigo' },
  { id: 'tara', name: 'Chef Tara Joseph', role: 'Hospitality Operations Lead', specialty: 'Hotels, service & culinary roles', industry: 'Culinary & Hospitality', rating: '4.95', reviews: 82, price: 549, initials: 'TJ', color: 'emerald' },
  { id: 'neha', name: 'Neha Kapoor', role: 'Investment Banking Vice President', specialty: 'Finance & business CVs', industry: 'Finance & Business', rating: '4.97', reviews: 122, price: 899, initials: 'NK', color: 'amber' },
  { id: 'suresh', name: 'Suresh Menon', role: 'Strategy & Operations Partner', specialty: 'Consulting & business leadership', industry: 'Finance & Business', rating: '4.94', reviews: 96, price: 799, initials: 'SM', color: 'indigo' },
];
const EXPERT_INDUSTRIES = ['All specialties', ...new Set(CV_EXPERTS.map((expert) => expert.industry))];
const BOOKING_DATES: BookingDate[] = Array.from({ length: 5 }, (_, i) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + i);
  const id = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  return {
    id,
    label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : date.toLocaleDateString('en', { weekday: 'short' }),
    date: date.toLocaleDateString('en', { day: '2-digit', month: 'short' }),
  };
});
const BOOKING_SLOTS = [
  { time: '10:00 AM', available: true },
  { time: '10:30 AM', available: true },
  { time: '11:30 AM', available: false },
  { time: '02:00 PM', available: true },
  { time: '04:30 PM', available: true },
  { time: '07:00 PM', available: true },
  { time: '08:30 PM', available: true },
];
const SESSION_AGENDA: Record<ExpertSessionMode, { time: string; title: string; description: string }[]> = {
  generate: [
    { time: '00–05 min', title: 'Role alignment & experience discovery', description: 'Map your career story, key projects, and target roles.' },
    { time: '05–20 min', title: 'Live CV building & bullet crafting', description: 'Turn your experience into clear, measurable achievements.' },
    { time: '20–27 min', title: 'ATS keywords & structure polish', description: 'Improve skill coverage and make the layout easy to scan.' },
    { time: '27–30 min', title: 'Export & application plan', description: 'Review the draft and agree on practical next steps.' },
  ],
  review: [
    { time: '00–05 min', title: 'Target role & first impression', description: 'Review the CV layout and positioning for your target role.' },
    { time: '05–20 min', title: 'Line-by-line feedback', description: 'Strengthen bullets with clearer outcomes and impact.' },
    { time: '20–27 min', title: 'ATS and content improvements', description: 'Identify formatting issues, skill gaps, and weak sections.' },
    { time: '27–30 min', title: 'Feedback summary & action plan', description: 'Leave with a focused checklist for your next CV revision.' },
  ],
};

function getSessionEndTime(start: string): string {
  const [clock, period] = start.split(' ');
  const [rawHour, rawMinute] = clock.split(':').map(Number);
  const totalMinutes = (rawHour % 12) * 60 + rawMinute + (period === 'PM' ? 720 : 0) + 30;
  const clockMinutes = totalMinutes % 1440;
  const hour = Math.floor(clockMinutes / 60) % 12 || 12;
  const minute = clockMinutes % 60;
  const nextPeriod = clockMinutes >= 720 ? 'PM' : 'AM';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${nextPeriod}`;
}

interface ExpertReviewPageProps {
  mode: ExpertSessionMode; setMode: (mode: ExpertSessionMode) => void;
  expertId: string; setExpertId: (id: string) => void;
  bookings: ExpertBooking[]; notice: string;
  onOpenBooking: (expertId?: string) => void; onBrowseExperts: () => void; onCancelBooking: (id: string) => void;
}
function ExpertReviewPage({ mode, setMode, expertId, setExpertId, bookings, notice, onOpenBooking, onBrowseExperts, onCancelBooking }: ExpertReviewPageProps) {
  const agenda = SESSION_AGENDA[mode];
  const topExperts = CV_EXPERTS.slice(0, 3);
  const { money } = useMoney();

  return (
    <div className="cp-expert-page cp-expert-page--full">
      <header className="cp-expert-page-toolbar">
        <div className="cp-mode-tabs" role="group" aria-label="Expert session type">
          <button type="button" className={mode === 'generate' ? 'is-selected' : ''} onClick={() => setMode('generate')}>Generate CV with Expert</button>
          <button type="button" className={mode === 'review' ? 'is-selected' : ''} onClick={() => setMode('review')}>1:1 Expert CV Review</button>
        </div>
        <button className="aa-btn aa-btn--primary" onClick={() => onOpenBooking(expertId)}><Ic d={ICON.calendar} size={14} /> Book 30-Min Session</button>
      </header>

      {notice && <div className="cp-booking-notice" role="status">{notice}</div>}

      <section className="aa-card cp-flow-card">
        <div className="cp-flow-card__heading">
          <div><span>30-minute session flow</span><strong>{mode === 'generate' ? 'Generate CV with Expert' : '1:1 Expert CV Review'}</strong></div>
          <small><Ic d={ICON.clock} size={13} /> Structured 4-stage agenda</small>
        </div>
        <div className="cp-flow-grid">
          {agenda.map((step, index) => (
            <article className="cp-flow-step" key={step.time}>
              <div className="cp-flow-step__top"><span className="cp-flow-step__number">0{index + 1}</span><span className="cp-flow-step__time">{step.time}</span></div>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="cp-available-experts">
        <div className="cp-available-experts__heading">
          <div><h2>Available experts <span>13 specialists</span></h2><p>Engineering, healthcare, HR, culinary &amp; more</p></div>
          <button className="aa-btn cp-browse-button" onClick={onBrowseExperts}>Browse all experts <Ic d={ICON.next} size={14} /></button>
        </div>
        <div className="cp-featured-experts">
          {topExperts.map((expert) => (
            <article className={`cp-featured-expert${expert.id === expertId ? ' is-selected' : ''}`} key={expert.id}>
              <span className={`cp-expert-avatar cp-expert-avatar--${expert.color}`}>{expert.initials}</span>
              <div className="cp-featured-expert__main">
                <div className="cp-featured-expert__name"><strong>{expert.name}</strong><span>★ {expert.rating} <small>({expert.reviews})</small></span></div>
                <p>{expert.role}</p>
                <div className="cp-featured-expert__meta"><strong>{money(expert.price, 'INR', false)} <small>/ 30m</small></strong><span>{expert.industry}</span></div>
              </div>
              <button type="button" className="aa-btn aa-btn--sm" onClick={() => { setExpertId(expert.id); onOpenBooking(expert.id); }}>Book slot</button>
            </article>
          ))}
        </div>
      </section>

      <div className="cp-session-columns">
        <section className="aa-card cp-sessions-card">
          <div className="cp-section-heading">
            <div><h3>Upcoming 30-Min Sessions <span className="cp-session-count">{bookings.length}</span></h3><p>Demo requests are stored only for this page session.</p></div>
            <button className="cp-add-slot" onClick={() => onOpenBooking(expertId)}>+ Add slot</button>
          </div>
          {bookings.length === 0 ? (
            <div className="cp-sessions-empty"><Ic d={ICON.calendar} size={22} /><strong>No session requests yet</strong><span>Choose an expert and time to add a demo request here.</span></div>
          ) : (
            <div className="cp-session-list">
              {bookings.map((booking) => (
                <article className="cp-session-item" key={booking.id}>
                  <span className="cp-session-calendar"><Ic d={ICON.calendar} size={16} /><small>30m</small></span>
                  <div className="cp-session-info">
                    <strong>{booking.modeTitle} <small>Demo request</small></strong>
                    <span>with {booking.expertName} · {booking.expertRole}</span>
                    <span>{booking.date} · {booking.time} · Focus: {booking.targetRole}{booking.cvIncluded ? ' · CV attached' : ''}</span>
                  </div>
                  <button className="aa-btn aa-btn--sm" type="button" onClick={() => onCancelBooking(booking.id)}>Remove</button>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="aa-card cp-sessions-card">
          <div className="cp-section-heading">
            <div><h3>Completed expert sessions &amp; feedback <span className="cp-session-count">0</span></h3></div>
          </div>
          <div className="cp-sessions-empty cp-completed-empty"><Ic d={ICON.check} size={22} /><strong>No completed sessions yet</strong><span>Expert feedback and updated CVs will appear here after a session.</span></div>
        </section>
      </div>
    </div>
  );
}

interface ExpertsDirectoryPageProps { onBook: (expertId: string) => void; }
function ExpertsDirectoryPage({ onBook }: ExpertsDirectoryPageProps) {
  const { money } = useMoney();
  const [search, setSearch] = useState('');
  const [cats, setCats] = useState<string[]>([]); // empty = all specialties
  const toggleCat = (c: string) => setCats((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));
  const filteredExperts = CV_EXPERTS.filter((expert) => {
    const matchesIndustry = !cats.length || cats.includes(expert.industry);
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || [expert.name, expert.role, expert.specialty, expert.industry].some((value) => value.toLowerCase().includes(query));
    return matchesIndustry && matchesSearch;
  });

  return (
    <div className="cp-directory-page">
      <div className="cp-directory-intro"><div><h2>Find the right expert for your next move</h2><p>Browse specialists by industry, experience, and career focus.</p></div><span>{CV_EXPERTS.length} specialists</span></div>
      <div className="cp-directory-filters">
        <label className="cp-directory-search"><Ic d={ICON.search} size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search experts, roles, or skills" aria-label="Search experts" /></label>
      </div>
      <div className="cp-cat-chips" role="group" aria-label="Filter by category" data-testid="expert-cats">
        <button className={`cp-cat-chip${cats.length === 0 ? ' is-on' : ''}`} onClick={() => setCats([])} aria-pressed={cats.length === 0}>All specialties</button>
        {EXPERT_INDUSTRIES.slice(1).map((c) => (
          <button key={c} className={`cp-cat-chip${cats.includes(c) ? ' is-on' : ''}`} onClick={() => toggleCat(c)} aria-pressed={cats.includes(c)}>
            {c} <small>{CV_EXPERTS.filter((e) => e.industry === c).length}</small>
          </button>
        ))}
      </div>
      <div className="cp-directory-results"><strong>{filteredExperts.length} experts</strong><span>Each session is 30 minutes · Prices are shown in INR</span></div>
      {filteredExperts.length ? (
        <div className="cp-directory-grid">
          {filteredExperts.map((expert) => (
            <article className="aa-card cp-directory-expert" key={expert.id}>
              <div className="cp-directory-expert__header">
                <span className={`cp-expert-avatar cp-expert-avatar--${expert.color}`}>{expert.initials}</span>
                <div><strong>{expert.name}</strong><span>★ {expert.rating} · {expert.reviews} reviews</span></div>
              </div>
              <span className="cp-directory-industry">{expert.industry}</span>
              <h3>{expert.role}</h3>
              <p>{expert.specialty}</p>
              <div className="cp-directory-expert__footer"><strong>{money(expert.price, 'INR', false)} <small>/ 30 min</small></strong><button className="aa-btn aa-btn--sm aa-btn--primary" onClick={() => onBook(expert.id)}>Book slot</button></div>
            </article>
          ))}
        </div>
      ) : <div className="aa-card cp-directory-empty">No experts match those filters. Try another search or category.</div>}
    </div>
  );
}

interface ExpertBookingModalProps {
  expertId: string; setExpertId: (id: string) => void; mode: ExpertSessionMode;
  bookings: ExpertBooking[]; onClose: () => void; onSubmit: (draft: ExpertBookingDraft) => void;
}
function ExpertBookingModal({ expertId, setExpertId, mode, bookings, onClose, onSubmit }: ExpertBookingModalProps) {
  const { cv, meta, ats, readiness } = useMasterCv();
  const { money } = useMoney();
  const [dateId, setDateId] = useState(BOOKING_DATES[0].id);
  const [slot, setSlot] = useState('04:30 PM');
  const [targetRole, setTargetRole] = useState('');
  const [attachCv, setAttachCv] = useState(true);
  const expert = CV_EXPERTS.find((item) => item.id === expertId) ?? CV_EXPERTS[0];
  const date = BOOKING_DATES.find((item) => item.id === dateId) ?? BOOKING_DATES[0];
  const slotIsBooked = (time: string) => bookings.some((booking) => booking.expertId === expert.id && booking.dateId === date.id && booking.slot === time);
  const submitBooking = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slot || slotIsBooked(slot)) return;
    onSubmit({
      expertId: expert.id,
      dateId: date.id,
      date: `${date.label}, ${date.date}`,
      slot,
      time: `${slot} – ${getSessionEndTime(slot)}`,
      targetRole: targetRole.trim() || cv.title || 'General CV guidance',
      cvIncluded: attachCv,
    });
  };

  return (
    <div className="cp-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="cp-booking-modal" role="dialog" aria-modal="true" aria-labelledby="expert-booking-title">
        <header><div><h2 id="expert-booking-title">Book a 30-minute session</h2><p>{mode === 'generate' ? 'Generate CV with Expert' : '1:1 Expert CV Review'}</p></div><button type="button" className="cp-modal-close" onClick={onClose} aria-label="Close booking dialog">×</button></header>
        <form className="cp-modal-form" onSubmit={submitBooking}>
          <Field label="Choose an expert">
            <select value={expertId} onChange={(event) => setExpertId(event.target.value)} aria-label="Choose an expert">
              {CV_EXPERTS.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.industry} · {money(item.price, 'INR', false)}</option>)}
            </select>
          </Field>
          <div className="cp-modal-expert"><span className={`cp-expert-avatar cp-expert-avatar--${expert.color}`}>{expert.initials}</span><div><strong>{expert.name}</strong><span>{expert.role} · ★ {expert.rating}</span></div><b>{money(expert.price, 'INR', false)}</b></div>
          <div className="cp-booking-field">
            <span className="cp-booking-label">Select date</span>
            <div className="cp-date-grid">{BOOKING_DATES.map((item) => <button type="button" key={item.id} className={`cp-date-option${dateId === item.id ? ' is-selected' : ''}`} onClick={() => setDateId(item.id)} aria-pressed={dateId === item.id}><small>{item.label}</small><strong>{item.date}</strong></button>)}</div>
          </div>
          <div className="cp-booking-field">
            <div className="cp-booking-slots__heading"><span className="cp-booking-label">Available 30-minute slots</span><span>{slot ? `${slot} – ${getSessionEndTime(slot)}` : 'Choose a time'}</span></div>
            <div className="cp-slot-grid">{BOOKING_SLOTS.map((item) => {
              const unavailable = !item.available || slotIsBooked(item.time);
              return <button type="button" key={item.time} disabled={unavailable} className={`cp-slot-option${slot === item.time ? ' is-selected' : ''}`} onClick={() => setSlot(item.time)}>{item.time}</button>;
            })}</div>
          </div>
          <Field label="Target role & session goals" wide><textarea rows={3} value={targetRole} onChange={(event) => setTargetRole(event.target.value)} placeholder="What would you like to work on with this expert?" /></Field>
          <label className="cp-attach-cv" data-testid="booking-cv"><span className="cp-attach-cv__copy"><Ic d={ICON.cv} size={15} /><span>Attach my synced CV<small>{meta.fileName || cv.title || cv.name || 'No CV details yet'}{meta.dirty ? ' (latest unsaved edits)' : ''} · ATS {ats.score} · Readiness {readiness}%</small></span></span><input type="checkbox" checked={attachCv} onChange={(event) => setAttachCv(event.target.checked)} /></label>
          <button className="aa-btn aa-btn--primary cp-book-button" type="submit" disabled={!slot || slotIsBooked(slot)}><Ic d={ICON.calendar} size={15} /> Request session · {money(expert.price, 'INR', false)}</button>
          <p className="cp-demo-note">Demo only: booking and payment are not connected.</p>
        </form>
      </section>
    </div>
  );
}

/* ================= MOCK INTERVIEW (1:1 practice, demo booking) ================= */
interface MockInterviewer { id: string; name: string; role: string; initials: string; color: 'indigo' | 'emerald' | 'amber'; focus: string; rating: number; }
const MOCK_PANEL: MockInterviewer[] = [
  { id: 'nisha', name: 'Nisha Rao', role: 'Engineering Manager · Front-end', initials: 'NR', color: 'indigo', focus: 'Behavioral & leadership', rating: 4.9 },
  { id: 'arjun', name: 'Arjun Mehta', role: 'Staff Engineer · Angular/React', initials: 'AM', color: 'emerald', focus: 'Technical & coding', rating: 4.8 },
  { id: 'priya', name: 'Priya Nair', role: 'Principal · System Design', initials: 'PN', color: 'amber', focus: 'System design & architecture', rating: 4.9 },
];
const INTERVIEW_TYPES: { id: string; label: string; blurb: string }[] = [
  { id: 'behavioral', label: 'Behavioral (STAR)', blurb: 'Competency & leadership stories' },
  { id: 'technical', label: 'Technical / Coding', blurb: 'Live coding & fundamentals' },
  { id: 'system', label: 'System Design', blurb: 'Architecture & trade-offs' },
  { id: 'hr', label: 'HR / Screening', blurb: 'Role fit & expectations' },
];
interface MockSession {
  id: string; panelId: string; dateId: string; panelName: string; panelRole: string;
  typeLabel: string; date: string; slot: string; time: string; focus: string; cvIncluded: boolean;
}

function MockInterviewPage() {
  const { cv, meta, readiness } = useMasterCv();
  const [panelId, setPanelId] = useState(MOCK_PANEL[0].id);
  const [typeId, setTypeId] = useState(INTERVIEW_TYPES[0].id);
  const [dateId, setDateId] = useState(BOOKING_DATES[0].id);
  const [slot, setSlot] = useState('04:30 PM');
  const [focus, setFocus] = useState('');
  const [attachCv, setAttachCv] = useState(true);
  const [sessions, setSessions] = useState<MockSession[]>([]);
  const [notice, setNotice] = useState('');

  const panel = MOCK_PANEL.find((p) => p.id === panelId) ?? MOCK_PANEL[0];
  const type = INTERVIEW_TYPES.find((x) => x.id === typeId) ?? INTERVIEW_TYPES[0];
  const date = BOOKING_DATES.find((d) => d.id === dateId) ?? BOOKING_DATES[0];
  const slotIsBooked = (time: string) => sessions.some((s) => s.panelId === panel.id && s.dateId === date.id && s.slot === time);

  const book = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slot || slotIsBooked(slot)) return;
    setSessions((cur) => [{
      id: String(Date.now()), panelId: panel.id, dateId: date.id,
      panelName: panel.name, panelRole: panel.role, typeLabel: type.label,
      date: `${date.label}, ${date.date}`, slot, time: `${slot} – ${getSessionEndTime(slot)}`,
      focus: focus.trim() || cv.title || 'General interview practice', cvIncluded: attachCv,
    }, ...cur]);
    setNotice('Demo only: this mock interview is saved on this page; no interviewer has been contacted and no payment was taken.');
  };
  const cancel = (id: string) => { setSessions((cur) => cur.filter((s) => s.id !== id)); setNotice('Mock interview removed.'); };

  return (
    <div className="cp-expert-page">
      <div className="aa-card cp-card">
        <div className="cp-section-heading">
          <div><h3>Practise a real interview, 1:1</h3><p>Book a focused 30-minute mock interview with a specialist, pick the format, and bring your synced CV so the session is tailored to you.</p></div>
          <small>30 minutes</small>
        </div>
        <form className="cp-modal-form" onSubmit={book}>
          <Field label="Choose an interviewer">
            <select value={panelId} onChange={(e) => setPanelId(e.target.value)} aria-label="Choose an interviewer">
              {MOCK_PANEL.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.focus}</option>)}
            </select>
          </Field>
          <div className="cp-modal-expert">
            <span className={`cp-expert-avatar cp-expert-avatar--${panel.color}`}>{panel.initials}</span>
            <div><strong>{panel.name}</strong><span>{panel.role} · ★ {panel.rating}</span></div>
          </div>

          <div className="cp-booking-field">
            <span className="cp-booking-label">Interview format</span>
            <div className="cp-type-grid">
              {INTERVIEW_TYPES.map((x) => (
                <button type="button" key={x.id} className={`cp-type-option${typeId === x.id ? ' is-selected' : ''}`} onClick={() => setTypeId(x.id)} aria-pressed={typeId === x.id}>
                  <strong>{x.label}</strong><small>{x.blurb}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="cp-booking-field">
            <span className="cp-booking-label">Select date</span>
            <div className="cp-date-grid">{BOOKING_DATES.map((item) => <button type="button" key={item.id} className={`cp-date-option${dateId === item.id ? ' is-selected' : ''}`} onClick={() => setDateId(item.id)} aria-pressed={dateId === item.id}><small>{item.label}</small><strong>{item.date}</strong></button>)}</div>
          </div>
          <div className="cp-booking-field">
            <div className="cp-booking-slots__heading"><span className="cp-booking-label">Available 30-minute slots</span><span>{slot ? `${slot} – ${getSessionEndTime(slot)}` : 'Choose a time'}</span></div>
            <div className="cp-slot-grid">{BOOKING_SLOTS.map((item) => {
              const unavailable = !item.available || slotIsBooked(item.time);
              return <button type="button" key={item.time} disabled={unavailable} className={`cp-slot-option${slot === item.time ? ' is-selected' : ''}`} onClick={() => setSlot(item.time)}>{item.time}</button>;
            })}</div>
          </div>
          <Field label="What do you want to focus on?" wide><textarea rows={3} value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Angular performance questions, leadership stories, a specific company's loop" /></Field>
          <label className="cp-attach-cv" data-testid="mock-cv"><span className="cp-attach-cv__copy"><Ic d={ICON.cv} size={15} /><span>Attach my synced CV<small>{meta.fileName || cv.title || cv.name || 'No CV details yet'}{meta.dirty ? ' (latest unsaved edits)' : ''} · Readiness {readiness}%</small></span></span><input type="checkbox" checked={attachCv} onChange={(e) => setAttachCv(e.target.checked)} /></label>
          <button className="aa-btn aa-btn--primary cp-book-button" type="submit" disabled={!slot || slotIsBooked(slot)}><Ic d={ICON.mic} size={15} /> Book mock interview</button>
          <p className="cp-demo-note">Demo only: booking and payment are not connected.</p>
        </form>
      </div>

      {notice && <p className="aa-msg aa-msg--ok" role="status">{notice}</p>}

      <div className="aa-card cp-sessions-card">
        <div className="cp-section-heading">
          <div><h3>Upcoming mock interviews <span className="cp-session-count">{sessions.length}</span></h3><p>Demo requests are stored only for this page session.</p></div>
        </div>
        {sessions.length === 0 ? (
          <div className="cp-sessions-empty"><Ic d={ICON.mic} size={22} /><strong>No mock interviews booked yet</strong><span>Pick an interviewer, format and slot above.</span></div>
        ) : (
          <div className="cp-sessions-list">
            {sessions.map((s) => (
              <div className="cp-session-row" key={s.id}>
                <div className="cp-session-main">
                  <strong>{s.typeLabel} · {s.panelName}</strong>
                  <span>{s.date} · {s.time}</span>
                  <small>{s.panelRole} · Focus: {s.focus}{s.cvIncluded ? ' · CV attached' : ''}</small>
                </div>
                <button type="button" className="aa-btn aa-btn--sm aa-btn--danger" onClick={() => cancel(s.id)}><Ic d={ICON.trash} size={13} /> Cancel</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ================= SHELL ================= */
// 'editor' (the old Live CV Editor) is now an alias: it opens the master CV in New CV.
type Section = Exclude<StudioSection, 'editor'>;
const SECTIONS: { id: Section; label: string; icon: string; group: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: ICON.dash, group: 'Overview' },
  { id: 'builder', label: 'New CV', icon: ICON.plus, group: 'Build' },
  { id: 'cv', label: '3D Template Stage', icon: ICON.layers, group: 'Build' },
  { id: 'role', label: 'AI CV Builder', icon: ICON.wand, group: 'Build' },
  { id: 'expert', label: 'Expert CV Review', icon: ICON.expert, group: 'Prepare' },
  { id: 'mock', label: 'Mock Interview', icon: ICON.mic, group: 'Prepare' },
  { id: 'experts', label: 'Experts Directory', icon: ICON.target, group: 'Prepare' },
  { id: 'sync', label: 'My Profile & Sync', icon: ICON.sync, group: 'Settings' },
];
const TITLES: Record<Section, [string, string]> = {
  dashboard: ['Career Dashboard', 'Upload, score and sync your CV, every tool uses the same copy'],
  builder: ['New CV', 'Resume builder: sections, designs, checks, versions, cover letters and an applications tracker'],
  cv: ['3D Template Stage', 'Glide through every template pre-filled with your real CV'],
  role: ['AI CV Builder', 'Chat with AI, your CV builds itself as you answer'],
  expert: ['Expert CV Review', 'Co-build or refine your CV in a focused 30-minute session'],
  mock: ['Mock Interview', 'Practise a 1:1 mock interview with a specialist and get feedback'],
  experts: ['Experts Directory', 'Explore career specialists across industries'],
  sync: ['My Profile & Sync', 'Edit your details once, save to sync everywhere'],
};
function sectionFromPath(): Section {
  const seg = location.pathname.split('/').filter(Boolean);
  const s = seg[1] as Section;
  if (SECTIONS.some((x) => x.id === s)) return s;
  if ((s as string) === 'editor') { history.replaceState(null, '', '/career/builder?from=master'); return 'builder'; } // old Live CV Editor links
  if (seg.length > 1) history.replaceState(null, '', '/career'); // unknown or removed page (e.g. /career/jd)
  return 'dashboard';
}

export function CareerApp({ exit }: { exit: () => void }) {
  // masterCV wraps the whole studio: one CV for every tab and modal.
  return <MasterCvProvider><CareerStudio exit={exit} /></MasterCvProvider>;
}

function CareerStudio({ exit }: { exit: () => void }) {
  const { user } = useAuth();
  const { loading } = useMasterCv();
  const [bookings, setBookings] = useState<ExpertBooking[]>([]);
  const [expertId, setExpertId] = useState(CV_EXPERTS[0].id);
  const [expertMode, setExpertMode] = useState<ExpertSessionMode>('generate');
  const [bookingOpen, setBookingOpen] = useState(false);
  const [expertNotice, setExpertNotice] = useState('');
  const [section, setSection] = useState<Section>(() => sectionFromPath());
  const [menuOpen, setMenuOpen] = useState(false);
  // Desktop: the menu auto-hides to an icon rail (expands on hover) unless pinned.
  const [pinned, setPinned] = useState(() => { try { return localStorage.getItem('huddle.resumeMenuPinned') === '1'; } catch { return false; } });
  const togglePin = () => setPinned((p) => { try { localStorage.setItem('huddle.resumeMenuPinned', p ? '0' : '1'); } catch { /* ignore */ } return !p; });
  // The selected template is shared between the Template Stage and the Editor.
  const [tpl, setTpl] = useState<TemplateId>('modern-tech');

  useEffect(() => {
    const onPop = () => setSection(sectionFromPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const tplRef = useRef(tpl);
  tplRef.current = tpl;
  const go = useCallback((s: StudioSection) => {
    // The master CV is edited in New CV: open (or refresh) its "Master CV" document there.
    if (s === 'editor') {
      history.pushState(null, '', `/career/builder?from=master&tpl=${tplRef.current}`);
      setSection('builder'); setMenuOpen(false); window.scrollTo(0, 0);
      return;
    }
    const path = s === 'dashboard' ? '/career' : `/career/${s}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    setSection(s); setMenuOpen(false); window.scrollTo(0, 0);
  }, []);
  const openExpertBooking = (id?: string) => {
    if (id) setExpertId(id);
    setBookingOpen(true);
  };
  const submitExpertBooking = (draft: ExpertBookingDraft) => {
    const expert = CV_EXPERTS.find((item) => item.id === draft.expertId) ?? CV_EXPERTS[0];
    setBookings((current) => [{
      ...draft,
      id: String(Date.now()),
      expertName: expert.name,
      expertRole: expert.role,
      modeTitle: expertMode === 'generate' ? 'Generate CV with Expert' : '1:1 Expert CV Review',
    }, ...current]);
    setExpertNotice('Demo only: this request is saved on this page; no expert has been contacted and no payment was taken.');
    setBookingOpen(false);
  };
  const cancelExpertBooking = (id: string) => {
    setBookings((current) => current.filter((booking) => booking.id !== id));
    setExpertNotice('Demo request removed.');
  };

  const body = (() => {
    switch (section) {
      case 'builder': return <ResumeBuilder goStudio={go} />;
      case 'cv': return <TemplateStagePage tpl={tpl} setTpl={setTpl} go={go} />;
      case 'role': return <AiCvChatPage go={go} />;
      case 'expert': return <ExpertReviewPage
        mode={expertMode}
        setMode={setExpertMode}
        expertId={expertId}
        setExpertId={setExpertId}
        bookings={bookings}
        notice={expertNotice}
        onOpenBooking={openExpertBooking}
        onBrowseExperts={() => go('experts')}
        onCancelBooking={cancelExpertBooking}
      />;
      case 'experts': return <ExpertsDirectoryPage onBook={openExpertBooking} />;
      case 'mock': return <MockInterviewPage />;
      case 'sync': return <ProfileSyncPage go={go} />;
      default: return <StudioDashboard go={go} />;
    }
  })();

  const grouped = useMemo(() => {
    const out: { group: string; items: typeof SECTIONS }[] = [];
    for (const s of SECTIONS) {
      let g = out.find((x) => x.group === s.group);
      if (!g) { g = { group: s.group, items: [] }; out.push(g); }
      g.items.push(s);
    }
    return out;
  }, []);

  return (
    <>
      <div className={`admin-app cp-app${pinned ? '' : ' cp-rail'}`} data-testid="resume-shell">
        <div className="aa-shell">
          <aside className={`aa-side${menuOpen ? ' is-open' : ''}`} aria-label="Career sections">
            <div className="aa-brand">
              <span className="aa-brand__mark"><Ic d={ICON.cv} size={20} /></span>
              <div className="cp-brand__text"><div className="aa-brand__name">Resume</div><div className="aa-brand__sub">Huddle</div></div>
              <button className={`cp-pin${pinned ? ' is-on' : ''}`} onClick={togglePin} aria-pressed={pinned} aria-label={pinned ? 'Unpin menu (auto-hide)' : 'Pin menu open'} title={pinned ? 'Unpin: auto-hide the menu' : 'Pin the menu open'} data-testid="menu-pin">
                <Ic d={pinned ? 'M12 17v5|M9 3h6l-1 7 4 4H6l4-4z' : 'M3 3l18 18|M12 17v5|M9 3h6l-1 7 4 4H6l4-4z'} size={16} />
              </button>
            </div>
            <nav className="aa-nav">
              {grouped.map((g) => (
                <div key={g.group}>
                  <div className="aa-nav__label">{g.group}</div>
                  {g.items.map((s) => (
                    <button key={s.id} title={s.label} className={`aa-nav__item${section === s.id ? ' is-on' : ''}`} onClick={() => go(s.id)} aria-current={section === s.id ? 'true' : undefined}>
                      <Ic d={s.icon} size={18} /><span>{s.label}</span>
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <button className="aa-exit" onClick={exit} title="Back to Huddle"><Ic d={ICON.back} size={16} /><span>Back to Huddle</span></button>
            <div className="aa-side__foot">
              <span className="aa-avatar">{initials(user?.name || 'U')}</span>
              <div className="aa-side__who"><strong>{user?.name}</strong><span>Member</span></div>
            </div>
          </aside>
          <div className={`aa-scrim${menuOpen ? ' is-show' : ''}`} onClick={() => setMenuOpen(false)} />
          <div className="aa-main">
            <header className="aa-topbar">
              <button className="aa-hamburger" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Ic d={ICON.menu} size={20} /></button>
              <div className="cp-topbar__titles"><div className="aa-topbar__title">{TITLES[section][0]}</div><div className="aa-topbar__sub">{TITLES[section][1]}</div></div>
              <StudioStatus go={go} />
            </header>
            <div className="aa-content">{loading ? <div className="aa-skeleton" /> : body}</div>
          </div>
        </div>
        {bookingOpen && <ExpertBookingModal expertId={expertId} setExpertId={setExpertId} mode={expertMode} bookings={bookings} onClose={() => setBookingOpen(false)} onSubmit={submitExpertBooking} />}
      </div>
    </>
  );
}
