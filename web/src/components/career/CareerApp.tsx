// Resume (route /career): a full-screen member app built the same way as the admin and
// recruiter consoles (the isolated .admin-app / aa- shell): Job match, My CVs, Templates,
// the AI CV Builder chat, and Expert help (coming soon, with a waitlist).
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import type { CvChatMessage, WaitlistFeature } from '@vca/shared';
import { useAuth } from '../../auth/AuthContext';
import { BrandMark } from '../Brand';
import { cvErrorText } from '../../profile/ProfileContext';
import { CvExportBar } from './CvExport';
import { StudioDashboard, StudioStatus, type StudioSection } from './CareerDashboard';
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
          if (meta.dirty && !confirm('Replace your unsaved changes with this example CV?')) return;
          loadSample(p.id);
          setMsg(`Example loaded: ${p.label}. It's an editable copy; your profile isn't changed.`);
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

/** "Start from an example": recruiter-grade example CVs by industry in one compact dropdown. */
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
      <button className="aa-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" title="Start from a recruiter-grade example CV" data-testid="demo-menu">
        <Ic d={ICON.spark} size={15} /> Examples by industry <Ic d="M6 9l6 6 6-6" size={14} />
      </button>
      {open && (
        <div className="cp-demo__menu" role="menu">
          <p className="cp-demo__hint">Recruiter-grade example CVs. Loads an editable copy, your profile isn't changed.</p>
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
function TemplateStagePage({ tpl, setTpl, go, aiOn }: { tpl: TemplateId; setTpl: (id: TemplateId) => void; go: (s: StudioSection) => void; aiOn: boolean }) {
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
          cta={(
            <div className="cp-stage-ctas">
              {aiOn && <button className="aa-btn" onClick={() => go('role')} data-testid="stage-ai">
                <Ic d={ICON.wand} size={15} /> Write it with AI
              </button>}
              <button className="aa-btn aa-btn--primary" onClick={() => go('editor')} data-testid="stage-use">Use this template &amp; edit <Ic d={ICON.next} size={15} /></button>
            </div>
          )}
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
          <span className="cp-bot__avatar"><BrandMark /></span>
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
/* ================= EXPERT HELP (coming soon + waitlist) ================= */
// Expert CV reviews and mock interviews launch once real experts are on board.
// Until then this page says so plainly and lets members join a waitlist.
const HELP_FEATURES: { id: WaitlistFeature; title: string; what: string[]; icon: string }[] = [
  { id: 'expert-review', title: 'Expert CV review', icon: ICON.expert, what: ['30 minutes, 1:1 over Huddle video', 'An expert from your field reviews your CV with you, or writes it with you', 'You leave with a CV ready to send'] },
  { id: 'mock-interview', title: 'Mock interview', icon: ICON.mic, what: ['A practice interview with someone who hires for your role', 'Behavioural, technical or HR rounds', 'Written feedback on what to improve'] },
];
function ExpertHelpPage({ go, aiOn }: { go: (s: StudioSection) => void; aiOn: boolean }) {
  const { api } = useAuth();
  const [joined, setJoined] = useState<WaitlistFeature[] | null>(null);
  const [busy, setBusy] = useState<WaitlistFeature | ''>('');
  const [err, setErr] = useState('');
  useEffect(() => { api.myWaitlists().then((r) => setJoined(r.joined)).catch(() => setJoined([])); }, [api]);
  const join = async (f: WaitlistFeature) => {
    setBusy(f); setErr('');
    try { await api.joinWaitlist(f); setJoined((j) => [...new Set([...(j ?? []), f])]); }
    catch { setErr('Could not join the waitlist. Please try again.'); }
    finally { setBusy(''); }
  };
  return (
    <div className="cp-help-page" data-testid="expert-help">
      <div className="cp-help-grid">
        {HELP_FEATURES.map((f) => {
          const on = joined?.includes(f.id);
          return (
            <section key={f.id} className="aa-card cp-soon" data-testid={`soon-${f.id}`}>
              <div className="cp-soon__head"><span className="cp-soon__ic"><Ic d={f.icon} size={20} /></span><h3>{f.title}</h3><span className="cp-soon__badge">Coming soon</span></div>
              <ul>{f.what.map((w) => <li key={w}>{w}</li>)}</ul>
              {on
                ? <p className="cp-soon__done" role="status"><Ic d={ICON.check} size={15} /> You’re on the waitlist. We’ll email you when it opens.</p>
                : <button className="aa-btn aa-btn--primary" onClick={() => void join(f.id)} disabled={busy === f.id || joined === null} data-testid={`join-${f.id}`}>{busy === f.id ? 'Joining…' : 'Join the waitlist'}</button>}
            </section>
          );
        })}
      </div>
      {err && <p className="aa-msg" role="alert">{err}</p>}
      <section className="aa-card cp-soon cp-soon--now">
        <h3>What you can do today</h3>
        <div className="cp-soon__now">
          <button className="aa-btn" onClick={() => go('dashboard')}><Ic d={ICON.target} size={15} /> Match your CV to a job</button>
          <button className="aa-btn" onClick={() => go('builder')}><Ic d={ICON.cv} size={15} /> Improve a CV with checks</button>
          {aiOn && <button className="aa-btn" onClick={() => go('role')}><Ic d={ICON.wand} size={15} /> Write a CV with AI</button>}
        </div>
      </section>
    </div>
  );
}

/* ================= SHELL ================= */
// 'editor' (the old Live CV Editor) is now an alias: it opens the master CV in New CV.
// 'mock' / 'experts' now live on the Expert help page; 'sync' opens the Huddle profile.
type Section = 'dashboard' | 'builder' | 'cv' | 'role' | 'expert';
const SECTIONS: { id: Section; label: string; icon: string; group: string; soon?: boolean }[] = [
  { id: 'dashboard', label: 'Job match', icon: ICON.target, group: 'Your CV' },
  { id: 'builder', label: 'My CVs', icon: ICON.cv, group: 'Your CV' },
  { id: 'cv', label: 'Templates', icon: ICON.layers, group: 'Your CV' },
  { id: 'role', label: 'AI CV Builder', icon: ICON.wand, group: 'Your CV' },
  { id: 'expert', label: 'Expert help', icon: ICON.expert, group: 'Get help', soon: true },
];
const TITLES: Record<Section, [string, string]> = {
  dashboard: ['Job match', 'Your CV scored against a real job, see what to fix before you apply'],
  builder: ['My CVs', 'Build several CVs and cover letters, and track your job applications'],
  cv: ['Templates', 'See your CV in every template and pick one'],
  role: ['AI CV Builder', 'Chat with AI, your CV builds itself as you answer'],
  expert: ['Expert help', 'CV reviews and mock interviews with real experts are coming soon'],
};
function sectionFromPath(): Section {
  const seg = location.pathname.split('/').filter(Boolean);
  const s = seg[1] as string;
  if (SECTIONS.some((x) => x.id === s)) return s as Section;
  if (s === 'editor') { history.replaceState(null, '', '/career/builder?from=master'); return 'builder'; } // old Live CV Editor links
  if (s === 'mock' || s === 'experts') { history.replaceState(null, '', '/career/expert'); return 'expert'; }
  if (seg.length > 1) history.replaceState(null, '', '/career'); // unknown or removed page (e.g. /career/jd)
  return 'dashboard';
}

export function CareerApp({ exit, openProfile }: { exit: () => void; openProfile: () => void }) {
  // masterCV wraps the whole studio: one CV for every tab and modal.
  return <MasterCvProvider><CareerStudio exit={exit} openProfile={openProfile} /></MasterCvProvider>;
}

function CareerStudio({ exit, openProfile }: { exit: () => void; openProfile: () => void }) {
  const { user, api } = useAuth();
  const { loading } = useMasterCv();
  // The AI CV Builder only appears when the server has an AI key.
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  useEffect(() => { api.cvChatStatus().then((r) => setAiOn(r.configured)).catch(() => setAiOn(false)); }, [api]);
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
    if (s === 'sync') { openProfile(); return; } // one profile editor: Huddle's Profile page
    if (s === 'mock' || s === 'experts') s = 'expert';
    // The master CV is edited in New CV: open (or refresh) its "Master CV" document there.
    if (s === 'editor') {
      history.pushState(null, '', `/career/builder?from=master&tpl=${tplRef.current}`);
      setSection('builder'); setMenuOpen(false); window.scrollTo(0, 0);
      return;
    }
    const path = s === 'dashboard' ? '/career' : `/career/${s}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    setSection(s as Section); setMenuOpen(false); window.scrollTo(0, 0);
  }, [openProfile]);
  // AI off → no AI CV Builder page.
  useEffect(() => { if (aiOn === false && section === 'role') go('dashboard'); }, [aiOn, section, go]);
  const body = (() => {
    switch (section) {
      case 'builder': return <ResumeBuilder goStudio={go} />;
      case 'cv': return <TemplateStagePage tpl={tpl} setTpl={setTpl} go={go} aiOn={!!aiOn} />;
      case 'role': return <AiCvChatPage go={go} />;
      case 'expert': return <ExpertHelpPage go={go} aiOn={!!aiOn} />;
      default: return <StudioDashboard go={go} aiOn={!!aiOn} />;
    }
  })();

  const grouped = useMemo(() => {
    const out: { group: string; items: typeof SECTIONS }[] = [];
    for (const s of SECTIONS.filter((x) => x.id !== 'role' || aiOn)) {
      let g = out.find((x) => x.group === s.group);
      if (!g) { g = { group: s.group, items: [] }; out.push(g); }
      g.items.push(s);
    }
    return out;
  }, [aiOn]);

  return (
    <>
      <div className={`admin-app cp-app${pinned ? '' : ' cp-rail'}`} data-testid="resume-shell">
        <div className="aa-shell">
          <aside className={`aa-side${menuOpen ? ' is-open' : ''}`} aria-label="Career sections">
            <div className="aa-brand">
              <span className="aa-brand__mark"><BrandMark className="aa-brand__x" /></span>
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
                      <Ic d={s.icon} size={18} /><span>{s.label}{s.soon && <em className="cp-nav-soon">Soon</em>}</span>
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
      </div>
    </>
  );
}
