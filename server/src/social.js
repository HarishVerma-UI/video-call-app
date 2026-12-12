// REST API for the social / mentorship features: profiles, media upload URLs,
// connections (with partial-profile visibility), posts & feed, and direct
// messages. All routes require a signed-in user.

import { createHash } from 'node:crypto';
import { HttpError, clientIp, readJson, readMultipart, readRaw, sendJson } from './http.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { isSuperAdmin } from './auth/roles.js';
import { recordAudit, actorOf } from './audit.js';
import { parseCv } from './cv.js';
import { MediaError, isOwnedMediaKey, validateUploadBuffer } from './media.js';
import { readSiteFeatures } from './siteSettings.js';
import { publicAd, publicApplication, publicJob, publicNotification, publicPost, publicProfile } from './db/socialStore.js';

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const arr = (v, maxItems, maxLen) => (Array.isArray(v) ? v.slice(0, maxItems).map((x) => str(x, maxLen)).filter(Boolean) : []);
const safeFilename = (value) => str(value, 200).replace(/[\\/\0-\x1f\x7f"]/g, '_');

/** Most open jobs one /api/jobs call returns (newest first). */
const JOBS_CAP = 1000;
/** Public site: open jobs per page, and how many one Quick Apply can send to. */
const PUBLIC_JOBS_PAGE = 20;
export const QUICK_APPLY_MAX_JOBS = 10;
const QUICK_APPLY_TYPES = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const EMAIL_RX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** A guest applicant's stable id from their email (same email → same applicant, no duplicates). */
export const guestIdFor = (email) => createHash('sha256').update(`guest:${email.toLowerCase()}`).digest('hex').slice(0, 24);

export function profileCompletionScore(profile) {
  if (!profile) return 0;
  let score = 0;
  if (str(profile.headline, 200)) score += 15;
  if (str(profile.bio, 2000)) score += 15;
  if (str(profile.location, 120)) score += 10;
  const skills = new Set((profile.skills ?? []).map((skill) => str(skill, 40).toLowerCase()).filter(Boolean)).size;
  score += Math.min(20, skills * 7);
  if (profile.experience?.some((item) => str(item?.title, 120) || str(item?.company, 120))) score += 20;
  if (profile.education?.some((item) => str(item?.school, 120) || str(item?.degree, 120))) score += 10;
  if (profile.cvKey) score += 10;
  return Math.min(100, score);
}

function missingProfileItems(profile) {
  return [
    ...(str(profile?.headline, 200) ? [] : ['Headline']),
    ...(str(profile?.bio, 2000) ? [] : ['Bio']),
    ...(str(profile?.location, 120) ? [] : ['Location']),
    ...(new Set((profile?.skills ?? []).map((skill) => str(skill, 40).toLowerCase()).filter(Boolean)).size >= 3 ? [] : ['Skills (add 3 or more)']),
    ...(profile?.experience?.some((item) => str(item?.title, 120) || str(item?.company, 120)) ? [] : ['Experience']),
    ...(profile?.education?.some((item) => str(item?.school, 120) || str(item?.degree, 120)) ? [] : ['Education']),
    ...(profile?.cvKey ? [] : ['CV / Resume']),
  ];
}

function auditProfileSnapshot(profile) {
  return {
    headline: profile?.headline ?? '',
    bio: profile?.bio ?? '',
    location: profile?.location ?? '',
    skills: profile?.skills ?? [],
    focusAreas: profile?.focusAreas ?? [],
    experience: profile?.experience ?? [],
    education: profile?.education ?? [],
    mentor: !!profile?.mentor,
    mentee: !!profile?.mentee,
    openToReferrals: !!profile?.openToReferrals,
    mobile: profile?.mobile ? '[set]' : '',
    expectedSalary: profile?.expectedSalary ? '[set]' : '',
    hasPhoto: !!profile?.photoKey,
    hasCv: !!profile?.cvKey,
    cvName: profile?.cvName ?? '',
  };
}

/** Normalise the experience / education arrays from the client. */
function entries(v, keys, maxItems = 20) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, maxItems).map((e) => {
    const o = {};
    for (const [k, len] of Object.entries(keys)) o[k] = str(e?.[k], len);
    return o;
  });
}

/**
 * @param {{ profiles, connections, posts, dms, media, requireUser, log? }} deps
 */
