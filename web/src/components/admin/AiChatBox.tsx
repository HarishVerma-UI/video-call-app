// A corner chat box for the recruiter AI helpers, styled like the AI CV Co-Pilot:
// minimise, restore, maximise or start over. The page behind it (a form) fills as the
// assistant answers. Used by "Write with AI" for job posts and for candidate emails.
import type { ApiClient } from '@vca/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BrandMark } from '../Brand';
import { Ic } from '../career/builder/tools';
import '../career/career.css';

export type ChatMsg = { role: 'user' | 'assistant'; text: string };
export type ChatView = 'open' | 'min' | 'max';
export interface ChatTurn { reply: string; suggestions: string[]; missing: string[]; ready: boolean }

const ICON = {
  sync: 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5|M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5',
  next: 'M5 12h14|M13 6l6 6-6 6',
};

export function AiChatBox<R extends ChatTurn>({ api, title, greeting, starters, ask, onReply, progress, readyText, idleText, busyText, fine, testId, children, startView = 'open', onViewChange, onClose }: {
  api: ApiClient;
  title: string;
  greeting: string;
  starters: string[];
  /** Sends the conversation (without the greeting); returns the assistant's turn. */
  ask: (messages: ChatMsg[]) => Promise<R>;
  onReply: (r: R) => void;
  /** 0-100, shown as the thin bar under the header. */
  progress: number;
  readyText: string;
  idleText: string;
  busyText: string;
  fine: string;
  testId: string;
  /** The page behind the chat (the form it fills). */
  children?: ReactNode;
  startView?: ChatView;
  onViewChange?: (v: ChatView) => void;
  /** Shows a close (✕) button that removes the chat. */
  onClose?: () => void;
}) {
  const start: ChatMsg = { role: 'assistant', text: greeting };
  const [msgs, setMsgs] = useState<ChatMsg[]>([start]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [slow, setSlow] = useState(false);
  const [err, setErr] = useState('');
  const [last, setLast] = useState<R | null>(null);
  const [off, setOff] = useState(false);
  const [view, setViewState] = useState<ChatView>(startView);
  const setView = (v: ChatView) => { setViewState(v); onViewChange?.(v); };
  const [unread, setUnread] = useState(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { api.jobAiStatus().then((r) => setOff(!r.configured)).catch(() => {}); }, [api]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [msgs.length, busy, view]);
  useEffect(() => { if (view !== 'min') setUnread(0); }, [view]);

  const send = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    const next = [...msgs, { role: 'user' as const, text: t }];
    setMsgs(next); setText(''); setBusy(true); setErr(''); setSlow(false);
    const slowTimer = setTimeout(() => setSlow(true), 8000);
    try {
      // The opening greeting isn't part of the conversation the model needs.
      const r = await ask(next.slice(1));
      setMsgs((m) => [...m, { role: 'assistant', text: r.reply }]);
      setLast(r);
      onReply(r);
      if (viewRef.current === 'min') setUnread((n) => n + 1);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The assistant didn’t answer. Try again.');
      setMsgs(msgs);
      setText(t);
    } finally { clearTimeout(slowTimer); setBusy(false); setSlow(false); }
  };
  const restart = () => { setMsgs([start]); setLast(null); setErr(''); setText(''); };

  const pct = last?.ready ? 100 : progress;
  const chips = last?.suggestions?.length ? last.suggestions : msgs.length === 1 ? starters : [];
  const minimised = view === 'min';
  const status = busy ? busyText : minimised ? `${pct}% ready · tap to chat` : last?.ready ? readyText : idleText;

  return (
    <div className={`cp-role cp-role--${off ? 'min' : view}`}>
      {children}
      {off ? (
        <p className="aa-msg aa-msg--warn" data-testid={`${testId}-off`}>The AI writer isn’t set up on this server yet (an administrator needs to add a Gemini API key). You can still write it yourself.</p>
      ) : (
        <section className={`cp-bot cp-bot--${view}`} data-testid={testId} aria-label={`${title} chat`}>
          <header className="cp-bot__head" onClick={minimised ? () => setView('open') : undefined}>
            <span className="cp-bot__avatar"><BrandMark /></span>
            <div className="cp-bot__who">
              <strong>{title}</strong>
              <span data-testid={`${testId}-ready`}>{status}</span>
            </div>
            {minimised && unread > 0 && <span className="cp-bot__badge" aria-label={`${unread} new message${unread > 1 ? 's' : ''}`}>{unread}</span>}
            <div className="cp-bot__btns" onClick={(e) => e.stopPropagation()}>
              {!minimised && <button type="button" className="cp-bot__btn" onClick={restart} disabled={busy} aria-label="Start over" title="Start over"><Ic d={ICON.sync} size={15} /></button>}
              {minimised
                ? <button type="button" className="cp-bot__btn" onClick={() => setView('open')} aria-label="Restore chat" title="Restore" data-testid={`${testId}-restore`}><Ic d="M18 15l-6-6-6 6" size={16} /></button>
                : <button type="button" className="cp-bot__btn" onClick={() => setView('min')} aria-label="Minimise chat" title="Minimise" data-testid={`${testId}-minimise`}><Ic d="M5 12h14" size={16} /></button>}
              {view === 'max'
                ? <button type="button" className="cp-bot__btn" onClick={() => setView('open')} aria-label="Restore chat size" title="Restore size"><Ic d="M9 4v5H4|M15 4v5h5|M9 20v-5H4|M15 20v-5h5" size={15} /></button>
                : <button type="button" className="cp-bot__btn" onClick={() => setView('max')} aria-label="Maximise chat" title="Maximise" data-testid={`${testId}-maximise`}><Ic d="M4 9V4h5|M20 9V4h-5|M4 15v5h5|M20 15v5h-5" size={15} /></button>}
              {onClose && <button type="button" className="cp-bot__btn" onClick={onClose} aria-label="Close chat" title="Close" data-testid={`${testId}-close`}><Ic d="M18 6 6 18|M6 6l12 12" size={15} /></button>}
            </div>
          </header>
          {!minimised && (
            <div className="cp-bot__body">
              <div className="cp-bot__progress" aria-label={`${pct}% ready`}><span style={{ width: `${pct}%` }} /></div>
              <div className="cp-chat__list" ref={listRef} aria-live="polite">
                {msgs.map((m, i) => <div key={i} className={`cp-msg cp-msg--${m.role}`} data-testid={`${testId}-${m.role}`}>{m.text}</div>)}
                {busy && (
                  <div className="cp-msg cp-msg--assistant cp-msg--typing" aria-label="Writing">
                    <span /><span /><span />{slow && <em>Writing, this can take up to a minute…</em>}
                  </div>
                )}
              </div>
              {last && last.missing.length > 0 && !busy && <p className="cp-chat__fine" data-testid={`${testId}-missing`}>Still useful: {last.missing.join(', ')}</p>}
              {err && <p className="aa-msg cp-chat__err" role="alert">{err} <button type="button" className="aa-btn aa-btn--sm" onClick={() => void send(text)}>Retry</button></p>}
              {!busy && chips.length > 0 && (
                <div className="cp-chat__chips">{chips.map((c) => <button key={c} type="button" className="cp-chip" onClick={() => void send(c)}>{c}</button>)}</div>
              )}
              <form className="cp-chat__input" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
                <textarea
                  value={text} rows={2} maxLength={2000} disabled={busy} data-testid={`${testId}-input`} aria-label="Your answer"
                  placeholder="Type your answer… (Enter to send, Shift+Enter for a new line)"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text); } }}
                />
                <button className="aa-btn aa-btn--primary" type="submit" disabled={busy || !text.trim()} data-testid={`${testId}-send`} aria-label="Send"><Ic d={ICON.next} size={15} /></button>
              </form>
              <p className="cp-chat__fine">{fine}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
