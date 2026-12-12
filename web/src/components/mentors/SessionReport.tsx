// The AI session report of a 1:1: written from the call transcript once the session is
// done, emailed to both as a PDF, and readable here (with the full transcript).
import type { MentorSession, SessionReport, SessionTranscriptLine } from '@vca/shared';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { errText, Modal } from './shared';
import './mentors.css';

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The report button for a session card: Report / Writing report… / Try again. */
export function SessionReportButton({ session, onChanged }: { session: MentorSession; onChanged?: (s: MentorSession) => void }) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const r = session.report;
  if (session.status !== 'completed' || !r) return null;
  if (r.status === 'pending') return <span className="mn-small mn-muted" data-testid="report-pending">Writing report…</span>;
  if (r.status === 'skipped') return <span className="mn-small mn-muted" title={r.reason} data-testid="report-skipped">No report</span>;
  if (r.status === 'failed') {
    return (
      <button type="button" className="btn btn--secondary btn--small" disabled={busy} data-testid="report-retry"
        onClick={() => { setBusy(true); api.rewriteSessionReport(session.id).then((x) => onChanged?.(x.session)).catch(() => {}).finally(() => setBusy(false)); }}>
        {busy ? 'Writing…' : 'Report failed · Try again'}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="btn btn--secondary btn--small" onClick={() => setOpen(true)} data-testid="report-open">📄 Session report</button>
      {open && <SessionReportModal sessionId={session.id} onClose={() => setOpen(false)} />}
    </>
  );
}

export function SessionReportModal({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { api } = useAuth();
  const [data, setData] = useState<{ session: MentorSession; report: SessionReport | null; transcript: SessionTranscriptLine[] } | null>(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState('');
  useEffect(() => { api.sessionReport(sessionId).then(setData).catch((e) => setError(errText(e, 'Could not load the report.'))); }, [api, sessionId]);

  const download = async (kind: 'report.pdf' | 'transcript.txt') => {
    if (!data) return;
    setDownloading(kind);
    try {
      const day = data.session.startAt.slice(0, 10);
      saveBlob(await api.sessionFile(sessionId, kind), kind === 'report.pdf' ? `huddlex-session-report-${day}.pdf` : `huddlex-transcript-${day}.txt`);
    } catch (e) { setError(errText(e, 'Could not download it.')); } finally { setDownloading(''); }
  };

  const r = data?.report;
  const s = data?.session;
  const owner = (o: string) => (o === 'mentee' ? s?.menteeName : o === 'mentor' ? s?.mentorName : 'Both');
  const start = data?.transcript[0]?.ts ?? 0;
  const clock = (ts: number) => { const x = Math.max(0, Math.round((ts - start) / 1000)); return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };

  return (
    <Modal title="Session report" onClose={onClose} wide testId="session-report">
      {!data && !error && <p className="mn-muted">Loading the report…</p>}
      {error && <p className="mn-error" role="alert">{error}</p>}
      {s && (
        <article className="srep">
          <header className="srep__head">
            <span className="mn-eyebrow">Session report</span>
            <h2 className="mn-h2">{r?.title ?? 'No report'}</h2>
            <p className="mn-muted mn-small">{s.mentorName} (mentor) &amp; {s.menteeName} (mentee) · {new Date(s.startAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })} · {s.durationMin} min</p>
            <div className="srep__actions">
              {r && <button type="button" className="btn btn--primary btn--small" disabled={!!downloading} onClick={() => void download('report.pdf')} data-testid="report-pdf">{downloading === 'report.pdf' ? 'Preparing…' : 'Download PDF'}</button>}
              {data.transcript.length > 0 && <button type="button" className="btn btn--secondary btn--small" disabled={!!downloading} onClick={() => void download('transcript.txt')}>Download transcript</button>}
            </div>
          </header>

          {r && (
            <>
              <section><h3>Overview</h3><p>{r.overview}</p>{r.menteeGoal && <p className="srep__goal"><strong>Goal:</strong> {r.menteeGoal}</p>}</section>
              {r.topics.length > 0 && <section><h3>What was discussed</h3>{r.topics.map((t, i) => <div key={i} className="srep__topic"><strong>{t.topic}</strong><p>{t.summary}</p></div>)}</section>}
              {r.guidance.length > 0 && (
                <section><h3>Guidance from the mentor</h3>
                  <ol className="srep__guide">{r.guidance.map((g, i) => <li key={i}><strong>{g.advice}</strong>{g.why && <p><em>Why:</em> {g.why}</p>}{g.how && <p><em>How:</em> {g.how}</p>}</li>)}</ol>
                </section>
              )}
              {r.actionItems.length > 0 && (
                <section><h3>Action items</h3>
                  <ul className="srep__actions-list">{r.actionItems.map((a, i) => <li key={i}><span className={`srep__owner srep__owner--${a.owner}`}>{owner(a.owner)}</span> {a.task}{a.when && <span className="mn-muted"> · {a.when}</span>}</li>)}</ul>
                </section>
              )}
              {(r.strengths.length > 0 || r.improve.length > 0) && (
                <section className="srep__two">
                  {r.strengths.length > 0 && <div><h3>Strengths</h3><ul>{r.strengths.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                  {r.improve.length > 0 && <div><h3>To work on</h3><ul>{r.improve.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                </section>
              )}
              {r.resources.length > 0 && <section><h3>Resources mentioned</h3><ul>{r.resources.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
              <section><h3>Issues raised</h3>{r.issues.length ? <ul>{r.issues.map((x, i) => <li key={i}>{x.raisedBy && <strong>{x.raisedBy}: </strong>}{x.issue}{x.outcome && <span className="mn-muted"> Outcome: {x.outcome}</span>}</li>)}</ul> : <p className="mn-muted">No issues were raised in the call.</p>}</section>
              {r.quotes.length > 0 && <section><h3>Key quotes</h3>{r.quotes.map((q, i) => <blockquote key={i} className="srep__quote">“{q.quote}”{q.speaker && <cite> {q.speaker}</cite>}</blockquote>)}</section>}
              {r.nextSteps && <section><h3>Next steps</h3><p>{r.nextSteps}</p></section>}
              <p className="mn-small mn-muted">{r.byAi ? 'Written by AI from the call transcript. Speech recognition can mishear words, so check anything important against the transcript.' : 'AI summaries are off on this server: this is the plain record with the full transcript.'}</p>
            </>
          )}

          {data.transcript.length > 0 && (
            <details className="srep__tx">
              <summary>Full transcript ({data.transcript.length} lines)</summary>
              <ol>{data.transcript.map((l, i) => <li key={i}><span className="mn-muted mn-small">{clock(l.ts)}</span> <strong className={`srep__who srep__who--${l.role}`}>{l.name}</strong> {l.text}</li>)}</ol>
            </details>
          )}
        </article>
      )}
    </Modal>
  );
}
