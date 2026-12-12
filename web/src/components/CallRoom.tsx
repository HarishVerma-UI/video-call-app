import type { Participant, Profile } from '@vca/shared';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '../auth/AuthContext';
import { roomUrl } from '../config';
import { roomTitle } from '../format';
import { useCall } from '../hooks/useCall';
import type { LocalMedia } from '../hooks/useLocalMedia';
import { SPEECH_LANGS, useTranscript, type TranscriptLine } from '../hooks/useTranscript';
import { LOOKS, looksSupported, saveLook, savedLook, startLook, type LookId } from '../videoEffects';
import { usePresence } from '../presence';
import { BrandMark } from './Brand';
import { ChatPanel } from './ChatPanel';
import { CamIcon, CamOffIcon, CaptionsIcon, ChatIcon, CloseIcon, LinkIcon, MicIcon, MicOffIcon, PeopleIcon, PhoneOffIcon, ScreenIcon, WandIcon } from './Icons';
import { ModeToggle } from './ModeToggle';
import { Avatar } from './RoomBadge';
import { ProfileAvatar } from './social/common';
import { VideoTile } from './VideoTile';

interface Props {
  roomId: string;
  auth: { token: string; name: string; userId: string };
  media: LocalMedia;
  onLeave: (reason?: string, code?: string) => void;
  /** Who was rung for this call, if anyone: the waiting card says so. */
  invited?: string;
}

// Phones' browsers generally can't share their screen.
const canShareScreen = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

