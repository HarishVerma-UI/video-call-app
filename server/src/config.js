import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * Load server/.env if it exists. Real environment variables always win, so
 * production platforms that inject env vars are unaffected.
 */
function loadDotEnv(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = value;
  }
}
if (process.env.NODE_ENV !== 'test') loadDotEnv(path.resolve(here, '../.env'));

const isProd = process.env.NODE_ENV === 'production';

/** "7d", "12h", "30m" or plain seconds → seconds. */
function parseDuration(v, fallbackSec) {
  if (!v) return fallbackSec;
  const m = String(v).trim().match(/^(\d+)\s*([smhd]?)$/);
  if (!m) return fallbackSec;
  const n = Number(m[1]);
  return n * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
}

const DEV_SECRET = 'dev-only-insecure-secret-change-me-0123456789';
const DEFAULT_ADMIN_PASSWORD = 'admin';

export const config = {
  isProd,
  port: Number(process.env.PORT ?? 3001),
  host: process.env.HOST ?? '0.0.0.0',
  /** Max people per room. Mesh calls get heavy past ~10; an SFU lifts this later. */
  maxPeersPerRoom: Number(process.env.MAX_PEERS ?? 10),
  /** Built web app to serve in production (`npm run build -w web`). */
  webDist: process.env.WEB_DIST ?? path.resolve(here, '../../web/dist'),
  /** Comma-separated list of allowed browser origins, or "*". */
  allowedOrigins: (process.env.ALLOWED_ORIGINS ?? '*').split(',').map((s) => s.trim()),
  /** Set when running behind a reverse proxy so rate limits see the real client IP. */
  trustProxy: process.env.TRUST_PROXY === 'true',
  heartbeatMs: Number(process.env.HEARTBEAT_MS ?? 30000),
  maxPayloadBytes: 64 * 1024,

  // --- database ---
  /** e.g. mongodb://localhost:27017 or a MongoDB Atlas mongodb+srv:// URI. */
  mongoUri: process.env.MONGODB_URI || '',
  mongoDb: process.env.MONGODB_DB ?? 'huddle',

  /** How long saved call chat is kept. */
  chatRetentionDays: Number(process.env.CHAT_RETENTION_DAYS ?? 30),
  /** Messages sent to someone when they join a room. */
  chatHistoryOnJoin: 50,

  // --- calls: STUN / TURN ---
  /** Public STUN servers (comma-separated). */
  stunUrls: (process.env.STUN_URLS ?? 'stun:stun.l.google.com:19302').split(',').map((s) => s.trim()).filter(Boolean),
  /** Your TURN server, e.g. turn:huddle.duckdns.org:3478?transport=udp,turn:huddle.duckdns.org:3478?transport=tcp */
  turnUrls: (process.env.TURN_URLS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Shared with coturn's static-auth-secret. */
  turnSecret: process.env.TURN_SECRET ?? '',
  /** How long TURN credentials last (they're renewed on every join or reconnect). */
  turnTtlSec: Number(process.env.TURN_TTL_SEC ?? 12 * 3600),

  // --- admin dashboard ---
  /** Seeded admin account. Defaults to admin/admin for a quick start — CHANGE THESE in production. */
  bulkMailSenders: process.env.BULK_MAIL_SENDERS ?? '',
  bulkMailPerSec: Math.max(0.2, Number(process.env.BULK_MAIL_PER_SEC) || 5),
  adminEmail: (process.env.ADMIN_EMAIL ?? 'admin').trim().toLowerCase(),
  adminPassword: process.env.ADMIN_PASSWORD ?? DEFAULT_ADMIN_PASSWORD,
  adminName: process.env.ADMIN_NAME ?? 'Administrator',
  /** Who gets an email for each Request Talent enquiry (comma-separated). Falls back to ADMIN_EMAIL if that is an address. */
  // Who gets an email when someone creates an account (comma-separated). Empty: nobody.
  signupAlertEmails: (process.env.SIGNUP_ALERT_EMAILS ?? '').split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter((s) => s.includes('@')),
  leadsEmails: (process.env.LEADS_EMAIL ?? '').split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean),

  // --- social login (OAuth) ---
  /** Public base URL used to build OAuth redirect URIs, e.g. https://harish007.duckdns.org.
   *  Leave empty to derive it from each request (host + proto). */
  appUrl: (process.env.APP_URL ?? '').replace(/\/+$/, ''),
  oauth: {
    google: { clientId: process.env.GOOGLE_CLIENT_ID ?? '', clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '' },
    github: { clientId: process.env.GITHUB_CLIENT_ID ?? '', clientSecret: process.env.GITHUB_CLIENT_SECRET ?? '' },
    facebook: { clientId: process.env.FACEBOOK_CLIENT_ID ?? '', clientSecret: process.env.FACEBOOK_CLIENT_SECRET ?? '' },
  },

  // --- Google Calendar + Meet for mentor sessions. Its own Google client, so Meet
  // works while "Sign in with Google" stays off. Falls back to the sign-in client.
  googleCalendar: {
    clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '',
  },

  // --- AI (Gemini) for the CV builder chat. Key stays server-side. ---
  ai: {
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    // Fast, low-cost model for structured CV JSON; the fallback is tried once if it's overloaded.
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    geminiFallbackModel: process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.1-flash-lite',
  },

  // --- media uploads (S3) ---
  s3: {
    region: process.env.AWS_REGION || process.env.S3_REGION || '',
    bucket: process.env.S3_BUCKET || '',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    // Where uploaded files (photos, CVs, post images) are stored on disk and
    // served from statically. Used whenever S3 is not configured — in both dev
    // and production — so uploads work out of the box. Override with LOCAL_MEDIA_DIR.
    localDirectory: process.env.LOCAL_MEDIA_DIR || path.resolve(here, '../uploads'),
    /** Public base URL for publicly-readable objects (photos, post images). Defaults to the standard bucket URL. */
    publicBaseUrl: (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
  },

  // --- CV parsing ---
  cv: {
    /** Worker threads for PDF text extraction (keeps parsing off the event loop). 0 = parse in-thread. */
    parseWorkers: Number(process.env.CV_PARSE_WORKERS ?? 2),
  },

  // --- auth ---
  jwtSecret: process.env.JWT_SECRET || (isProd ? '' : DEV_SECRET),
  jwtExpiresInSec: parseDuration(process.env.JWT_EXPIRES_IN, 7 * 86400),
  usingDevSecret: !process.env.JWT_SECRET,
};

/** Fail fast on settings that would be unsafe in production. */
export function checkConfig(c = config) {
  const problems = [];
  if (c.isProd && !c.mongoUri) problems.push('MONGODB_URI is required in production.');
  if (!c.jwtSecret || c.jwtSecret.length < 32) problems.push('JWT_SECRET must be set to at least 32 random characters.');
  if (c.isProd && c.jwtSecret === DEV_SECRET) problems.push('JWT_SECRET must not be the development default.');
  if (c.isProd && c.adminPassword === DEFAULT_ADMIN_PASSWORD) problems.push('ADMIN_PASSWORD must be changed from the default "admin" in production.');
  else if (c.isProd && String(c.adminPassword ?? '').length < 10) problems.push('ADMIN_PASSWORD must be at least 10 characters in production.');
  if (c.turnUrls.length && c.turnSecret.length < 32) problems.push('TURN_SECRET must be at least 32 random characters when TURN_URLS is set.');
  return problems;
}
