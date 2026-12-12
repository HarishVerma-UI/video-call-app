// HTTP layer: health check, a tiny REST API, and static hosting of the built web app.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createAuth } from './auth/auth.js';
import { createAdmin } from './auth/admin.js';
import { isSuperAdmin } from './auth/roles.js';
import { createMemoryActivityStore } from './db/activityStore.js';
import { createMemoryMessageStore } from './db/messageStore.js';
import { createMemoryPublicCvStore, createMemorySettingsStore, createMemorySocialStores } from './db/socialStore.js';
import { createMedia } from './media.js';
import { createSocial } from './social.js';
import { createRecruiter } from './recruiter.js';
import { createMentors } from './mentors.js';
import { createAdminCvProfiles } from './adminCvProfiles.js';
import { setAuditStore } from './audit.js';
import { HttpError, readJson, sendJson } from './http.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { createCvChat, geminiGenerate, retryable } from './cvChat.js';
import { createJobAi } from './jobAi.js';
import { createSiteSettings } from './siteSettings.js';
import { createCvAiExtract } from './cvAi.js';
import { createPdfExtractor } from './cvWorkerPool.js';
import { createPublicCv } from './publicCv.js';
import { createCareer } from './career.js';
import { createLeads } from './leads.js';
import { createSignupAlert } from './signupAlert.js';
import { createBulkMail, parseSenders } from './bulkMail.js';
import { createApplicationAlerts } from './applicationAlerts.js';
import { createStatusTemplates } from './statusTemplates.js';
import { createMailer } from './mailer.js';
import { createLogStore } from './logStore.js';
import { attachSignaling } from './signaling.js';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

// Public website pages, prerendered at build time (web/vite.config.ts → dist/landing/*.html)
// so search engines and link previews see the full page without running JavaScript.
const LANDING_PAGES = {
  '/': 'home',
  '/index.html': 'home',
  '/for-job-seekers': 'job-seekers',
  '/for-recruiters': 'recruiters',
  '/public-cv-link': 'public-cv-link',
  '/cv-builder': 'cv-builder',
  '/ats-checker': 'ats-checker',
  '/experts': 'experts',
  '/mock-interviews': 'mock-interviews',
  '/jobs': 'jobs',
  '/community': 'community',
};
// Old addresses that moved: permanent redirects (keep shared links working).
const REDIRECTS = { '/beta': '/register' };

