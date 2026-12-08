// Google Calendar + Meet for mentors. A mentor connects their Google account once
// (scope: calendar.events). When they accept a 1:1, the event goes into their Google
// Calendar with a Google Meet link and the mentee as a guest, and Google emails the
// invite. Cancelling a session cancels the event. Without a connection, sessions keep
// the huddlex video room and the .ics invite.
//
//   GET    /api/mentor/google            { configured, connected, email }          [mentor]
//   POST   /api/mentor/google/connect    → { url } to open (Google's consent page)  [mentor]
//   GET    /api/mentor/google/callback   Google redirects here → /mentor/studio?google=…
//   DELETE /api/mentor/google            disconnect (revokes the token)             [mentor]
//
// Google Cloud setup: enable the Google Calendar API, add the scope
// https://www.googleapis.com/auth/calendar.events to the OAuth consent screen, and add
// <APP_URL>/api/mentor/google/callback as an authorised redirect URI. Until Google
// verifies the app for this scope, only the consent screen's test users can connect.
import { randomBytes } from 'node:crypto';
import { HttpError, sendJson } from './http.js';
import { signToken, verifyToken } from './auth/jwt.js';

export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const keyFor = (userId) => `mentorgoogle.${userId}`;

export function createGoogleCalendar({ clientId = '', clientSecret = '', secret, settings, requireMentor, appUrl = '', trustProxy = false, fetchImpl = fetch, log = () => {} }) {
  const configured = !!(clientId && clientSecret && settings);
  const stateOpts = { secret, issuer: 'huddle', audience: 'huddle-google-calendar' };
  const tokens = new Map(); // userId → { accessToken, expiresAt }

  const baseFrom = (req) => {
    if (appUrl) return appUrl.replace(/\/+$/, '');
    const proto = (trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()) || 'http';
    return `${proto}://${req.headers.host}`;
  };
  const redirectUri = (base) => `${base}/api/mentor/google/callback`;

  async function link(userId) {
    const d = await settings?.get(keyFor(userId));
    return d?.value?.refreshToken ? d.value : null;
  }

  async function postForm(url, params) {
    const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, data };
  }

  /** A fresh access token for this mentor, or null when they aren't connected (or revoked access). */
  async function accessToken(userId) {
    const cached = tokens.get(userId);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.accessToken;
    const l = await link(userId);
    if (!l) return null;
    const { ok, data } = await postForm(TOKEN_URL, { client_id: clientId, client_secret: clientSecret, refresh_token: l.refreshToken, grant_type: 'refresh_token' });
    if (!ok || !data.access_token) {
      // invalid_grant = the mentor removed access in their Google account: forget the link.
      if (data.error === 'invalid_grant') { await settings.remove(keyFor(userId)); log(`google calendar: access revoked for ${userId}`); }
      else log(`google calendar: token refresh failed for ${userId}: ${data.error || 'unknown'}`);
      return null;
    }
    tokens.set(userId, { accessToken: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
    return data.access_token;
  }

  /**
   * Put a session in the mentor's Google Calendar with a Meet link; Google invites the mentee.
   * Returns { eventId, meetUrl, htmlLink } or null (not connected / failed: the caller keeps the huddlex room).
   */
  async function createSessionEvent(mentorId, { id, title, description, startAt, durationMin, menteeEmail, timeZone }) {
    if (!configured) return null;
    try {
      const token = await accessToken(mentorId);
      if (!token) return null;
      const start = new Date(startAt);
      const end = new Date(start.getTime() + durationMin * 60_000);
      const body = {
        summary: title,
        description,
        start: { dateTime: start.toISOString(), ...(timeZone ? { timeZone } : {}) },
        end: { dateTime: end.toISOString(), ...(timeZone ? { timeZone } : {}) },
        attendees: menteeEmail ? [{ email: menteeEmail }] : [],
        guestsCanModify: false,
        reminders: { useDefault: false, overrides: [{ method: 'email', minutes: 60 }, { method: 'popup', minutes: 10 }] },
        conferenceData: { createRequest: { requestId: `huddlex-${id}-${randomBytes(4).toString('hex')}`, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
        extendedProperties: { private: { huddlexSession: id } },
      };
      const r = await fetchImpl(`${EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`, {
        method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const ev = await r.json().catch(() => ({}));
      if (!r.ok) { log(`google calendar: create event failed (${r.status}) ${ev?.error?.message || ''}`); return null; }
      const meetUrl = ev.hangoutLink || ev.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri || null;
      return { eventId: ev.id, meetUrl, htmlLink: ev.htmlLink || null };
    } catch (e) {
      log(`google calendar: create event error ${e?.message || e}`);
      return null;
    }
  }

  /** Cancel the event (Google emails the guest). Best effort. */
  async function cancelSessionEvent(mentorId, eventId) {
    if (!configured || !eventId) return false;
    try {
      const token = await accessToken(mentorId);
      if (!token) return false;
      const r = await fetchImpl(`${EVENTS_URL}/${encodeURIComponent(eventId)}?sendUpdates=all`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
      return r.ok || r.status === 410 || r.status === 404;
    } catch (e) { log(`google calendar: cancel error ${e?.message || e}`); return false; }
  }

  /* ---------- routes ---------- */
  async function status(req, res) {
    const { user } = await requireMentor(req);
    const l = configured ? await link(user.id) : null;
    sendJson(res, 200, { configured, connected: !!l, email: l?.email ?? null, connectedAt: l?.connectedAt ?? null });
  }
  async function connect(req, res) {
    const { user } = await requireMentor(req);
    if (!configured) throw new HttpError(503, 'Google Calendar isn’t set up on this server yet.');
    const state = signToken({ sub: user.id, n: randomBytes(8).toString('base64url') }, { ...stateOpts, expiresInSec: 600 });
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri(baseFrom(req)),
      response_type: 'code',
      scope: `openid email ${CALENDAR_SCOPE}`,
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
    }).toString();
    sendJson(res, 200, { url: url.toString() });
  }
  async function callback(req, res, url) {
    const base = baseFrom(req);
    const back = (q) => { res.writeHead(302, { Location: `${base}/mentor/studio?google=${q}` }); res.end(); };
    if (!configured) return back('unavailable');
    if (url.searchParams.get('error')) return back('cancelled');
    let claims;
    try { claims = verifyToken(String(url.searchParams.get('state') || ''), stateOpts); } catch { return back('expired'); }
    const code = url.searchParams.get('code');
    if (!code) return back('failed');
    const { ok, data } = await postForm(TOKEN_URL, { client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri(base), grant_type: 'authorization_code' });
    if (!ok || !data.access_token) { log(`google calendar: code exchange failed ${data.error || ''}`); return back('failed'); }
    if (!String(data.scope || '').includes(CALENDAR_SCOPE)) return back('no-calendar');
    const prev = await link(claims.sub);
    const refreshToken = data.refresh_token || prev?.refreshToken;
    if (!refreshToken) return back('failed');
    let email = null;
    try {
      const r = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${data.access_token}` } });
      if (r.ok) email = (await r.json()).email ?? null;
    } catch { /* the email is only shown in the studio */ }
    await settings.set(keyFor(claims.sub), { refreshToken, email, connectedAt: new Date().toISOString() }, claims.sub);
    tokens.set(claims.sub, { accessToken: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 3600) * 1000 });
    log(`google calendar: connected for ${claims.sub}`);
    return back('connected');
  }
  async function disconnect(req, res) {
    const { user } = await requireMentor(req);
    const l = await link(user.id);
    if (l) {
      await fetchImpl(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(l.refreshToken)}`, { method: 'POST' }).catch(() => {});
      await settings.remove(keyFor(user.id));
    }
    tokens.delete(user.id);
    sendJson(res, 200, { ok: true, connected: false });
  }

  async function handle(req, res, path, url) {
    if (!path.startsWith('/api/mentor/google')) return false;
    const m = req.method;
    if (path === '/api/mentor/google' && m === 'GET') return (await status(req, res), true);
    if (path === '/api/mentor/google' && m === 'DELETE') return (await disconnect(req, res), true);
    if (path === '/api/mentor/google/connect' && m === 'POST') return (await connect(req, res), true);
    if (path === '/api/mentor/google/callback' && m === 'GET') return (await callback(req, res, url), true);
    return false;
  }

  return { configured, handle, createSessionEvent, cancelSessionEvent, isConnected: async (id) => configured && !!(await link(id)) };
}