function useElapsed(running: boolean) {
  const [start] = useState(() => Date.now());
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  const s = Math.floor((Date.now() - start) / 1000);
  const mm = String(Math.floor(s / 60) % 60).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mm}:${ss}` : `${mm}:${ss}`;
}

type Panel = 'chat' | 'people' | 'transcript' | null;

/** Mentor session rooms ("session-…") keep their transcript for the AI session report. */
const isSessionRoom = (roomId: string) => roomId.startsWith('session-');

function TranscriptPanel({ t, roomId, title, onClose }: { t: ReturnType<typeof useTranscript>; roomId: string; title: string; onClose: () => void }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.lastElementChild?.scrollIntoView({ block: 'end' }); }, [t.lines.length]);
  const start = t.lines[0]?.ts ?? 0;
  const clock = (l: TranscriptLine) => { const s = Math.max(0, Math.round((l.ts - start) / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  return (
    <aside className="side-panel tx-panel" aria-label="Transcript" data-testid="transcript-panel">
      <header className="side-panel__head">
        <h2>Transcript</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close transcript">
          <CloseIcon width={18} height={18} />
        </button>
      </header>
      <div className="tx-panel__controls">
        <label className="tx-switch">
          <input type="checkbox" role="switch" checked={t.state.on} onChange={(e) => t.setOn(e.target.checked)} data-testid="transcript-toggle" />
          <span>
            <strong>{t.state.on ? 'Transcript is on' : 'Transcript is off'}</strong>
            <small>{t.state.on
              ? isSessionRoom(roomId) ? 'For everyone in this call. It becomes your session report.' : 'For everyone in this call. Save it before you leave.'
              : 'Turn on to show live captions and keep a written record for everyone.'}</small>
          </span>
        </label>
        <label className="tx-lang">
          <span>Your speech language</span>
          <select value={t.lang} onChange={(e) => t.setLang(e.target.value)} data-testid="transcript-lang">
            {SPEECH_LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        {!t.supported && <p className="tx-note">This browser can’t turn your speech into text (use Chrome, Edge or Safari). You still see everyone else’s captions.</p>}
        {t.problem && <p className="tx-note">{t.problem}</p>}
      </div>
      <ol className="tx-lines" ref={list} data-testid="transcript-lines">
        {t.lines.length === 0 && <li className="tx-empty">{t.state.on ? 'Start talking: what everyone says shows up here.' : 'Nothing yet.'}</li>}
        {t.lines.map((l) => (
          <li key={l.id} className={l.self ? 'tx-line tx-line--self' : 'tx-line'}>
            <span className="tx-line__meta"><strong>{l.self ? 'You' : l.name}</strong> {clock(l)}</span>
            <span>{l.text}</span>
          </li>
        ))}
      </ol>
      <footer className="tx-panel__foot">
        <button className="btn btn--primary btn--small" onClick={() => t.download(title)} disabled={!t.lines.length} data-testid="transcript-save">Save transcript</button>
      </footer>
    </aside>
  );
}

/** A labelled button in the meeting bar (Teams style: icon over a small label). */
function BarButton(props: {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  off?: boolean;
  disabled?: boolean;
  badge?: number;
  testId?: string;
  title?: string;
  pressed?: boolean;
}) {
  return (
    <button
      className={`bar-btn${props.active ? ' bar-btn--active' : ''}${props.off ? ' bar-btn--off' : ''}`}
      onClick={props.onClick}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      data-testid={props.testId}
      title={props.title ?? props.label}
    >
      <span className="bar-btn__icon">
        {props.icon}
        {!!props.badge && <span className="badge">{props.badge > 9 ? '9+' : props.badge}</span>}
      </span>
      <span className="bar-btn__label">{props.label}</span>
    </button>
  );
}

function PeoplePanel({
  participants,
  roomId,
  connections,
  rung,
  onRing,
  onClose,
  onCopy,
}: {
  participants: Participant[];
  roomId: string;
  connections: Profile[];
  rung: Set<string>;
  onRing: (userId: string, name: string) => void;
  onClose: () => void;
  onCopy: () => void;
}) {
  const inCall = new Set(participants.map((p) => p.userId).filter(Boolean));
  const addable = connections.filter((c) => !inCall.has(c.userId));
  return (
    <aside className="side-panel" aria-label="People" data-testid="people-panel">
      <header className="side-panel__head">
        <h2>People</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close people">
          <CloseIcon width={18} height={18} />
        </button>
      </header>
      <div className="invite-box">
        <p>Share this link to invite people</p>
        <div className="invite-box__row">
          <code>{roomUrl(roomId).replace(/^https?:\/\//, '')}</code>
          <button className="btn btn--secondary btn--small" onClick={onCopy}>
            <LinkIcon width={16} height={16} /> Copy
          </button>
        </div>
        <small className="invite-box__note">Only signed-in members can join.</small>
      </div>

      {addable.length > 0 && (
        <>
          <h3 className="side-panel__sub">Add from your connections</h3>
          <ul className="people">
            {addable.map((c) => (
              <li key={c.userId} className="people__row">
                <ProfileAvatar profile={c} size={32} />
                <span className="people__name">{c.name || 'Member'}</span>
                <button className="btn btn--primary btn--small" onClick={() => onRing(c.userId, c.name)} disabled={rung.has(c.userId)}>
                  {rung.has(c.userId) ? 'Ringing…' : 'Ring'}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h3 className="side-panel__sub">In this meeting ({participants.length})</h3>
      <ul className="people">
        {participants.map((p) => (
          <li key={p.id} className="people__row">
            <Avatar id={p.userId || p.id} name={p.name} size={32} />
            <span className="people__name">
              {p.name}
              {p.isLocal && <em> (you)</em>}
              {!p.isLocal && p.connection !== 'connected' && <small>Connecting…</small>}
            </span>
            <span className="people__state">
              {p.media.screen && <ScreenIcon width={16} height={16} aria-label="Sharing screen" />}
              {p.media.video ? <CamIcon width={16} height={16} /> : <CamOffIcon width={16} height={16} className="dim" />}
              {p.media.audio ? <MicIcon width={16} height={16} /> : <MicOffIcon width={16} height={16} className="dim" />}
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function CallRoom({ roomId, auth, media, onLeave, invited }: Props) {
  const { client, participants, status, messages, historyCount, hasMore, loadingEarlier, loadEarlier, error, clearError } = useCall(
    roomId,
    auth,
    media.stream,
  );
  const { user, api } = useAuth();
  const presence = usePresence();
  const [panel, setPanel] = useState<Panel>(null);
  const [unread, setUnread] = useState(0);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [connections, setConnections] = useState<Profile[]>([]);
  const [rung, setRung] = useState<Set<string>>(() => new Set());

  // Your connections, so you can ring them into this call.
  useEffect(() => {
    api.listConnections({ limit: 100 }).then(({ connections: c }) => setConnections(c)).catch(() => {});
  }, [api]);

  const ringIntoCall = useCallback((userId: string, name: string) => {
    presence.send({ type: 'invite', to: userId, roomId });
    setRung((s) => new Set(s).add(userId));
    setToast(`Ringing ${name || 'them'}…`);
  }, [presence, roomId]);
  const elapsed = useElapsed(status === 'joined');

  // ---- face looks (Soft / Hard) ----
  const canLook = looksSupported() && media.hasVideo;
  const [look, setLookState] = useState<LookId>(() => (canLook ? savedLook() : 'off'));
  const [lookMenu, setLookMenu] = useState(false);
  const [lookStream, setLookStream] = useState<MediaStream | null>(null);
  const rawTrack = media.stream?.getVideoTracks()[0] ?? null;
  const chooseLook = (id: LookId) => { setLookState(id); saveLook(id); setLookMenu(false); };
  useEffect(() => {
    const c = client.current;
    if (!c || status !== 'joined' || screenStream || !rawTrack) return;
    if (look === 'off') { void c.replaceVideoTrack(rawTrack); setLookStream(null); return; }
    const pipe = startLook(rawTrack, look);
    // Hidden tabs stop drawing frames: send the plain camera until the tab is back.
    const send = () => void c.replaceVideoTrack(document.hidden ? rawTrack : pipe.track);
    send();
    setLookStream(new MediaStream([pipe.track]));
    document.addEventListener('visibilitychange', send);
    return () => { document.removeEventListener('visibilitychange', send); pipe.stop(); setLookStream(null); };
  }, [look, status, screenStream, rawTrack, client]);

  // ---- transcript + captions ----
  const tx = useTranscript(client, { micOn: !!participants.find((p) => p.isLocal)?.media.audio, selfName: auth.name, status });
  const txBy = useRef('');
  useEffect(() => {
    if (tx.state.by && tx.state.by !== auth.name && tx.state.by !== txBy.current) setToast(`${tx.state.by} turned the transcript ${tx.state.on ? 'on' : 'off'}`);
    txBy.current = tx.state.by;
  }, [tx.state.on, tx.state.by, auth.name]);

  // ---- "X joined" / "X left" ----
  const known = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (status !== 'joined') return;
    const now = new Map(participants.filter((p) => !p.isLocal).map((p) => [p.id, p.name]));
    if (known.current) {
      const joined = [...now].filter(([id]) => !known.current!.has(id)).map(([, n]) => n);
      const left = [...known.current].filter(([id]) => !now.has(id)).map(([, n]) => n);
      if (joined.length) setToast(`${joined.join(', ')} joined`);
      else if (left.length) setToast(`${left.join(', ')} left`);
    }
    known.current = now;
  }, [participants, status]);
  const seenMessages = useRef(0);
  const chatOpen = panel === 'chat';

  const local = participants.find((p) => p.isLocal);
  const audioOn = local?.media.audio ?? media.audioOn;
  const videoOn = local?.media.video ?? media.videoOn;

  // Unread badge: only messages that arrive after you joined, from other people.
  const liveFromOthers = messages.slice(historyCount).filter((m) => m.userId !== user?.id).length;
  useEffect(() => {
    if (chatOpen) {
      seenMessages.current = liveFromOthers;
      setUnread(0);
    } else {
      setUnread(Math.max(0, liveFromOthers - seenMessages.current));
    }
  }, [liveFromOthers, chatOpen]);

  // Fatal errors (room full / server gone) send you back.
  useEffect(() => {
    if (!error) return;
    if (error.code === 'room-full' || error.code === 'unauthorized' || (error.code === 'signaling' && status === 'error')) {
      onLeave(error.message, error.code);
    } else {
      setToast(error.message);
      clearError();
    }
  }, [error, status, onLeave, clearError]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const toggleAudio = () => {
    media.setAudioOn(!audioOn);
    client.current?.setAudioEnabled(!audioOn);
  };
  const toggleVideo = () => {
    media.setVideoOn(!videoOn);
    client.current?.setVideoEnabled(!videoOn);
  };

  const stopShare = async (s: MediaStream | null = screenStream) => {
    s?.getTracks().forEach((t) => t.stop());
    setScreenStream(null);
    await client.current?.replaceVideoTrack(media.stream?.getVideoTracks()[0] ?? null, { screen: false }); // the look (if any) comes back on its own
  };

  const toggleShare = async () => {
    if (screenStream) return stopShare();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setToast('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 }, audio: false });
      const track = s.getVideoTracks()[0];
      if ('contentHint' in track) track.contentHint = 'detail'; // sharp text over smooth motion
      track.addEventListener('ended', () => void stopShare(s)); // browser's own "Stop sharing" button
      setScreenStream(s);
      await client.current?.replaceVideoTrack(track, { screen: true });
    } catch {
      /* user cancelled the picker */
    }
  };

  // Stop sharing if we leave mid-share.
  useEffect(() => () => screenStream?.getTracks().forEach((t) => t.stop()), [screenStream]);

  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl(roomId));
      setToast('Invite link copied');
    } catch {
      setToast(roomUrl(roomId));
    }
  };

  const leave = () => {
    screenStream?.getTracks().forEach((t) => t.stop());
    onLeave();
  };

  const sharer = useMemo(() => participants.find((p) => p.media.screen), [participants]);
  const displayFor = (p: Participant) => (p.isLocal ? screenStream ?? lookStream ?? undefined : undefined);
  const count = participants.length;
  const togglePanel = (p: Exclude<Panel, null>) => setPanel((cur) => (cur === p ? null : p));

  return (
    <div className={`meeting${panel ? ' meeting--panel' : ''}`}>
      <header className="meeting__bar">
        <div className="meeting__title">
          <BrandMark className="mark mark--small" />
          <div>
            <strong>{roomTitle(roomId)}</strong>
            <span className="meeting__meta">
              <span className={`dot dot--${status}`} />
              {status === 'joined' ? elapsed : status === 'reconnecting' ? 'Reconnecting…' : status === 'error' ? 'Disconnected' : 'Connecting…'}
            </span>
          </div>
        </div>

        <nav className="meeting__controls" aria-label="Meeting controls">
          <BarButton icon={<ChatIcon />} label="Chat" onClick={() => togglePanel('chat')} active={chatOpen} badge={unread} testId="btn-chat" />
          <BarButton icon={<PeopleIcon />} label="People" onClick={() => togglePanel('people')} active={panel === 'people'} badge={0} testId="btn-people" />
          <span className="meeting__sep" />
          <BarButton
            icon={videoOn ? <CamIcon /> : <CamOffIcon />}
            label="Camera"
            onClick={toggleVideo}
            off={!videoOn}
            disabled={!media.hasVideo}
            pressed={!videoOn}
            testId="btn-cam"
            title={videoOn ? 'Turn camera off' : 'Turn camera on'}
          />
          <BarButton
            icon={audioOn ? <MicIcon /> : <MicOffIcon />}
            label="Mic"
            onClick={toggleAudio}
            off={!audioOn}
            disabled={!media.hasAudio}
            pressed={!audioOn}
            testId="btn-mic"
            title={audioOn ? 'Mute' : 'Unmute'}
          />
          {canLook && (
            <div className="look-menu">
              <BarButton icon={<WandIcon />} label="Effects" onClick={() => setLookMenu((o) => !o)} active={look !== 'off'} testId="btn-effects" title="Face effects" pressed={lookMenu} />
              {lookMenu && (
                <div className="look-menu__pop" role="menu" aria-label="Face effects" data-testid="look-menu">
                  {LOOKS.map((l) => (
                    <button key={l.id} role="menuitemradio" aria-checked={look === l.id} className={look === l.id ? 'look-menu__item look-menu__item--on' : 'look-menu__item'} onClick={() => chooseLook(l.id)} data-testid={`look-${l.id}`}>
                      <span className={`look-menu__swatch look-menu__swatch--${l.id}`} aria-hidden="true" />
                      <span><strong>{l.label}</strong><small>{l.hint}</small></span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {tx.state.allowed && (
            <BarButton icon={<CaptionsIcon />} label="Transcript" onClick={() => togglePanel('transcript')} active={panel === 'transcript' || tx.state.on} testId="btn-transcript" title={tx.state.on ? 'Transcript is on' : 'Transcript and captions'} />
          )}
          {canShareScreen && (
            <BarButton
              icon={<ScreenIcon />}
              label={screenStream ? 'Stop' : 'Share'}
              onClick={() => void toggleShare()}
              active={!!screenStream}
              disabled={!!sharer && !sharer.isLocal}
              title={screenStream ? 'Stop sharing' : 'Share your screen'}
            />
          )}
          <ModeToggle className="meeting__mode" />
          <button className="leave-btn" onClick={leave} data-testid="btn-leave" title="Leave the meeting">
            <PhoneOffIcon width={20} height={20} />
            <span>Leave</span>
          </button>
        </nav>
      </header>

      <main className="meeting__stage">
        {tx.state.on && (
          <div className="tx-banner" role="status" data-testid="transcript-banner">
            <span className="tx-banner__dot" aria-hidden="true" />
            {isSessionRoom(roomId) ? 'Transcript on: this session is turned into text for your session report' : 'Transcript on: what everyone says is turned into text'}
            {!tx.listening && tx.supported && (local?.media.audio === false) && <em> · you’re muted</em>}
          </div>
        )}
        {tx.state.on && tx.live.length > 0 && (
          <div className="captions" aria-live="polite" data-testid="captions">
            {tx.live.map((c) => <p key={c.speaker}><strong>{c.self ? 'You' : c.name}</strong> {c.text}</p>)}
          </div>
        )}
        {sharer ? (
          <div className="spotlight">
            <div className="spotlight__main">
              <VideoTile participant={sharer} displayStream={displayFor(sharer)} variant="spotlight" />
            </div>
            <div className="spotlight__strip">
              {participants
                .filter((p) => p.id !== sharer.id)
                .map((p) => (
                  <VideoTile key={p.id} participant={p} displayStream={displayFor(p)} variant="strip" />
                ))}
            </div>
          </div>
        ) : (
          <div className={`grid grid--${Math.min(count, 6)}`} data-testid="grid">
            {participants.map((p) => (
              <VideoTile key={p.id} participant={p} displayStream={displayFor(p)} />
            ))}
          </div>
        )}
        {count === 1 && status === 'joined' && (
          <div className="waiting" data-testid="waiting">
            <p>
              {invited ? (
                <>
                  <strong data-testid="waiting-invited">Calling {invited}…</strong>
                  <span>We rang them and sent a message with the link. They’ll appear here when they join.</span>
                </>
              ) : (
                <>
                  <strong>You’re the only one here.</strong>
                  <span>Invite people with the meeting link.</span>
                </>
              )}
            </p>
            <button className="btn btn--primary btn--small" onClick={copyInvite}>
              <LinkIcon width={16} height={16} /> Copy meeting link
            </button>
          </div>
        )}
      </main>

      {panel === 'chat' && (
        <ChatPanel
          messages={messages}
          selfUserId={user?.id ?? ''}
          historyCount={historyCount}
          hasMore={hasMore}
          loadingEarlier={loadingEarlier}
          onLoadEarlier={() => void loadEarlier()}
          onSend={(t) => client.current?.sendChat(t)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'transcript' && <TranscriptPanel t={tx} roomId={roomId} title={roomTitle(roomId)} onClose={() => setPanel(null)} />}
      {panel === 'people' && (
        <PeoplePanel
          participants={participants}
          roomId={roomId}
          connections={connections}
          rung={rung}
          onRing={ringIntoCall}
          onClose={() => setPanel(null)}
          onCopy={copyInvite}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