export function createSocial(deps) {
  const { profiles, connections, posts, dms, media, requireUser, users, ads, notifications, jobs, settings = null, cvAiExtract = null, pdfExtract = null, peekSignupTicket = null, trustProxy = false } = deps;
  // CV parsing is CPU-heavy (pdf.js) and can call paid AI — throttle it per user.
  const cvParseLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
  // Quick Apply from the public site (no account): a few per visitor and per email.
  const quickApplyIpLimiter = createRateLimiter({ limit: 20, windowMs: 10 * 60_000 });
  const quickApplyEmailLimiter = createRateLimiter({ limit: 4, windowMs: 10 * 60_000 });
  // Push a live notification to a user (no-op until signaling is attached).
  const notify = deps.notify ?? (() => 0);
  // Is this person signed in with the app open right now? (no-op until signaling is attached)
  const isOnline = deps.isOnline ?? (() => false);

  async function emitNotification(recipientId, { kind, actor, postId, roomId, text }) {
    if (!notifications || !recipientId || recipientId === actor.id) return;
    try {
      const n = await notifications.add({ userId: recipientId, kind, actorId: actor.id, actorName: actor.name, postId, roomId, text });
      notify(recipientId, { type: 'notification', notification: publicNotification(n), unread: await notifications.unreadCount(recipientId) });
    } catch (err) {
      log('notification failed', err);
    }
  }
  const log = deps.log ?? (() => {});

  // Some accounts (e.g. the seeded admin) are created directly in the user store
  // and never got a social profile. Make sure a real account has one so other
  // members can find it, connect, and message it.
  async function ensureProfile(userId) {
    const existing = await profiles.get(userId);
    if (existing) return existing;
    const u = users ? await users.findById(userId) : null;
    if (!u) return null;
    return profiles.upsert(userId, { name: u.name });
  }

  // --- visibility helpers ---
  async function connState(me, target) {
    if (me === target) return 'self';
    const c = await connections.between(me, target);
    if (!c) return 'none';
    if (c.status === 'accepted') return 'connected';
    return c.requester === me ? 'pending_outgoing' : 'pending_incoming';
  }
  const canSeeFull = (state) => state === 'self' || state === 'connected';

  async function profileOut(p, { full, publicDetails = false, state }) {
    const out = publicProfile(p, { full, details: publicDetails });
    out.connection = state;
    out.photoUrl = p?.photoKey ? await media.viewUrl(p.photoKey) : null;
    if (full && p?.userId && users) {
      const account = await users.findById(p.userId);
      out.email = account?.email ?? '';
    }
    if (full && p?.cvKey) out.cvUrl = await media.viewUrl(p.cvKey, { download: safeFilename(p.cvName || 'cv') });
    // The owner gets their own file key, so "Undo" after a CV upload can restore the previous file.
    if (state === 'self' && p?.cvKey) out.cvKey = p.cvKey;
    return out;
  }
  async function postOut(p, me) {
    const out = publicPost(p, { likedBy: me });
    out.imageUrl = p.imageKey ? await media.viewUrl(p.imageKey) : null;
    out.authorPhotoUrl = p.authorPhotoKey ? await media.viewUrl(p.authorPhotoKey) : null;
    return out;
  }
  async function adOut(a) {
    const out = publicAd(a);
    out.imageUrl = a.imageKey ? await media.viewUrl(a.imageKey) : null;
    return out;
  }

  // --- ads (admin-managed promos shown in the feed sidebar) ---
  async function listAds(req, res) {
    await requireUser(req);
    if (!ads) return sendJson(res, 200, { ads: [] });
    const list = await ads.list({ activeOnly: true });
    sendJson(res, 200, { ads: await Promise.all(list.map(adOut)) });
  }

  // --- jobs & careers ---
  // Fit score from how many of the job's skills the viewer lists on their profile.
  function scoreJob(job, userSkills) {
    const us = new Set((userSkills ?? []).map((s) => String(s).toLowerCase()));
    const js = job.skills ?? [];
    const matched = js.filter((s) => us.has(String(s).toLowerCase()));
    let matchScore;
    if (!js.length) matchScore = 55;
    else if (!matched.length) matchScore = 25;
    else matchScore = Math.min(99, Math.round((matched.length / js.length) * 100));
    return { matchScore, matchedSkills: matched };
  }

  async function listJobs(req, res, url) {
    const me = await requireUser(req);
    if (!jobs) return sendJson(res, 200, { jobs: [], total: 0 });
    const f = {
      activeOnly: true,
      q: (url.searchParams.get('q') ?? '').trim(),
      category: url.searchParams.get('category') ?? '',
      country: url.searchParams.get('country') ?? '',
      type: url.searchParams.get('type') ?? '',
      experience: url.searchParams.get('experience') ?? '',
      remote: url.searchParams.get('remote') === '1',
    };
    // Newest first, capped: the page filters and ranks these in the browser and shows them 20 at a time.
    const cap = Math.min(JOBS_CAP, Math.max(1, Number(url.searchParams.get('limit')) || JOBS_CAP));
    const [list, myProf, myApps] = await Promise.all([jobs.list({ ...f, limit: cap }), profiles.get(me.id), jobs.applicationsForUser(me.id)]);
    const applied = new Set(myApps.map((a) => a.jobId));
    const skills = myProf?.skills ?? [];
    const out = list.map((j) => ({ ...publicJob(j), ...scoreJob(j, skills), appliedByMe: applied.has(j.id) }));
    sendJson(res, 200, { jobs: out, total: out.length, capped: out.length >= cap });
  }

  async function getJob(req, res, id) {
    const me = await requireUser(req);
    if (!jobs) throw new HttpError(404, 'Job not found.');
    const job = await jobs.byId(id);
    if (!job || job.active === false) throw new HttpError(404, 'Job not found.');
    const [myProf, applied] = await Promise.all([profiles.get(me.id), jobs.hasApplied(id, me.id)]);
    sendJson(res, 200, { job: { ...publicJob(job), ...scoreJob(job, myProf?.skills ?? []), appliedByMe: applied } });
  }

  // Public, no-auth view of a single job so a shared link works for anyone. No
  // personalised fields (match score, appliedByMe) — those need an account.
  // Public, no-auth list of open jobs for the /jobs page (newest first, capped). Same
  // public fields as a shared job link, without the poster's account details.
  async function listPublicJobs(req, res, url) {
    const page = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
    const limit = Math.min(60, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || PUBLIC_JOBS_PAGE));
    if (!jobs) return sendJson(res, 200, { jobs: [], total: 0, page, limit, hasMore: false });
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 80);
    const remote = url.searchParams.get('remote') === '1';
    const all = await jobs.list({ activeOnly: true, q, remote, limit: JOBS_CAP });
    const slice = all.slice((page - 1) * limit, page * limit);
    const counts = jobs.applicantCounts ? await jobs.applicantCounts().catch(() => ({})) : {};
    const out = slice.map((j) => {
      const { postedBy: _p, postedByName: _n, ...rest } = publicJob(j);
      return { ...rest, applicants: counts[j.id] ?? 0 };
    });
    sendJson(res, 200, { jobs: out, total: all.length, page, limit, hasMore: page * limit < all.length });
  }

  /**
   * Quick Apply from the public site, no account needed: one CV file (PDF/DOC/DOCX, 5 MB)
   * plus name, email and phone, sent to up to 10 jobs at once (multipart/form-data:
   * cv, name, email, phone, consent, jobId or jobIds — repeated or a JSON array).
   * Recruiters see these with the applicant's contact details and the CV link.
   * Jobs that apply on the company's own site come back in `external` instead.
   */
  async function quickApply(req, res) {
    if (!jobs) throw new HttpError(503, 'Jobs are not available.');
    const ip = clientIp(req, trustProxy);
    const byIp = quickApplyIpLimiter.hit(ip);
    if (!byIp.ok) throw new HttpError(429, 'Too many applications in a row. Wait a few minutes and try again.', { retryAfterSec: byIp.retryAfterSec });
    const { fields, files } = await readMultipart(req, 6 * 1024 * 1024);
    const one = (k) => (Array.isArray(fields[k]) ? fields[k][0] : fields[k]) ?? '';
    const name = str(one('name'), 120);
    const email = str(one('email'), 200).toLowerCase();
    const phone = str(one('phone'), 40);
    const errs = {};
    if (name.length < 2) errs.name = 'Enter your name.';
    if (!EMAIL_RX.test(email)) errs.email = 'Enter a valid email.';
    if (phone && !/^[+()\d\s.-]{6,40}$/.test(phone)) errs.phone = 'Enter a valid phone number.';
    if (one('consent') !== 'true') errs.consent = 'Agree to share your CV with these employers.';
    let ids = [].concat(fields.jobIds ?? [], fields.jobId ?? []).flatMap((v) => {
      const t = String(v).trim();
      if (t.startsWith('[')) { try { return JSON.parse(t); } catch { return []; } }
      return t ? [t] : [];
    }).map((v) => String(v).slice(0, 64));
    ids = [...new Set(ids)];
    if (!ids.length) errs.jobIds = 'Pick at least one job.';
    if (ids.length > QUICK_APPLY_MAX_JOBS) errs.jobIds = `Pick up to ${QUICK_APPLY_MAX_JOBS} jobs at a time.`;
    const file = files.find((f) => f.field === 'cv');
    const ext = (file?.filename.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    const contentType = QUICK_APPLY_TYPES[ext];
    if (!file || !file.data.length) errs.cv = 'Attach your CV.';
    else if (!contentType) errs.cv = 'Upload a PDF, DOC or DOCX file.';
    else if (file.data.length > 5 * 1024 * 1024) errs.cv = 'Your CV must be 5 MB or smaller.';
    if (Object.keys(errs).length) throw new HttpError(400, Object.values(errs)[0], { fields: errs });
    const byEmail = quickApplyEmailLimiter.hit(email);
    if (!byEmail.ok) throw new HttpError(429, 'Too many applications from this email. Wait a few minutes and try again.', { retryAfterSec: byEmail.retryAfterSec });

    const found = await Promise.all(ids.map((id) => jobs.byId(id).catch(() => null)));
    const open = found.filter((j) => j && j.active !== false);
    const external = open.filter((j) => j.applyUrl).map((j) => ({ jobId: j.id, title: j.title, company: j.company, applyUrl: j.applyUrl }));
    const targets = open.filter((j) => !j.applyUrl);
    const missing = ids.filter((id) => !open.some((j) => j.id === id));
    if (!targets.length) {
      sendJson(res, 200, { applied: [], external, missing });
      return;
    }

    const gid = guestIdFor(email);
    let cvKey;
    try {
      cvKey = await media.putFile({ userId: gid, kind: 'cv', contentType, data: file.data });
    } catch (err) {
      if (err instanceof MediaError) throw new HttpError(err.status, err.message, { fields: { cv: err.message } });
      throw err;
    }
    const cvName = safeFilename(file.filename) || `CV.${ext}`;
    const guest = { email, phone };
    const applied = [];
    for (const job of targets) {
      await jobs.apply({ jobId: job.id, userId: `guest:${gid}`, userName: name, note: '', cvKey, cvName, guest });
      applied.push(job.id);
    }
    log(`quick apply guest:${gid} -> ${applied.join(',')}`);
    recordAudit({ actorId: null, actorName: `${name} (guest)`, action: 'quick-applied to jobs', category: 'jobs', target: targets.map((j) => `${j.title} · ${j.company}`).join('; ').slice(0, 300) });
    sendJson(res, 201, { applied, external, missing });
  }

  async function getPublicJob(req, res, id) {
    if (!jobs) throw new HttpError(404, 'Job not found.');
    const job = await jobs.byId(id);
    if (!job || job.active === false) throw new HttpError(404, 'Job not found.');
    sendJson(res, 200, { job: publicJob(job) });
  }

  async function applyJob(req, res, id) {
    const me = await requireUser(req);
    if (!jobs) throw new HttpError(503, 'Jobs are not available.');
    const job = await jobs.byId(id);
    if (!job || job.active === false) throw new HttpError(404, 'Job not found.');
    const profile = await profiles.get(me.id);
    const completion = profileCompletionScore(profile);
    if (completion < 70) {
      throw new HttpError(403, `Your profile is ${completion}% complete. Reach 70% to apply.`, {
        completion,
        requiredCompletion: 70,
        missingItems: missingProfileItems(profile),
      });
    }
    const body = await readJson(req);
    // `coverNote` is the new name; `note` still works.
    const note = str(body.coverNote ?? body.note, 2000);
    // One application per person and job (jobs on other sites can be marked again).
    if (!job.applyUrl && await jobs.hasApplied(id, me.id)) {
      const mine = (await jobs.applicationsForUser(me.id)).find((a) => a.jobId === id);
      throw new HttpError(409, 'You already applied to this job.', { code: 'already-applied', application: publicApplication(mine) });
    }
    // Which CV goes with it:
    //   tempCvId    a CV uploaded for this job (POST /api/cv/analyze-for-job), or
    //   cvKey       a CV rendered and uploaded by the applicant (older clients), or
    //   useDefaultCv the CV on their profile (copied onto the application, so a later
    //                CV change never alters what this employer received).
    // Without any, recruiters see the profile CV.
    let cvKey;
    let cvName;
    const picked = typeof body.tempCvId === 'string' && body.tempCvId ? body.tempCvId : typeof body.cvKey === 'string' && body.cvKey ? body.cvKey : '';
    // Categories an admin set to direct apply: the profile CV only, nothing else.
    const direct = !job.applyUrl && (await readSiteFeatures(settings)).directApply.includes(job.category);
    if (direct && picked) throw new HttpError(400, 'This job takes your profile CV. Apply without choosing another CV.', { code: 'profile-cv-only' });
    if (direct && !profile?.cvKey) throw new HttpError(400, 'Add a CV to your profile first, then apply.', { code: 'no-default-cv' });
    if (picked) {
      cvKey = picked.slice(0, 300);
      if (!isOwnedMediaKey('cv', me.id, cvKey) || !(await media.hasFile(cvKey))) {
        throw new HttpError(400, 'The CV for this application is invalid or unavailable. Pick it again.');
      }
      cvName = safeFilename(body.cvName || body.fileName || 'CV.pdf');
    } else if (body.useDefaultCv === true || direct) {
      if (!profile?.cvKey) throw new HttpError(400, 'Add a CV to your profile first, then apply.', { code: 'no-default-cv' });
      cvKey = profile.cvKey;
      cvName = profile.cvName || 'CV';
    }
    const score = Number(body.atsScore);
    const atsScore = body.atsScore !== undefined && body.atsScore !== null && Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : undefined;
    const application = await jobs.apply({ jobId: id, userId: me.id, userName: me.name, note, cvKey, cvName, atsScore });
    // "Save as my new default profile CV": the uploaded file becomes the profile CV.
    let defaultCv;
    if (body.setAsDefault === true && picked && cvKey !== profile?.cvKey) {
      const saved = await profiles.upsert(me.id, { cvKey, cvName, cvUpdatedAt: new Date() });
      defaultCv = { cvName: saved.cvName ?? cvName, cvUpdatedAt: saved.cvUpdatedAt instanceof Date ? saved.cvUpdatedAt.toISOString() : saved.cvUpdatedAt ?? null };
    }
    log(`job application ${me.id} -> ${id}`);
    recordAudit({ ...actorOf(me), action: 'applied to a job', category: 'jobs', target: `${job.title} · ${job.company}` });
    sendJson(res, 201, { application: publicApplication(application), ...(defaultCv ? { defaultCv } : {}) });
  }

  /**
   * POST /api/cv/analyze-for-job  (multipart: file, jobId)
   * Stores a CV uploaded for one job (PDF/DOC/DOCX, 5 MB) as the applicant's own file and
   * reads it. Returns the file id to apply with, a preview link, and what the CV says
   * (skills, headline, summary, experience); the app scores it against the job with the
   * same rule as the job cards, so both always show the same number.
   */
  async function analyzeCvForJob(req, res) {
    const me = await requireUser(req);
    if (!jobs) throw new HttpError(503, 'Jobs are not available.');
    const limited = cvParseLimiter.hit(me.id);
    if (!limited.ok) throw new HttpError(429, 'Too many CV uploads in a row. Wait a minute and try again.', { retryAfterSec: limited.retryAfterSec });
    const { fields, files } = await readMultipart(req, 6 * 1024 * 1024);
    const one = (k) => (Array.isArray(fields[k]) ? fields[k][0] : fields[k]) ?? '';
    const jobId = str(one('jobId'), 64);
    const job = jobId ? await jobs.byId(jobId).catch(() => null) : null;
    if (!job || job.active === false) throw new HttpError(404, 'Job not found.');
    if (!job.applyUrl && (await readSiteFeatures(settings)).directApply.includes(job.category)) {
      throw new HttpError(400, 'This job takes your profile CV. Apply without choosing another CV.', { code: 'profile-cv-only' });
    }
    const file = files.find((f) => f.field === 'file' || f.field === 'cv');
    const ext = (file?.filename.match(/\.([a-z0-9]+)$/i)?.[1] ?? '').toLowerCase();
    const contentType = QUICK_APPLY_TYPES[ext];
    if (!file || !file.data.length) throw new HttpError(400, 'Choose a CV file.', { fields: { file: 'Choose a CV file.' } });
    if (!contentType) throw new HttpError(400, 'Upload a PDF or Word (.docx) file.', { fields: { file: 'Upload a PDF or Word file.' } });
    if (file.data.length > 5 * 1024 * 1024) throw new HttpError(400, 'Your CV must be 5 MB or smaller.', { fields: { file: 'Max 5 MB.' } });
    let key;
    try {
      key = await media.putFile({ userId: me.id, kind: 'cv', contentType, data: file.data });
    } catch (err) {
      if (err instanceof MediaError) throw new HttpError(err.status, err.message, { fields: { file: err.message } });
      throw err;
    }
    let parsed;
    try {
      parsed = await parseCv(file.data, contentType, { aiExtract: cvAiExtract, pdfExtract });
    } catch (err) {
      log('cv analyze failed', err);
      parsed = { name: '', email: '', phone: '', location: '', headline: '', summary: '', skills: [], experience: [], education: [], category: '', lowConfidence: true };
    }
    const fileName = safeFilename(file.filename) || `CV.${ext}`;
    sendJson(res, 200, {
      tempCvId: key,
      fileName,
      contentType,
      previewUrl: await media.viewUrl(key).catch(() => null),
      parsed,
    });
  }

  async function myApplications(req, res) {
    const me = await requireUser(req);
    if (!jobs) return sendJson(res, 200, { applications: [] });
    const apps = await jobs.applicationsForUser(me.id);
    const out = await Promise.all(
      apps.map(async (a) => {
        const job = await jobs.byId(a.jobId);
        return { ...publicApplication(a), job: job ? publicJob(job) : undefined };
      }),
    );
    sendJson(res, 200, { applications: out });
  }

  // --- profiles ---
  async function myProfile(req, res) {
    const user = await requireUser(req);
    const p = (await profiles.get(user.id)) ?? { userId: user.id, name: user.name };
    sendJson(res, 200, { profile: await profileOut(p, { full: true, state: 'self' }) });
  }

  // Parse an uploaded CV (raw bytes in the body) into profile fields for review.
  async function parseCvHandler(req, res) {
    // During sign-up (before the account exists) a verified-email ticket stands in for the token.
    const ticket = req.headers['x-signup-ticket'];
    const pending = !req.headers.authorization && ticket && peekSignupTicket ? peekSignupTicket(String(ticket)) : null;
    if (ticket && !req.headers.authorization && !pending) throw new HttpError(401, 'Your email check has expired. Send a new code.', { code: 'ticket-invalid' });
    const caller = pending ? `ticket:${pending.key}` : (await requireUser(req)).id;
    const limited = cvParseLimiter.hit(caller);
    if (!limited.ok) throw new HttpError(429, 'Too many CV uploads in a row. Wait a minute and try again.', { retryAfterSec: limited.retryAfterSec });
    const buf = await readRaw(req);
    const contentType = req.headers['content-type'] ?? '';
    try {
      validateUploadBuffer('cv', contentType, buf);
    } catch (err) {
      if (err instanceof MediaError) throw new HttpError(err.status, err.message);
      throw err;
    }
    let parsed;
    try {
      parsed = await parseCv(buf, contentType, { aiExtract: cvAiExtract, pdfExtract });
    } catch (err) {
      log('cv parse failed', err);
      parsed = { name: '', email: '', phone: '', location: '', headline: '', summary: '', skills: [], experience: [], education: [], category: '', lowConfidence: true };
    }
    sendJson(res, 200, { parsed });
  }

  async function saveProfile(req, res) {
    const user = await requireUser(req);
    const b = await readJson(req);
    const before = await profiles.get(user.id);
    // Only fields present in the request change; anything left out keeps its
    // saved value (so e.g. a CV-only save can never blank the rest of the profile).
    const has = (k) => Object.hasOwn(b, k);
    const patch = { name: user.name }; // keep display name in sync with the account
    if (has('headline')) patch.headline = str(b.headline, 200);
    if (has('bio')) patch.bio = str(b.bio, 2000);
    if (has('location')) patch.location = str(b.location, 120);
    if (has('mobile')) patch.mobile = str(b.mobile, 40);
    if (has('expectedSalary')) patch.expectedSalary = str(b.expectedSalary, 120);
    if (has('skills')) patch.skills = arr(b.skills, 40, 40);
    if (has('focusAreas')) patch.focusAreas = arr(b.focusAreas, 20, 40);
    if (has('mentor')) patch.mentor = !!b.mentor;
    if (has('mentee')) patch.mentee = !!b.mentee;
    if (has('openToReferrals')) patch.openToReferrals = !!b.openToReferrals;
    if (has('experience')) patch.experience = entries(b.experience, { title: 120, company: 120, start: 20, end: 20, description: 1000 });
    if (has('education')) patch.education = entries(b.education, { school: 120, degree: 120, year: 20 });
    for (const [field, kind] of [['photoKey', 'photo'], ['cvKey', 'cv']]) {
      if (typeof b[field] !== 'string') continue;
      const key = b[field].slice(0, 300);
      if (key && (!isOwnedMediaKey(kind, user.id, key) || !(await media.hasFile(key)))) {
        throw new HttpError(400, `The ${kind === 'cv' ? 'CV' : 'photo'} upload is invalid or unavailable. Upload it again.`);
      }
      patch[field] = key;
      if (field === 'cvKey') {
        patch.cvName = safeFilename(b.cvName);
        if (key !== before?.cvKey) patch.cvUpdatedAt = new Date();
      }
    }
    const saved = await profiles.upsert(user.id, patch);
    recordAudit({
      ...actorOf(user),
      action: 'updated profile',
      category: 'content',
      target: user.name,
      meta: JSON.stringify({ before: auditProfileSnapshot(before), after: auditProfileSnapshot(saved) }),
    });
    log(`social profile saved ${user.id}`);
    sendJson(res, 200, { profile: await profileOut(saved, { full: true, state: 'self' }) });
  }

  async function viewProfile(req, res, userId) {
    const me = await requireUser(req);
    const p = await ensureProfile(userId);
    if (!p) throw new HttpError(404, 'No profile yet.');
    const state = await connState(me.id, userId);
    const [profile, userPosts] = await Promise.all([
      profileOut(p, { full: canSeeFull(state), publicDetails: true, state }),
      posts.feed([userId], { limit: 10 }),
    ]);
    const [mine, theirs] = await Promise.all([
      connections.listFor(me.id, 'accepted'),
      connections.listFor(userId, 'accepted'),
    ]);
    const myPeerIds = new Set(mine.map((c) => c.users.find((id) => id !== me.id)).filter(Boolean));
    profile.mutualConnections = theirs.reduce(
      (count, c) => count + (c.users.some((id) => id !== userId && myPeerIds.has(id)) ? 1 : 0),
      0,
    );
    sendJson(res, 200, { profile, posts: await Promise.all(userPosts.map((x) => postOut(x, me.id))) });
  }

  async function people(req, res, url) {
    const me = await requireUser(req);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const skip = (page - 1) * limit;
    const { items: found, total } = await profiles.search({ q: url.searchParams.get('q') ?? '', role: url.searchParams.get('role') ?? '', exclude: me.id, limit, skip });

    // Exclude users who already have a pending connection request with the current user
    const withState = await Promise.all(
      found.map(async (p) => {
        const state = await connState(me.id, p.userId);
        return { profile: p, state };
      }),
    );
    const filtered = withState.filter(({ state }) => state !== 'pending_outgoing' && state !== 'pending_incoming');
    const out = await Promise.all(
      filtered.map(({ profile: p, state }) => profileOut(p, { full: false, state })),
    );
    sendJson(res, 200, { people: out, page, limit, total });
  }

  // --- media ---
  async function uploadUrl(req, res) {
    const user = await requireUser(req);
    const b = await readJson(req);
    const kind = b.kind;
    if (!['photo', 'cv', 'post'].includes(kind)) throw new HttpError(400, 'Unknown upload type.');
    try {
      const out = await media.presignUpload({ userId: user.id, kind, contentType: str(b.contentType, 120) });
      sendJson(res, 200, out);
    } catch (err) {
      if (err instanceof MediaError) throw new HttpError(err.status, err.message);
      throw err;
    }
  }

  // --- connections ---
  async function requestConn(req, res, target) {
    const me = await requireUser(req);
    if (me.id === target) throw new HttpError(400, 'You can’t connect with yourself.');
    if (!(await ensureProfile(target))) throw new HttpError(404, 'No such person.');
    const existing = await connections.between(me.id, target);
    if (existing?.status === 'accepted') throw new HttpError(409, 'You’re already connected.');
    if (existing?.status === 'pending' && existing.requester !== me.id) {
      // They already asked you — accept instead of a second request.
      await connections.accept(me.id, target);
      recordAudit({
        ...actorOf(me),
        action: 'accepted a connection request',
        category: 'content',
        target,
        meta: JSON.stringify({ before: 'pending', after: 'accepted' }),
      });
      sendJson(res, 200, { status: 'connected' });
      return;
    }
    await connections.request(me.id, target);
    recordAudit({
      ...actorOf(me),
      action: 'requested a connection',
      category: 'content',
      target,
      meta: JSON.stringify({ before: 'none', after: 'pending_outgoing' }),
    });
    log(`social connect request ${me.id} -> ${target}`);
    sendJson(res, 200, { status: 'pending_outgoing' });
  }

  async function respondConn(req, res, target, accept) {
    const me = await requireUser(req);
    const c = await connections.between(me.id, target);
    // Already handled (e.g. accepted in another tab): 409 so the app can tell it apart from "no request".
    if (c && c.status === 'accepted') throw new HttpError(409, 'You are already connected.', { code: 'already-connected' });
    if (!c || c.status !== 'pending' || c.requester === me.id) throw new HttpError(404, 'No pending request from this person.', { code: 'no-request' });
    if (accept) {
      await connections.accept(me.id, target);
      recordAudit({
        ...actorOf(me),
        action: 'accepted a connection',
        category: 'content',
        target,
        meta: JSON.stringify({ before: 'pending_incoming', after: 'connected' }),
      });
      sendJson(res, 200, { status: 'connected' });
    } else {
      await connections.remove(me.id, target);
      recordAudit({
        ...actorOf(me),
        action: 'declined a connection',
        category: 'content',
        target,
        meta: JSON.stringify({ before: 'pending_incoming', after: 'none' }),
      });
      sendJson(res, 200, { status: 'none' });
    }
  }

  async function removeConn(req, res, target) {
    const me = await requireUser(req);
    const existing = await connections.between(me.id, target);
    await connections.remove(me.id, target);
    if (existing) {
      recordAudit({
        ...actorOf(me),
        action: 'removed a connection',
        category: 'content',
        target,
        meta: JSON.stringify({ before: existing.status, after: 'none' }),
      });
    }
    sendJson(res, 200, { status: 'none' });
  }

  // GET /api/connections?page=&limit=&q=&filter=mentors|mentees
  // Search and filters run over all of my connections; only the page is fully built
  // (photo links etc.). Counts (total, mentors, online) are for all connections.
  async function listConnections(req, res, url) {
    const me = await requireUser(req);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const needle = (url.searchParams.get('q') ?? '').trim().toLowerCase().slice(0, 80);
    const filter = url.searchParams.get('filter') ?? '';
    const accepted = await connections.listFor(me.id, 'accepted');
    const ids = accepted.map((c) => c.users.find((u) => u !== me.id));
    const all = await profiles.getMany(ids);
    const online = all.filter((p) => isOnline(p.userId)).length;
    const mentors = all.filter((p) => p.mentor).length;
    const matched = all.filter((p) => {
      if (filter === 'mentors' && !p.mentor) return false;
      if (filter === 'mentees' && !p.mentee) return false;
      if (!needle) return true;
      return [p.name, p.headline, p.location, ...(p.skills ?? []), ...(p.focusAreas ?? [])].join(' ').toLowerCase().includes(needle);
    });
    // Online first, then by name, so the green dots are at the top.
    matched.sort((x, y) => isOnline(y.userId) - isOnline(x.userId) || (x.name ?? '').localeCompare(y.name ?? ''));
    const paged = matched.slice((page - 1) * limit, page * limit);
    const out = await Promise.all(paged.map(async (p) => ({ ...(await profileOut(p, { full: true, state: 'connected' })), online: isOnline(p.userId) })));
    sendJson(res, 200, { connections: out, page, limit, total: all.length, matched: matched.length, mentors, online });
  }


  async function listRequests(req, res) {
    const me = await requireUser(req);
    const all = await connections.listFor(me.id, 'pending');
    const incoming = all.filter((c) => c.requester !== me.id);
    const ids = incoming.map((c) => c.requester);
    const profs = await profiles.getMany(ids);
    sendJson(res, 200, { requests: await Promise.all(profs.map((p) => profileOut(p, { full: false, state: 'pending_incoming' }))) });
  }

  // --- posts & feed ---
  async function createPost(req, res) {
    const user = await requireUser(req);
    const b = await readJson(req);
    const text = str(b.text, 5000);
    if (text.length > 5000) throw new HttpError(400, 'Post text must be 5000 characters or fewer.');
    const imageKey = typeof b.imageKey === 'string' ? b.imageKey.slice(0, 300) : null;
    if (!text && !imageKey) throw new HttpError(400, 'Write something or add a photo.');
    const myProf = await profiles.get(user.id);
    const post = await posts.create({ authorId: user.id, authorName: user.name, authorPhotoKey: myProf?.photoKey ?? null, text, imageKey });
    recordAudit({ ...actorOf(user), action: 'created a post', category: 'content', target: text ? text.slice(0, 60) : 'a photo' });
    sendJson(res, 201, { post: await postOut(post, user.id) });
  }

  async function feed(req, res, url) {
    const me = await requireUser(req);
    const before = url.searchParams.has('before') ? Number(url.searchParams.get('before')) : undefined;
    const list = await posts.feed(null, { before, limit: 20 });
    sendJson(res, 200, { posts: await Promise.all(list.map((p) => postOut(p, me.id))) });
  }

  async function likePost(req, res, id) {
    const me = await requireUser(req);
    const post = await posts.toggleLike(id, me.id);
    if (!post) throw new HttpError(404, 'Post not found.');
    // Only notify on a new like (not an un-like), and never for liking your own post.
    if ((post.likes ?? []).includes(me.id)) {
      void emitNotification(post.authorId, { kind: 'like', actor: me, postId: post.id, text: post.text?.slice(0, 80) ?? '' });
    }
    sendJson(res, 200, { post: await postOut(post, me.id) });
  }

  async function commentPost(req, res, id) {
    const me = await requireUser(req);
    const text = str((await readJson(req)).text, 2000);
    if (!text) throw new HttpError(400, 'Write a comment first.');
    const post = await posts.addComment(id, { userId: me.id, name: me.name, text });
    if (!post) throw new HttpError(404, 'Post not found.');
    void emitNotification(post.authorId, { kind: 'comment', actor: me, postId: post.id, text: text.slice(0, 80) });
    sendJson(res, 200, { post: await postOut(post, me.id) });
  }

  async function listNotifications(req, res) {
    const me = await requireUser(req);
    if (!notifications) return sendJson(res, 200, { notifications: [], unread: 0 });
    const [list, unread] = await Promise.all([notifications.list(me.id, { limit: 30 }), notifications.unreadCount(me.id)]);
    sendJson(res, 200, { notifications: list.map(publicNotification), unread });
  }

  async function readNotifications(req, res) {
    const me = await requireUser(req);
    if (notifications) await notifications.markAllRead(me.id);
    sendJson(res, 200, { ok: true });
  }

  async function deletePost(req, res, id) {
    const me = await requireUser(req);
    const post = await posts.byId(id);
    if (!post) throw new HttpError(404, 'Post not found.');
    if (post.authorId !== me.id && !isSuperAdmin(me.role)) throw new HttpError(403, 'You can only delete your own posts.');
    await posts.remove(id);
    if (post.imageKey) media.deleteFile(post.imageKey).catch(() => {});
    sendJson(res, 200, { ok: true });
  }

  async function editPost(req, res, id) {
    const me = await requireUser(req);
    const post = await posts.byId(id);
    if (!post) throw new HttpError(404, 'Post not found.');
    if (post.authorId !== me.id) throw new HttpError(403, 'You can only edit your own posts.');
    const b = await readJson(req);
    const text = str(b.text, 5000);
    if (!text) throw new HttpError(400, 'Post text cannot be empty.');
    const updated = await posts.update(id, { text });
    if (!updated) throw new HttpError(404, 'Post not found.');
    sendJson(res, 200, { post: await postOut(updated, me.id) });
  }

  async function deleteComment(req, res, postId, commentId) {
    const me = await requireUser(req);
    const post = await posts.byId(postId);
    if (!post) throw new HttpError(404, 'Post not found.');
    const comment = post.comments.find((c) => c.id === commentId);
    if (!comment) throw new HttpError(404, 'Comment not found.');
    if (comment.userId !== me.id && post.authorId !== me.id && !isSuperAdmin(me.role)) {
      throw new HttpError(403, 'You can only delete your own comments or comments on your posts.');
    }
    const updated = await posts.removeComment(postId, commentId);
    sendJson(res, 200, { post: await postOut(updated, me.id) });
  }

  async function searchPosts(req, res, url) {
    const me = await requireUser(req);
    const q = (url.searchParams.get('q') ?? '').trim();
    if (!q) throw new HttpError(400, 'Search query is required.');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const before = url.searchParams.has('before') ? Number(url.searchParams.get('before')) : undefined;
    const list = await posts.searchText(q, { before, limit });
    sendJson(res, 200, { posts: await Promise.all(list.map((p) => postOut(p, me.id))), page, limit });
  }

  // --- direct messages (connected users only) ---
  async function dmThread(req, res, other, url) {
    const me = await requireUser(req);
    if (!(await connections.areConnected(me.id, other))) throw new HttpError(403, 'You can only message your connections.');
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const before = url.searchParams.has('before') ? Number(url.searchParams.get('before')) : undefined;
    const msgs = await dms.thread(me.id, other, { before, limit });
    sendJson(res, 200, { messages: msgs, page, limit });
  }

  async function dmSend(req, res, other) {
    const me = await requireUser(req);
    if (!(await connections.areConnected(me.id, other))) throw new HttpError(403, 'You can only message your connections.');
    const text = str((await readJson(req)).text, 5000);
    if (!text) throw new HttpError(400, 'Write a message first.');
    const m = await dms.send({ from: me.id, fromName: me.name, to: other, text });
    sendJson(res, 201, { message: m });
  }

  // Start a call with a connection: drop a "call" message (with the room) into the
  // DM thread and push a live notification, so they know even if they missed the ring.
  async function startCall(req, res, other) {
    const me = await requireUser(req);
    if (me.id === other) throw new HttpError(400, 'You can’t call yourself.');
    if (!(await connections.areConnected(me.id, other))) throw new HttpError(403, 'You can only call your connections.');
    const roomId = str((await readJson(req)).roomId, 64);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(roomId)) throw new HttpError(400, 'Invalid room.');
    const message = await dms.send({ from: me.id, fromName: me.name, to: other, text: '📞 Started a video call', roomId });
    void emitNotification(other, { kind: 'call', actor: me, roomId, text: '' });
    sendJson(res, 201, { ok: true, message });
  }

  async function conversations(req, res) {
    const me = await requireUser(req);
    const convs = await dms.conversations(me.id);
    const profs = await profiles.getMany(convs.map((c) => c.other));
    const byId = new Map(profs.map((p) => [p.userId, p]));
    const out = await Promise.all(
      convs.map(async (c) => ({
        other: c.other,
        profile: byId.get(c.other) ? await profileOut(byId.get(c.other), { full: false, state: 'connected' }) : { userId: c.other, name: 'Member' },
        last: c.last,
      })),
    );
    sendJson(res, 200, { conversations: out });
  }

  // --- router ---
  async function handle(req, res, pathname, url) {
    if (!pathname.startsWith('/api/')) return false;
    const m = req.method;

    if (pathname === '/api/profile/me' && m === 'GET') return (await myProfile(req, res), true);
    if (pathname === '/api/profile/cv/parse' && m === 'POST') return (await parseCvHandler(req, res), true);
    if (pathname === '/api/profile' && m === 'PUT') return (await saveProfile(req, res), true);
    if (pathname === '/api/people' && m === 'GET') return (await people(req, res, url), true);
    if (pathname === '/api/media/upload-url' && m === 'POST') return (await uploadUrl(req, res), true);
    if (pathname === '/api/connections' && m === 'GET') return (await listConnections(req, res, url), true);
    if (pathname === '/api/connections/requests' && m === 'GET') return (await listRequests(req, res), true);
    if (pathname === '/api/posts' && m === 'POST') return (await createPost(req, res), true);
    if (pathname === '/api/posts/search' && m === 'GET') return (await searchPosts(req, res, url), true);
    if (pathname === '/api/feed' && m === 'GET') return (await feed(req, res, url), true);
    if (pathname === '/api/ads' && m === 'GET') return (await listAds(req, res), true);
    if (pathname === '/api/notifications' && m === 'GET') return (await listNotifications(req, res), true);
    if (pathname === '/api/notifications/read' && m === 'POST') return (await readNotifications(req, res), true);
    if (pathname === '/api/dm' && m === 'GET') return (await conversations(req, res), true);
    if (pathname === '/api/jobs' && m === 'GET') return (await listJobs(req, res, url), true);
    if (pathname === '/api/applications' && m === 'GET') return (await myApplications(req, res), true);

    let mm;
    if ((mm = pathname.match(/^\/api\/profile\/([^/]+)$/)) && m === 'GET') return (await viewProfile(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/connections\/([^/]+)\/request$/)) && m === 'POST') return (await requestConn(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/connections\/([^/]+)\/accept$/)) && m === 'POST') return (await respondConn(req, res, decodeURIComponent(mm[1]), true), true);
    if ((mm = pathname.match(/^\/api\/connections\/([^/]+)\/decline$/)) && m === 'POST') return (await respondConn(req, res, decodeURIComponent(mm[1]), false), true);
    if ((mm = pathname.match(/^\/api\/connections\/([^/]+)$/)) && m === 'DELETE') return (await removeConn(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/posts\/([^/]+)\/like$/)) && m === 'POST') return (await likePost(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/posts\/([^/]+)\/comments$/)) && m === 'POST') return (await commentPost(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/posts\/([^/]+)\/comments\/([^/]+)$/)) && m === 'DELETE') return (await deleteComment(req, res, decodeURIComponent(mm[1]), decodeURIComponent(mm[2])), true);
    if ((mm = pathname.match(/^\/api\/posts\/([^/]+)$/)) && m === 'PATCH') return (await editPost(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/posts\/([^/]+)$/)) && m === 'DELETE') return (await deletePost(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/dm\/([^/]+)$/)) && m === 'GET') return (await dmThread(req, res, decodeURIComponent(mm[1]), url), true);
    if ((mm = pathname.match(/^\/api\/dm\/([^/]+)$/)) && m === 'POST') return (await dmSend(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/call\/([^/]+)\/invite$/)) && m === 'POST') return (await startCall(req, res, decodeURIComponent(mm[1])), true);
    if (pathname === '/api/public/jobs' && m === 'GET') return (await listPublicJobs(req, res, url), true);
    if (pathname === '/api/public/quick-apply' && m === 'POST') return (await quickApply(req, res), true);
    if ((mm = pathname.match(/^\/api\/public\/jobs\/([^/]+)$/)) && m === 'GET') return (await getPublicJob(req, res, decodeURIComponent(mm[1])), true);
    if (pathname === '/api/cv/analyze-for-job' && m === 'POST') return (await analyzeCvForJob(req, res), true);
    if ((mm = pathname.match(/^\/api\/jobs\/([^/]+)\/apply$/)) && m === 'POST') return (await applyJob(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/jobs\/([^/]+)$/)) && m === 'GET') return (await getJob(req, res, decodeURIComponent(mm[1])), true);

    return false;
  }

  return { handle };
}
