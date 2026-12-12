// Signaling protocol shared by the server, web and mobile clients.
// Every message is one JSON object sent over the WebSocket at /ws.

export const MAX_NAME_LENGTH = 40;
export const MAX_ROOM_ID_LENGTH = 64;
export const MAX_CHAT_LENGTH = 1000;
export const MAX_CAPTION_LENGTH = 500;
export const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** What a participant is currently sending. */
export interface MediaState {
  audio: boolean;
  video: boolean;
  screen: boolean;
}

/** A participant as described by the server. */
export interface PeerInfo {
  /** Connection id (one per device/tab). */
  id: string;
  /** Account id from the database. */
  userId: string;
  name: string;
  media: MediaState;
}

/** Opaque WebRTC payload relayed between two peers. */
export type SignalData =
  | { sdp: { type: 'offer' | 'answer'; sdp?: string } }
  | { candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null } };

// ---- client → server -------------------------------------------------------
export type ClientMessage =
  | { type: 'join'; roomId: string; token: string; media: MediaState }
  | { type: 'signal'; to: string; data: SignalData }
  | { type: 'chat'; text: string }
  | { type: 'media-state'; media: MediaState }
  /** Live speech-to-text of your own voice: interim text replaces itself; `final` lines go in the transcript. */
  | { type: 'caption'; text: string; final: boolean }
  /** Turn the room's transcript on or off for everyone. */
  | { type: 'transcript-state'; on: boolean }
  | { type: 'leave' };

// ---- server → client -------------------------------------------------------
export interface ChatMessage {
  id: string;
  /** Account that sent it: use this to tell your own messages apart. */
  userId: string;
  /** Live connection id of the sender, or '' for saved history. */
  from: string;
  name: string;
  text: string;
  ts: number;
}

export type ErrorCode = 'room-full' | 'bad-request' | 'not-joined' | 'already-joined' | 'unauthorized' | 'chat-failed';

export type ServerMessage =
  | {
      type: 'welcome';
      selfId: string;
      roomId: string;
      peers: PeerInfo[];
      maxPeers: number;
      /** Recent saved chat, oldest first. */
      history: ChatMessage[];
      /** True if older messages can be loaded from /api/rooms/:id/messages. */
      historyHasMore: boolean;
      /** STUN/TURN servers to use, with short-lived TURN credentials. Replaces the app's defaults. */
      iceServers?: RTCIceServer[];
      /** The room's transcript is on (everyone's speech is turned into text). */
      transcript?: boolean;
      /** Transcripts are allowed in this room (an admin can turn them off). */
      transcriptAllowed?: boolean;
    }
  | { type: 'peer-joined'; peer: PeerInfo }
  | { type: 'peer-left'; id: string }
  | { type: 'signal'; from: string; data: SignalData }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'media-state'; id: string; media: MediaState }
  | { type: 'caption'; id: string; userId: string; name: string; text: string; final: boolean; ts: number }
  | { type: 'transcript-state'; on: boolean; by: string }
  | { type: 'error'; code: ErrorCode; message: string };
