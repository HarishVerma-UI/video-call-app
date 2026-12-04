// WebSocket signaling: rooms, peer discovery, targeted relay, chat and media state.
//
// The server never touches audio/video. It only:
//   - keeps track of who is in which room,
//   - forwards WebRTC offers/answers/ICE candidates to ONE specific peer,
//   - broadcasts chat messages and mute/camera state to the room.

import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { iceServersFor } from './turn.js';
import { parseClientMessage } from './validate.js';

/** Message as sent to clients. `from` is the live connection id when known. */
const toWire = (m) => ({ id: m.id, userId: m.userId, from: '', name: m.name, text: m.text, ts: m.ts });

const CHAT_BURST = 5; // messages
const CHAT_WINDOW_MS = 5000;

/**
 * @param {import('node:http').Server} httpServer
 * @param {{ maxPeersPerRoom: number, heartbeatMs: number, maxPayloadBytes: number, allowedOrigins: string[],
 *   userFromToken: (token: string) => Promise<{ id: string, name: string } | null>, log?: (...a: any[]) => void }} options
 */
export function attachSignaling(httpServer, options) {
  const log = options.log ?? (() => {});
  /** @type {Map<string, Map<string, Client>>} roomId -> (clientId -> client) */
  const rooms = new Map();
  /** @type {Map<string, Set<Client>>} userId -> presence connections (signed-in, not necessarily in a call) */
  const presence = new Map();

  /** Push a payload to every live presence connection of a user. Returns how many got it. */
  function notifyUser(userId, payload) {
    const set = presence.get(userId);
    if (!set) return 0;
    let n = 0;
    for (const c of set) {
      if (c.ws.readyState === c.ws.OPEN) {
        c.ws.send(JSON.stringify(payload));
        n++;
      }
    }
    return n;
  }
  const isOnline = (userId) => presence.has(userId);

  function dropPresence(client) {
    if (!client.userId) return;
    const set = presence.get(client.userId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) presence.delete(client.userId);
  }

  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws',
    maxPayload: options.maxPayloadBytes,
    verifyClient: ({ origin }) => {
      if (options.allowedOrigins.includes('*')) return true;
      // Native mobile apps don't send an Origin header.
      return !origin || options.allowedOrigins.includes(origin);
    },
  });

  /**
   * @typedef {{ id: string, ws: import('ws').WebSocket, roomId: string | null, name: string, userId: string | null,
   *   joining: boolean, media: { audio: boolean, video: boolean, screen: boolean }, chatTimes: number[] }} Client
   */

  const send = (client, msg) => {
    if (client.ws.readyState === client.ws.OPEN) client.ws.send(JSON.stringify(msg));
  };
  const broadcast = (roomId, msg, exceptId) => {
    const room = rooms.get(roomId);
    if (!room) return;
    for (const c of room.values()) if (c.id !== exceptId) send(c, msg);
  };
  const peerInfo = (c) => ({ id: c.id, userId: c.userId, name: c.name, media: c.media });
  const activity = options.activity;
  const safely = (p) => Promise.resolve(p).catch((err) => log('activity save failed', err));

  function leaveRoom(client) {
    const roomId = client.roomId;
    if (!roomId) return;
    const room = rooms.get(roomId);
    client.roomId = null;
    // Calls tab: who you were with and for how long.
    if (activity && client.userId && client.joinedAt) {
      safely(
        activity.recordCall({
          userId: client.userId,
          roomId,
          startedAt: new Date(client.joinedAt),
          endedAt: new Date(),
          with: [...client.seen.values()].slice(0, 20),
        }),
      );
    }
    if (!room) return;
    room.delete(client.id);
    broadcast(roomId, { type: 'peer-left', id: client.id });
    if (room.size === 0) rooms.delete(roomId);
    log(`leave  room=${roomId} id=${client.id.slice(0, 8)} size=${room.size}`);
  }

  wss.on('connection', (ws) => {
    /** @type {Client} */
    const client = {
      id: randomUUID(),
      ws,
      roomId: null,
      name: '',
      userId: null,
      joining: false,
      media: { audio: false, video: false, screen: false },
      chatTimes: [],
      joinedAt: 0,
      /** userId -> name of everyone you were in this call with */
      seen: new Map(),
    };

    ws.on('message', async (raw) => {
      const msg = parseClientMessage(raw.toString());
      if (!msg) {
        send(client, { type: 'error', code: 'bad-request', message: 'Invalid message.' });
        return;
      }

      if (msg.type === 'hello') {
        let user = null;
        try {
          user = await options.userFromToken(msg.token);
        } catch (err) {
          log('presence auth failed', err);
        }
        if (!user) {
          send(client, { type: 'error', code: 'unauthorized', message: 'Your session has expired. Please sign in again.' });
          return;
        }
        if (ws.readyState !== ws.OPEN) return;
        client.userId = user.id;
        client.name = user.name;
        let set = presence.get(user.id);
        if (!set) {
          set = new Set();
          presence.set(user.id, set);
        }
        set.add(client);
        send(client, { type: 'hello-ok', userId: user.id });
        log(`hello  presence user=${user.id} conns=${set.size}`);
        return;
      }

      // Call invites travel over the presence channel to a specific user.
      if (msg.type === 'invite' || msg.type === 'invite-cancel' || msg.type === 'invite-decline') {
        if (!client.userId) {
          send(client, { type: 'error', code: 'unauthorized', message: 'Sign in first.' });
          return;
        }
        if (msg.to === client.userId) return; // can't ring yourself
        const payloadType = msg.type === 'invite' ? 'incoming-call' : msg.type === 'invite-cancel' ? 'call-cancelled' : 'call-declined';
        const n = notifyUser(msg.to, { type: payloadType, from: client.userId, fromName: client.name, roomId: msg.roomId });
        // Let the caller know if the callee isn't reachable right now.
        if (msg.type === 'invite') send(client, { type: 'invite-status', to: msg.to, roomId: msg.roomId, delivered: n > 0 });
        return;
      }

      if (msg.type === 'join') {
        if (client.roomId || client.joining) {
          send(client, { type: 'error', code: 'already-joined', message: 'Already in a room.' });
          return;
        }
        client.joining = true;
        let user = null;
        try {
          user = await options.userFromToken(msg.token);
        } catch (err) {
          log('auth lookup failed', err);
        }
        client.joining = false;
        if (!user) {
          send(client, { type: 'error', code: 'unauthorized', message: 'Your session has expired. Please sign in again.' });
          return;
        }
        if (ws.readyState !== ws.OPEN) return; // left while we were checking
        let room = rooms.get(msg.roomId);
        if (room && room.size >= options.maxPeersPerRoom) {
          send(client, {
            type: 'error',
            code: 'room-full',
            message: `This room is full (max ${options.maxPeersPerRoom} people).`,
          });
          return;
        }
        if (!room) {
          room = new Map();
          rooms.set(msg.roomId, room);
        }
        const existing = [...room.values()].map(peerInfo);
        client.roomId = msg.roomId;
        client.name = user.name;
        client.userId = user.id;
        client.media = msg.media;
        client.joinedAt = Date.now();
        client.seen = new Map();
        for (const other of room.values()) {
          if (other.userId !== user.id) {
            client.seen.set(other.userId, other.name);
            other.seen.set(user.id, user.name);
          }
        }
        room.set(client.id, client);
        if (activity) safely(activity.touchRoom(user.id, msg.roomId));

        // Saved chat so late joiners can catch up.
        let history = { messages: [], hasMore: false };
        try {
          history = await options.messages.recent(msg.roomId, { limit: options.chatHistoryOnJoin ?? 50 });
        } catch (err) {
          log('chat history failed', err);
        }
        if (ws.readyState !== ws.OPEN || client.roomId !== msg.roomId) return; // left meanwhile
        send(client, {
          type: 'welcome',
          selfId: client.id,
          roomId: msg.roomId,
          peers: existing,
          maxPeers: options.maxPeersPerRoom,
          history: history.messages.map(toWire),
          historyHasMore: history.hasMore,
          // Fresh, short-lived TURN credentials for this person (when TURN is configured).
          ...(options.stunUrls ? { iceServers: iceServersFor(options, user.id) } : {}),
        });
        broadcast(msg.roomId, { type: 'peer-joined', peer: peerInfo(client) }, client.id);
        log(`join   room=${msg.roomId} id=${client.id.slice(0, 8)} name="${client.name}" size=${room.size}`);
        return;
      }

      if (!client.roomId) {
        send(client, { type: 'error', code: 'not-joined', message: 'Join a room first.' });
        return;
      }
      const room = rooms.get(client.roomId);

      switch (msg.type) {
        case 'signal': {
          const target = room?.get(msg.to);
          if (target) send(target, { type: 'signal', from: client.id, data: msg.data });
          return;
        }
        case 'chat': {
          const now = Date.now();
          client.chatTimes = client.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
          if (client.chatTimes.length >= CHAT_BURST) return; // silently drop floods
          client.chatTimes.push(now);
          const roomId = client.roomId;
          let saved;
          try {
            saved = await options.messages.add({ roomId, userId: client.userId, name: client.name, text: msg.text });
          } catch (err) {
            log('chat save failed', err);
            send(client, { type: 'error', code: 'chat-failed', message: 'Your message couldn’t be sent. Try again.' });
            return;
          }
          // Sent to everyone in the room, sender included as confirmation.
          broadcast(roomId, { type: 'chat', message: { ...toWire(saved), from: client.id } });
          if (activity) safely(activity.touchRoom(client.userId, roomId));
          return;
        }
        case 'media-state': {
          client.media = msg.media;
          broadcast(client.roomId, { type: 'media-state', id: client.id, media: msg.media }, client.id);
          return;
        }
        case 'leave': {
          leaveRoom(client);
          return;
        }
      }
    });

    ws.on('close', () => {
      leaveRoom(client);
      dropPresence(client);
    });
    ws.on('error', () => {
      leaveRoom(client);
      dropPresence(client);
    });
  });

  // Drop connections that stopped answering pings (closed laptop, lost network…).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const c = /** @type {any} */ (ws);
      if (c.__dead) continue;
      if (c.__alive === false) {
        c.__dead = true;
        ws.terminate();
        continue;
      }
      c.__alive = false;
      ws.ping();
    }
  }, options.heartbeatMs);
  wss.on('connection', (ws) => {
    const c = /** @type {any} */ (ws);
    c.__alive = true;
    ws.on('pong', () => (c.__alive = true));
  });
  wss.on('close', () => clearInterval(heartbeat));

  return {
    wss,
    notifyUser,
    isOnline,
    /** Everyone signed in with the app open right now (one entry per person, not per tab). */
    onlineUsers: () => [...presence.entries()].map(([userId, set]) => ({ userId, name: [...set][0]?.name ?? '' })),
    stats: () => ({
      rooms: rooms.size,
      participants: [...rooms.values()].reduce((n, r) => n + r.size, 0),
    }),
    /** Every active room with its participant names — for the admin dashboard. */
    activeRooms: () =>
      [...rooms.entries()].map(([roomId, members]) => ({
        roomId,
        participants: [...members.values()].map((c) => ({ userId: c.userId, name: c.name })),
      })),
    roomSize: (roomId) => rooms.get(roomId)?.size ?? 0,
    /** Names of the people in a call right now. */
    roomPeople: (roomId) => [...(rooms.get(roomId)?.values() ?? [])].map((c) => ({ userId: c.userId, name: c.name })),
    /** A message sent from the Chat tab (outside the call) reaches people in the call too. */
    broadcastChat: (roomId, saved) => broadcast(roomId, { type: 'chat', message: toWire(saved) }),
    close: () => {
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      wss.close();
    },
  };
}
