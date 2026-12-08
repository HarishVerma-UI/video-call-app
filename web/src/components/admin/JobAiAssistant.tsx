// "Write with AI" for Post a Job: a short chat. The assistant asks what a good post
// needs, then writes the description, requirements and keywords; every answer updates
// the draft, which fills the job form next to the chat. Nothing is posted until the
// recruiter presses Post job in the form.
import type { ApiClient, JobAiDraft, JobAiReply } from '@vca/shared';
import { useEffect, useRef, useState, type FormEvent } from 'react';

type Msg = { role: 'user' | 'assistant'; text: string };
const START: Msg = { role: 'assistant', text: 'Hi! Tell me about the role you’re hiring for: the job title, level and where it’s based. I’ll ask a few quick questions and write the post for you.' };
const STARTERS = ['Senior Angular Developer in Bengaluru, hybrid', 'Remote Node.js backend engineer, 3-5 years', 'UI/UX designer, contract, Pune'];

export function JobAiAssistant({ api, draft, onDraft }: {
  api: ApiClient;
  /** What the form has now (sent with each message so the AI edits the real draft). */
  draft: Partial<JobAiDraft>;
  onDraft: (d: JobAiDraft) => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([START]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [last, setLast] = useState<JobAiReply | null>(null);
  const [off, setOff] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { api.jobAiStatus().then((r) => setOff(!r.configured)).catch(() => {}); }, [api]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [msgs, busy]);

  const send = async (raw: string) => {
    const t = raw.trim();
    if (!t || busy) return;
    const next = [...msgs, { role: 'user' as const, text: t }];
    setMsgs(next); setText(''); setBusy(true); setErr('');
    try {
      // The opening greeting isn't part of the conversation the model needs.
      const r = await api.jobAi({ messages: next.slice(1), draft });
      setMsgs((m) => [...m, { role: 'assistant', text: r.reply }]);
      setLast(r);
      onDraft(r.draft);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The assistant didn’t answer. Try again.');
      setMsgs(msgs);
      setText(t);
    } finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text); };
  const chips = last?.suggestions?.length ? last.suggestions : msgs.length === 1 ? STARTERS : [];

  if (off) return <div className="aa-card aa-jobai aa-jobai--off"><b>AI job assistant</b><p>The AI assistant isn’t set up on this server yet (GEMINI_API_KEY). You can still fill in the form.</p></div>;
  return (
    <section className="aa-card aa-jobai" aria-label="AI job assistant" data-testid="job-ai">
      <header className="aa-jobai__head">
        <span className="aa-jobai__spark" aria-hidden="true">✦</span>
        <div><b>Write with AI</b><small>Answers fill the form. Check it before posting.</small></div>
        {last && <span className={`aa-pill aa-pill--${last.ready ? 'good' : 'muted'}`} data-testid="job-ai-ready">{last.ready ? 'Draft ready' : `${last.missing.length || 1} thing${(last.missing.length || 1) === 1 ? '' : 's'} to add`}</span>}
      </header>
      <div className="aa-jobai__log" role="log" aria-live="polite">
        {msgs.map((m, i) => <p key={i} className={`aa-jobai__msg aa-jobai__msg--${m.role}`} data-testid={`job-ai-${m.role}`}>{m.text}</p>)}
        {busy && <p className="aa-jobai__msg aa-jobai__msg--assistant aa-jobai__typing" aria-label="Writing">●●●</p>}
        <div ref={end} />
      </div>
      {last && last.missing.length > 0 && <p className="aa-jobai__missing">Still useful: {last.missing.join(', ')}</p>}
      {chips.length > 0 && !busy && (
        <div className="aa-jobai__chips">{chips.map((c) => <button key={c} type="button" className="aa-chip aa-chip--btn" onClick={() => void send(c)}>{c}</button>)}</div>
      )}
      {err && <p className="aa-msg" role="alert">{err}</p>}
      <form className="aa-jobai__form" onSubmit={submit}>
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your answer…" aria-label="Message the AI assistant" data-testid="job-ai-input"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(text); } }} />
        <button type="submit" className="aa-btn aa-btn--primary" disabled={busy || !text.trim()} data-testid="job-ai-send">{busy ? '…' : 'Send'}</button>
      </form>
    </section>
  );
}