function serveStatic(res, webDist, urlPath) {
  const indexFile = path.join(webDist, 'index.html');
  const landing = LANDING_PAGES[urlPath.replace(/(.)\/+$/, '$1')];
  if (landing) {
    // Fall back to the plain app shell if this build has no prerendered pages.
    const file = path.join(webDist, 'landing', `${landing}.html`);
    if (fs.existsSync(file)) urlPath = `/landing/${landing}.html`;
  }
  let filePath = path.join(webDist, path.normalize(urlPath));
  if (!filePath.startsWith(webDist)) filePath = indexFile;

  fs.stat(filePath, (err, st) => {
    // Unknown paths (e.g. /r/swift-comet-482) fall back to the SPA.
    const target = !err && st.isFile() ? filePath : indexFile;
    fs.readFile(target, (err2, data) => {
      if (err2) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Web app not built. Run `npm run build` (or use `npm run dev` for development).');
        return;
      }
      const ext = path.extname(target).toLowerCase();
      const immutable = target.includes(`${path.sep}assets${path.sep}`);
      res.writeHead(200, {
        'Content-Type': MIME[ext] ?? 'application/octet-stream',
        'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(data);
    });
  });
}

/**
 * Create (but don't start) the HTTP + WebSocket server.
 * @param {object} config see config.js
 * @param {{ store: object, messages?: object, activity?: object, log?: Function }} deps
 *   users, saved chat, call history (MongoDB or memory)
 */
export function createApp(
  config,
  {
    store,
    messages = createMemoryMessageStore(),
    activity = createMemoryActivityStore(),
    social = createMemorySocialStores(),
    googleFetch,
    jobAiGenerate,
    log = () => {},
    cvChatGenerate, // tests inject a fake model
    sessionReportGenerate, // tests inject a fake model for session reports
    mailer: mailerOverride, // tests inject a mailer that records what was sent
  },
) {
  const startedAt = Date.now();
  const logStore = createLogStore();
  log = logStore.wrapLog(log); // capture every log line for the /logs UI
  const chatPosts = createRateLimiter({ limit: 5, windowMs: 5000 });
  const mailer = mailerOverride ?? createMailer({ log });
  const signupAlert = createSignupAlert({ mailer, to: config.signupAlertEmails ?? [], appUrl: config.appUrl, log });
  const onRegister = async (user, profile = {}, meta = {}) => {
    await social.profiles.upsert(user.id, { ...profile, name: user.name });
    log(`social auto-profile created for ${user.id}`);
    if (!meta.byAdmin) void signupAlert(user, meta);
  };
  // Late-bound notify: signaling is created further down, alerts only fire at request time.
  // Status emails (templates: built-in → admin → partner's own); requireUser is late-bound (auth is created below).
  const statusMail = createStatusTemplates({ settings: social.settings, users: store, requireUser: (req) => auth.requireUser(req), mailer, appUrl: config.appUrl, log });
  const alertApplicant = createApplicationAlerts({ social, users: store, notify: (id, p) => notify(id, p), statusMail, log });
  const auth = createAuth({
    mailer,
    store,
    allowedOrigins: config.allowedOrigins,
    oauth: config.oauth,
    appUrl: config.appUrl,
    jwtSecret: config.jwtSecret,
    jwtExpiresInSec: config.jwtExpiresInSec,
    trustProxy: config.trustProxy,
    registerRateLimit: config.registerRateLimit,
    codeRateLimit: config.codeRateLimit,
    codeEmailRateLimit: config.codeEmailRateLimit,
    // Show the reset link on screen only outside production (override: AUTH_EXPOSE_RESET_LINK=0/1).
    exposeResetLink: process.env.AUTH_EXPOSE_RESET_LINK ? process.env.AUTH_EXPOSE_RESET_LINK === '1' : process.env.NODE_ENV !== 'production',
    onRegister,
    log,
  });
  const onlineUsers = () => (signaling ? signaling.onlineUsers() : []);
  const getStats = () => ({
    online: { count: onlineUsers().length, users: onlineUsers().slice(0, 100) },
    activeCalls: signaling ? signaling.stats() : { rooms: 0, participants: 0 },
    activeRooms: signaling ? signaling.activeRooms() : [],
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
  });
  setAuditStore(social.audit);
  const media = createMedia(config.s3 ?? {}, log);
  const admin = createAdmin({ store, requireUser: auth.requireUser, log, getStats, onRegister, social, media, alertApplicant });
  let signaling;
  // Late-bound: signaling is created below, but social only calls notify at request time.
  const notify = (userId, payload) => signaling?.notifyUser(userId, payload) ?? 0;
  const cvAiExtract = createCvAiExtract({ apiKey: config.ai?.geminiApiKey, model: config.ai?.geminiModel, fallbackModel: config.ai?.geminiFallbackModel, log });
  const pdfExtractor = createPdfExtractor({ size: config.cv?.parseWorkers, log });
  const socialApi = createSocial({ ...social, users: store, media, requireUser: auth.requireUser, peekSignupTicket: auth.peekSignupTicket, trustProxy: config.trustProxy, notify, isOnline: (id) => signaling?.isOnline(id) ?? false, log, cvAiExtract, pdfExtract: pdfExtractor.extract });
  const cvChat = createCvChat({ apiKey: config.ai?.geminiApiKey, model: config.ai?.geminiModel, fallbackModel: config.ai?.geminiFallbackModel, requireUser: auth.requireUser, settings: social.settings ?? createMemorySettingsStore(), log, generate: cvChatGenerate });
  const siteSettings = createSiteSettings({ settings: social.settings, requireUser: auth.requireUser });
  const jobAi = createJobAi({ apiKey: config.ai?.geminiApiKey, model: config.ai?.geminiModel, fallbackModel: config.ai?.geminiFallbackModel, requireUser: auth.requireUser, log, generate: jobAiGenerate ?? geminiGenerate, retryable });
  const publicCv = createPublicCv({ store: social.publicCvs ?? createMemoryPublicCvStore(), requireUser: auth.requireUser, trustProxy: config.trustProxy, log });
  const career = createCareer({ users: store, social, media, requireUser: auth.requireUser, log });
  const leads = createLeads({ settings: social.settings, requireUser: auth.requireUser, mailer, notifyTo: config.leadsEmails?.length ? config.leadsEmails : [config.adminEmail], trustProxy: config.trustProxy, log });
  const bulkMail = createBulkMail({ users: store, profiles: social.profiles, settings: social.settings, campaigns: social.mailCampaigns, requireUser: auth.requireUser, mailer, secret: config.jwtSecret, appUrl: config.appUrl, perSec: config.bulkMailPerSec ?? 5, senders: parseSenders(config.bulkMailSenders), log });
  const recruiterApi = createRecruiter({ requireUser: auth.requireUser, social, log, store, media, alertApplicant, statusMail });
  const adminCv = createAdminCvProfiles({ store, social, media, requireUser: auth.requireUser, mailer, appUrl: config.appUrl, onRegister, log });
  const mentors = createMentors({ users: store, social, media, requireUser: auth.requireUser, notify: (id, p) => notify(id, p), mailer, appUrl: config.appUrl, trustProxy: config.trustProxy, log, tickMs: config.mentorTickMs ?? 60_000, google: config.googleCalendar ?? config.oauth?.google ?? {}, secret: config.jwtSecret, googleFetch,
    ai: { apiKey: config.ai?.geminiApiKey, model: config.ai?.geminiModel, fallbackModel: config.ai?.geminiFallbackModel }, generate: sessionReportGenerate ?? geminiGenerate, retryable,
    roomSize: (roomId) => signaling?.roomSize(roomId) ?? 0, autoCompleteMs: config.sessionAutoCompleteMs, transcriptFlushMs: config.transcriptFlushMs });

  const cors = (req) => {
    const origin = req.headers.origin;
    if (!origin) return {};
    const allowed = config.allowedOrigins.includes('*') || config.allowedOrigins.includes(origin);
    return allowed ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  };

  async function route(req, res) {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors(req),
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Signup-Ticket',
        'Access-Control-Max-Age': '600',
      });
      res.end();
      return;
    }
    if (path === '/health') {
      let db = 'ok';
      try {
        await store.ping();
      } catch {
        db = 'down';
      }
      sendJson(res, db === 'ok' ? 200 : 503, {
        ok: db === 'ok',
        db,
        store: store.kind,
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        ...signaling.stats(),
      });
      return;
    }
    if (await auth.handle(req, res, path)) return;
    if (await cvChat.handle(req, res, path)) return; // before admin: owns /api/admin/ai/*
    if (await jobAi.handle(req, res, path)) return; // /api/recruiter/job-ai
    if (await siteSettings.handle(req, res, path)) return; // /api/site-settings, /api/admin/site-settings
    if (await career.handle(req, res, path)) return; // before admin: owns /api/admin/waitlist
    if (await leads.handle(req, res, path, url)) return; // before admin: owns /api/admin/enquiries
    if (await bulkMail.handle(req, res, path, url)) return; // /api/admin/bulk-mail, /api/mail/*
    if (await statusMail.handle(req, res, path)) return; // /api/(admin|recruiter)/status-templates
    if (await mentors.handle(req, res, path, url)) return; // before admin: owns /api/admin/mentor-sessions
    if (await adminCv.handle(req, res, path)) return; // before admin: /api/admin/users/from-cv
    if (await admin.handle(req, res, path, url)) return;
    if (await recruiterApi.handle(req, res, path)) return;
    if (await media.handleLocal(req, res, url)) return;
    if (await publicCv.handle(req, res, path, url)) return;
    if (await socialApi.handle(req, res, path, url)) return;

    // Server logs (admin only): GET /api/logs?since=&level=&q=&limit=
    if (path === '/api/logs' && req.method === 'GET') {
      const user = await auth.requireUser(req);
      if (!isSuperAdmin(user.role)) throw new HttpError(403, 'Super-admin access required.');
      const since = url.searchParams.has('since') ? Number(url.searchParams.get('since')) : undefined;
      const level = url.searchParams.get('level') || undefined;
      const q = url.searchParams.get('q') || undefined;
      const limit = Number(url.searchParams.get('limit') || 200) || 200;
      sendJson(res, 200, { logs: logStore.query({ since, level, q, limit }) });
      return;
    }

    // Community stats shown on the home feed (any signed-in user).
    if (path === '/api/stats' && req.method === 'GET') {
      await auth.requireUser(req);
      let totalUsers = 0;
      try {
        totalUsers = await store.count();
      } catch (err) {
        log('user count failed', err);
      }
      sendJson(res, 200, { totalUsers, online: onlineUsers().length });
      return;
    }

    // Calls tab: your recent calls, newest first.
    if (path === '/api/calls' && req.method === 'GET') {
      const user = await auth.requireUser(req);
      sendJson(res, 200, { calls: await activity.recentCalls(user.id, Number(url.searchParams.get('limit') ?? 30)) });
      return;
    }

    // Chat tab: rooms you've been in, with the last message and who's in the call now.
    if (path === '/api/chats' && req.method === 'GET') {
      const user = await auth.requireUser(req);
      const rooms = await activity.recentRooms(user.id, 40);
      const chats = await Promise.all(
        rooms.map(async (r) => {
          const { messages: last } = await messages.recent(r.roomId, { limit: 1 });
          const lastMessage = last[0] ? { userId: last[0].userId, name: last[0].name, text: last[0].text, ts: last[0].ts } : null;
          return { roomId: r.roomId, lastActiveAt: r.lastActiveAt, lastMessage, inCall: signaling.roomPeople(r.roomId) };
        }),
      );
      // Latest activity first: a new message moves a chat to the top.
      const at = (c) => Math.max(new Date(c.lastActiveAt).getTime(), c.lastMessage?.ts ?? 0);
      chats.sort((a, b) => at(b) - at(a));
      sendJson(res, 200, { chats });
      return;
    }

    // Saved chat, page by page: GET /api/rooms/:id/messages?before=<ms>&limit=<n>
    // Send from the Chat tab (outside a call): POST /api/rooms/:id/messages { text }
    const msgMatch = path.match(/^\/api\/rooms\/([a-zA-Z0-9_-]{1,64})\/messages$/);
    if (msgMatch && req.method === 'POST') {
      const user = await auth.requireUser(req);
      const roomId = msgMatch[1].toLowerCase();
      const body = await readJson(req);
      const text = typeof body.text === 'string' ? body.text.trim().slice(0, 1000) : '';
      if (!text) throw new HttpError(400, 'Write a message first.');
      const limited = chatPosts.hit(user.id);
      if (!limited.ok) throw new HttpError(429, 'You’re sending messages too fast.', { retryAfterSec: limited.retryAfterSec });
      const saved = await messages.add({ roomId, userId: user.id, name: user.name, text });
      signaling.broadcastChat(roomId, saved);
      await activity.touchRoom(user.id, roomId);
      sendJson(res, 201, { message: { id: saved.id, userId: saved.userId, from: '', name: saved.name, text: saved.text, ts: saved.ts } });
      return;
    }
    if (msgMatch && req.method === 'GET') {
      await auth.requireUser(req);
      const before = url.searchParams.has('before') ? Number(url.searchParams.get('before')) : undefined;
      if (before !== undefined && !Number.isFinite(before)) throw new HttpError(400, 'Invalid "before".');
      const limit = Number(url.searchParams.get('limit') ?? 50) || 50;
      sendJson(res, 200, await messages.recent(msgMatch[1].toLowerCase(), { before, limit }));
      return;
    }

    const roomMatch = path.match(/^\/api\/rooms\/([a-zA-Z0-9_-]{1,64})$/);
    if (roomMatch && req.method === 'GET') {
      await auth.requireUser(req);
      const roomId = roomMatch[1].toLowerCase();
      const size = signaling.roomSize(roomId);
      sendJson(res, 200, {
        roomId,
        participants: size,
        people: signaling.roomPeople(roomId).map((p) => p.name),
        maxPeers: config.maxPeersPerRoom,
        full: size >= config.maxPeersPerRoom,
      });
      return;
    }
    if (path.startsWith('/api/')) throw new HttpError(404, 'Not found');
    const moved = REDIRECTS[path.replace(/(.)\/+$/, '$1')];
    if (moved && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(301, { Location: moved, 'Cache-Control': 'public, max-age=86400' });
      res.end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    if (path === '/sitemap.xml') return void (await serveSitemap(req, res));
    serveStatic(res, config.webDist, decodeURIComponent(path));
  }

  // sitemap.xml = the build's static pages (dist/sitemap.xml) + every open job posting
  // (/jobs/<id>, public and indexable), so search engines and Google for Jobs find them.
  async function serveSitemap(req, res) {
    let xml;
    try { xml = await fs.promises.readFile(path.join(config.webDist, 'sitemap.xml'), 'utf8'); }
    catch { throw new HttpError(404, 'Not found'); }
    try {
      // APP_URL in production; otherwise the address this request came in on.
      const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
      const base = (config.appUrl || (req.headers.host ? `${proto}://${req.headers.host}` : '')).replace(/\/+$/, '');
      const open = base && social.jobs ? (await social.jobs.list({ activeOnly: true })).slice(0, 5000) : [];
      const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const urls = open.map((j) => {
        const mod = new Date(j.updatedAt || j.createdAt || Date.now());
        const last = Number.isNaN(mod.getTime()) ? '' : `<lastmod>${mod.toISOString().slice(0, 10)}</lastmod>`;
        return `  <url><loc>${esc(`${base}/jobs/${encodeURIComponent(j.id)}`)}</loc>${last}<priority>0.6</priority></url>`;
      });
      if (urls.length) xml = xml.replace('</urlset>', `${urls.join('\n')}\n</urlset>`);
    } catch (err) { log('sitemap: could not list jobs', err); }
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    res.end(xml);
  }

  const server = http.createServer((req, res) => {
    // Security headers on every response
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    for (const [k, v] of Object.entries(cors(req))) res.setHeader(k, v);
    route(req, res).catch((err) => {
      if (res.headersSent) return res.end();
      if (err instanceof HttpError) {
        const { closeConnection, ...extra } = err.extra;
        const headers = {
          ...(extra.retryAfterSec ? { 'Retry-After': String(extra.retryAfterSec) } : {}),
          ...(closeConnection ? { Connection: 'close' } : {}),
        };
        sendJson(res, err.status, { error: err.message, ...extra }, headers);
      } else {
        log('unhandled error', err);
        sendJson(res, 500, { error: 'Something went wrong on our side.' });
      }
    });
  });

  signaling = attachSignaling(server, { ...config, log, userFromToken: auth.userFromToken, messages, activity, ...mentors.callHooks });

  return {
    server,
    social, // the data stores (tests seed legacy records through them)
    mentors, // tests drive the reminder / auto-complete tick directly
    listen: (port = config.port, host = config.host) =>
      new Promise((resolve) => server.listen(port, host, () => resolve(server.address()))),
    close: () =>
      new Promise((resolve) => {
        signaling.close();
        auth.close();
        chatPosts.close();
        cvChat.close();
        publicCv.close();
        mentors.close();
        bulkMail.close();
        pdfExtractor.shutdown();
        server.close(() => resolve());
      }),
  };
}
