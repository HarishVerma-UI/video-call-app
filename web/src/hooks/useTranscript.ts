// Live captions and a transcript for a call. Each person's own browser turns their own
// speech into text (Web Speech API: Chrome, Edge, Safari), so every line knows who said
// it. Your lines go to the others through the call server; theirs come back the same way.
// Speech is only listened to while the room's transcript is on and your mic is on.
import type { CallClient, Caption, TranscriptState } from '@vca/shared';
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';

export interface TranscriptLine { id: string; speaker: string; name: string; text: string; ts: number; self: boolean }
export interface LiveCaption { speaker: string; name: string; text: string; at: number; self: boolean }

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
const SR: (new () => Recognition) | undefined = typeof window !== 'undefined'
  ? ((window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => Recognition }).webkitSpeechRecognition)
  : undefined;
export const speechSupported = !!SR;

export const SPEECH_LANGS: { id: string; label: string }[] = [
  { id: 'en-IN', label: 'English (India)' }, { id: 'en-US', label: 'English (US)' }, { id: 'en-GB', label: 'English (UK)' },
  { id: 'hi-IN', label: 'हिन्दी' }, { id: 'es-ES', label: 'Español' }, { id: 'de-DE', label: 'Deutsch' },
  { id: 'fr-FR', label: 'Français' }, { id: 'nl-NL', label: 'Nederlands' }, { id: 'ru-RU', label: 'Русский' },
];
const LANG_KEY = 'huddle:speech-lang';
function defaultLang(): string {
  try { const v = localStorage.getItem(LANG_KEY); if (v && SPEECH_LANGS.some((l) => l.id === v)) return v; } catch { /* ignore */ }
  const ui = (document.documentElement.lang || navigator.language || 'en').slice(0, 2);
  return SPEECH_LANGS.find((l) => l.id.startsWith(ui))?.id ?? 'en-IN';
}

const CAPTION_MS = 5000;

export function useTranscript(client: MutableRefObject<CallClient | null>, opts: { micOn: boolean; selfName: string; status: string }) {
  const [state, setState] = useState<TranscriptState>({ on: false, by: '', allowed: true });
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [live, setLive] = useState<Record<string, LiveCaption>>({});
  const [lang, setLangState] = useState(defaultLang);
  const [problem, setProblem] = useState<string | null>(null);
  const seq = useRef(0);

  const addLine = useCallback((l: Omit<TranscriptLine, 'id'>) => {
    seq.current += 1;
    setLines((prev) => [...prev, { ...l, id: `${l.ts}-${seq.current}` }].slice(-2000));
  }, []);

  // Others' speech and the room's on/off state, from the call server.
  useEffect(() => {
    const c = client.current;
    if (!c) return;
    setState(c.transcript);
    const offs = [
      c.on('transcript', setState),
      c.on('caption', (cap: Caption) => {
        setLive((m) => ({ ...m, [cap.id]: { speaker: cap.id, name: cap.name, text: cap.text, at: Date.now(), self: false } }));
        if (cap.final) addLine({ speaker: cap.id, name: cap.name, text: cap.text, ts: cap.ts, self: false });
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [client, addLine, opts.status]);

  // Old captions fade out.
  useEffect(() => {
    if (!Object.keys(live).length) return;
    const t = setInterval(() => setLive((m) => {
      const now = Date.now();
      const next = Object.fromEntries(Object.entries(m).filter(([, c]) => now - c.at < CAPTION_MS));
      return Object.keys(next).length === Object.keys(m).length ? m : next;
    }), 1000);
    return () => clearInterval(t);
  }, [live]);

  // Your own speech → text, while the transcript is on and your mic is on.
  const listening = state.on && opts.micOn && speechSupported && opts.status === 'joined';
  useEffect(() => {
    if (!listening || !SR) return;
    let stopped = false;
    let rec: Recognition | null = null;
    let lastInterim = 0;
    let restartTimer: number | undefined;
    const startOne = () => {
      if (stopped) return;
      rec = new SR();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          const text = r[0].transcript.trim();
          if (!text) continue;
          if (r.isFinal) {
            client.current?.sendCaption(text, true);
            addLine({ speaker: 'local', name: opts.selfName, text, ts: Date.now(), self: true });
            setLive((m) => ({ ...m, local: { speaker: 'local', name: opts.selfName, text, at: Date.now(), self: true } }));
          } else interim += `${text} `;
        }
        interim = interim.trim();
        if (interim) {
          setLive((m) => ({ ...m, local: { speaker: 'local', name: opts.selfName, text: interim, at: Date.now(), self: true } }));
          if (Date.now() - lastInterim > 700) { lastInterim = Date.now(); client.current?.sendCaption(interim, false); }
        }
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stopped = true; setProblem('Your browser blocked speech-to-text. Captions from others still show.'); }
        else if (e.error === 'language-not-supported') { stopped = true; setProblem('This browser can’t transcribe that language. Pick another in the transcript panel.'); }
        else if (e.error === 'network') setProblem('Speech-to-text needs an internet connection. Retrying…');
      };
      // Browsers end recognition after a while (silence, time limits): start again.
      rec.onend = () => { if (!stopped) restartTimer = window.setTimeout(startOne, 250); };
      try { rec.start(); setProblem(null); } catch { restartTimer = window.setTimeout(startOne, 1000); }
    };
    startOne();
    return () => {
      stopped = true;
      clearTimeout(restartTimer);
      try { rec?.abort(); } catch { /* already stopped */ }
      setLive((m) => { const { local: _gone, ...rest } = m; return rest; });
    };
  }, [listening, lang, client, addLine, opts.selfName]);

  const setOn = useCallback((on: boolean) => client.current?.setTranscript(on), [client]);
  const setLang = useCallback((id: string) => { setLangState(id); try { localStorage.setItem(LANG_KEY, id); } catch { /* ignore */ } }, []);

  /** The transcript as a text file download. */
  const download = useCallback((title: string) => {
    const start = lines[0]?.ts ?? Date.now();
    const clock = (ts: number) => { const s = Math.max(0, Math.round((ts - start) / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
    const head = `huddlex call transcript: ${title}\n${new Date(start).toLocaleString()}\n\n`;
    const body = lines.map((l) => `[${clock(l.ts)}] ${l.name}: ${l.text}`).join('\n');
    const url = URL.createObjectURL(new Blob([head + body + '\n'], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `huddlex-transcript-${new Date(start).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [lines]);

  return { state, lines, live: Object.values(live).sort((a, b) => a.at - b.at).slice(-3), listening, lang, setLang, setOn, download, problem, supported: speechSupported };
}
