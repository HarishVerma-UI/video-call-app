// Recruiter talent dashboard API. Staff (recruiter or super_admin) manage the
// jobs they posted and review their applicants. Everything is scoped to jobs
// the caller owns (job.postedBy === caller), so recruiters only ever see their
// own pipeline. The super-admin platform console (/api/admin/*) covers all jobs.
//
//   GET    /api/recruiter/dashboard             → funnel + my jobs + recent applicants
//   GET    /api/recruiter/applicants           → every applicant across my jobs (paged/searchable)
//   GET    /api/recruiter/users                 → read-only directory of job seekers (no staff accounts)
//   GET    /api/recruiter/jobs                  → my jobs (+ applicant counts)
//   POST   /api/recruiter/jobs                  → create a job I own
//   PATCH  /api/recruiter/jobs/:id              → edit my job
//   DELETE /api/recruiter/jobs/:id              → delete my job
//   GET    /api/recruiter/jobs/:id/applicants   → applicants for my job
//   PATCH  /api/recruiter/applications/:id      { status, note?, notify? } → set status (emails the candidate)
//   POST   /api/recruiter/applications/:id/preview { status, note? } → the email the candidate would get
//   POST   /api/recruiter/applications/:id/viewed  → Applied → Application viewed (on opening the CV)
//   POST   /api/recruiter/talent/search         { rules, match, sort, page, limit }      [talent.search]
//   GET/POST /api/recruiter/talent/queries, DELETE …/:id  saved queries                  [talent.search]
//   GET    /api/recruiter/open-jobs?q=          internal jobs a candidate can be put forward for [talent.create]
//   POST   /api/recruiter/candidates/:userId/apply { jobIds (≤10), note? }               [talent.create]
//
// Stats on the dashboard need the "talent.stats" permission (super admins always have all).

import { HttpError, readJson, sendJson } from './http.js';
import { directoryProfile, publicApplication, publicJob, publicProfile } from './db/socialStore.js';
import { publicUser } from './db/userStore.js';
import { APPLICATION_STATUSES, emptyStatusCounts, jobPatchFrom } from './jobsValidate.js';
import { hasPermission, isStaff, isSuperAdmin, normalizeRole } from './auth/roles.js';
import { cleanRules, runTalentQuery } from './talentQuery.js';
import { randomBytes } from 'node:crypto';
import { recordAudit, actorOf } from './audit.js';

function pageParams(req, def = 25, max = 100) {
  const sp = new URL(req.url, 'http://x').searchParams;
  const page = Math.max(1, parseInt(sp.get('page'), 10) || 1);
  const limit = Math.min(Math.max(1, parseInt(sp.get('limit'), 10) || def), max);
  const search = (sp.get('search') || '').trim();
  const status = (sp.get('status') || '').trim();
  return { page, limit, search, status };
}

/** Link to the CV sent with an application; older applications fall back to the profile CV. */
export async function applicationCvUrl(a, profile, media) {
  if (!media?.viewUrl) return null;
  const key = a.cvKey || profile?.cvKey;
  if (!key) return null;
  const name = (a.cvKey ? a.cvName : profile?.cvName) || 'CV';
  return media.viewUrl(key, { download: name }).catch(() => null);
}

export function createRecruiter(opts) {
  const { requireUser, social, log, store, media, alertApplicant = async () => {}, statusMail = null } = opts;
  const settings = social?.settings;
  const jobsStore = () => social?.jobs;

  async function requireStaff(req) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.', { code: 'forbidden' });
    return user;
  }
  async function requirePermission(req, p, what) {
    const user = await requireStaff(req);
    if (!hasPermission(user, p)) throw new HttpError(403, `Ask an admin to turn on ${what} for you.`, { code: 'permission' });
    return user;
  }

  const owns = (user, job) => !!job && (job.postedBy === user.id || isSuperAdmin(user.role));
  const myJobs = (user) => (jobsStore() ? jobsStore().list({ postedBy: user.id }) : Promise.resolve([]));

  async function withProfiles(apps) {
    const profs = social.profiles ? await social.profiles.getMany(apps.map((a) => a.userId)) : [];
    const byId = new Map(profs.map((p) => [p.userId, p]));
    return Promise.all(apps.map(async (a) => {
      const p = byId.get(a.userId);
      return { ...publicApplication(a), profile: p ? publicProfile(p, { full: false }) : undefined, cvUrl: await applicationCvUrl(a, p, media) };
    }));
  }

  async function dashboard(req, res) {
    const user = await requireStaff(req);
    const empty = { jobCount: 0, funnel: { total: 0, ...emptyStatusCounts() }, jobs: [], recentApplicants: [] };
    if (!jobsStore()) return sendJson(res, 200, empty);
    const list = await myJobs(user);
    const ids = list.map((j) => j.id);
    const apps = ids.length ? await jobsStore().applicationsForJobIds(ids) : [];
    const funnel = { total: apps.length, ...emptyStatusCounts() };
    const perJob = new Map();
    for (const a of apps) {
      if (funnel[a.status] !== undefined) funnel[a.status]++;
      perJob.set(a.jobId, (perJob.get(a.jobId) ?? 0) + 1);
    }
    const jobById = new Map(list.map((j) => [j.id, j]));
    const recent = await withProfiles(apps.slice(0, 8));
    const canStats = hasPermission(user, 'talent.stats');
    // Applications per week for the last 8 weeks (oldest first), and each job's pipeline.
    const weekly = [];
    if (canStats) {
      const now = Date.now();
      for (let w = 7; w >= 0; w--) {
        const from = now - (w + 1) * 7 * 864e5;
        const to = now - w * 7 * 864e5;
        weekly.push({ weekStart: new Date(from).toISOString().slice(0, 10), count: apps.filter((a) => { const t = Date.parse(a.createdAt); return t > from && t <= to; }).length });
      }
    }
    const byJobStatus = {};
    if (canStats) for (const a of apps) { (byJobStatus[a.jobId] ??= emptyStatusCounts())[a.status] = (byJobStatus[a.jobId][a.status] ?? 0) + 1; }
    const recentApplicants = recent.map((a) => {
      const j = jobById.get(a.jobId);
      return { ...a, job: j ? { id: j.id, title: j.title, company: j.company } : undefined };
    });
    sendJson(res, 200, {
      jobCount: list.length,
      // Stats only with the permission; the job list and recent applicants always.
      funnel: canStats ? funnel : null,
      statsLocked: !canStats,
      weekly: canStats ? weekly : [],
      jobs: list.map((j) => ({ ...publicJob(j), applicantCount: perJob.get(j.id) ?? 0, ...(canStats ? { statusCounts: byJobStatus[j.id] ?? emptyStatusCounts() } : {}) })),
      recentApplicants,
    });
  }

  // GET /api/recruiter/jobs[?page=&limit=&q=]  without page → every job (older callers).
  async function listMyJobs(req, res, url) {
    const user = await requireStaff(req);
    let list = await myJobs(user);
    const needle = (url?.searchParams.get('q') ?? '').trim().toLowerCase();
    if (needle) list = list.filter((j) => `${j.title} ${j.company}`.toLowerCase().includes(needle));
    const total = list.length;
    const paged = url?.searchParams.has('page');
    const page = Math.max(1, Number(url?.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url?.searchParams.get('limit')) || 25));
    if (paged) list = list.slice((page - 1) * limit, page * limit);
    const counts = list.length ? await jobsStore().applicantCounts() : {};
    sendJson(res, 200, { jobs: list.map((j) => ({ ...publicJob(j), applicantCount: counts[j.id] ?? 0 })), total, page: paged ? page : 1, limit: paged ? limit : total });
  }


  async function createMyJob(req, res) {
    const user = await requireStaff(req);
    if (!jobsStore()) throw new HttpError(503, 'Jobs are not available.');
    const patch = jobPatchFrom(await readJson(req), { partial: false });
    const fields = {};
    if (!patch.title) fields.title = 'A title is required.';
    if (!patch.company) fields.company = 'A company is required.';
    if (Object.keys(fields).length) throw new HttpError(400, 'Please fix the highlighted fields.', { fields });
    const job = await jobsStore().create({ ...patch, postedBy: user.id, postedByName: user.name });
    log?.(`recruiter ${user.id} created job ${job.id}`);
    sendJson(res, 201, { job: publicJob(job) });
  }

  async function updateMyJob(req, res, id) {
    const user = await requireStaff(req);
    const job = await jobsStore()?.byId(id);
    if (!owns(user, job)) throw new HttpError(404, 'Job not found.');
    const patch = jobPatchFrom(await readJson(req), { partial: true });
    if (patch.title !== undefined && !patch.title) throw new HttpError(400, 'Please fix the highlighted fields.', { fields: { title: 'A title is required.' } });
    if (patch.company !== undefined && !patch.company) throw new HttpError(400, 'Please fix the highlighted fields.', { fields: { company: 'A company is required.' } });
    const updated = await jobsStore().update(id, patch);
    sendJson(res, 200, { job: publicJob(updated) });
  }

  async function deleteMyJob(req, res, id) {
    const user = await requireStaff(req);
    const job = await jobsStore()?.byId(id);
    if (!owns(user, job)) throw new HttpError(404, 'Job not found.');
    await jobsStore().remove(id);
    log?.(`recruiter ${user.id} deleted job ${id}`);
    sendJson(res, 200, { ok: true, id });
  }

  // Every applicant across all of my jobs — one searchable, paginated pipeline.
  async function allApplicants(req, res) {
    const user = await requireStaff(req);
    const { page, limit, search, status } = pageParams(req);
    const okStatus = APPLICATION_STATUSES.includes(status) ? status : undefined;
    const empty = { applicants: [], total: 0, page, limit };
    if (!jobsStore()) return sendJson(res, 200, empty);
    const list = await myJobs(user);
    if (!list.length) return sendJson(res, 200, empty);
    const jobById = new Map(list.map((j) => [j.id, j]));
    const { items, total } = await jobsStore().applicationsPage({
      jobIds: list.map((j) => j.id), page, limit, status: okStatus, search,
    });
    const enriched = await withProfiles(items);
    const applicants = enriched.map((a) => {
      const j = jobById.get(a.jobId);
      return { ...a, job: j ? { id: j.id, title: j.title, company: j.company } : undefined };
    });
    sendJson(res, 200, { applicants, total, page, limit });
  }

  // Read-only people directory — staff browse every registered member to source
  // talent. View only: no create / edit / delete of users from here.
  async function listPeople(req, res) {
    await requireStaff(req);
    const { page, limit, search } = pageParams(req, 25, 100);
    // The talent directory lists job seekers only: never other recruiters or admins,
    // whatever ?role= asks for (admins manage staff accounts in the admin console).
    const role = 'member';
    const empty = { users: [], total: 0, page, limit };
    if (!store) return sendJson(res, 200, empty);
    const skip = (page - 1) * limit;
    const [paged, total] = await Promise.all([
      store.list({ limit, skip, search, role }),
      store.count({ search, role }),
    ]);
    const profs = social?.profiles ? await social.profiles.getMany(paged.map((u) => u.id)) : [];
    const byId = new Map(profs.map((p) => [p.userId, p]));
    const users = await Promise.all(paged.map(async (u) => ({
      ...publicUser(u),
      profile: await directoryProfile(byId.get(u.id), media),
    })));
    sendJson(res, 200, { users, total, page, limit });
  }

  async function jobApplicants(req, res, id) {
    const user = await requireStaff(req);
    const job = await jobsStore()?.byId(id);
    if (!owns(user, job)) throw new HttpError(404, 'Job not found.');
    const applicants = await withProfiles(await jobsStore().applicationsForJob(id));
    sendJson(res, 200, { job: publicJob(job), applicants });
  }

  async function setStatus(req, res, id) {
    const user = await requireStaff(req);
    const app = await jobsStore()?.applicationById(id);
    if (!app) throw new HttpError(404, 'Application not found.');
    const job = await jobsStore().byId(app.jobId);
    if (!owns(user, job)) throw new HttpError(403, 'Not your job.', { code: 'forbidden' });
    const { status, note, notify } = await readJson(req, 16 * 1024);
    if (!APPLICATION_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status.');
    const updated = await jobsStore().setApplicationStatus(id, status);
    const VERBS = { viewed: 'viewed an application', shortlisted: 'shortlisted a candidate', interview: 'invited a candidate to interview', on_hold: 'put a candidate on hold', offer: 'made an offer', hired: 'selected a candidate', rejected: 'declined a candidate' };
    const verb = VERBS[status] ?? 'updated an application';
    if (app.status !== status) await alertApplicant(app, job, status, user, { note: typeof note === 'string' ? note : '', notify: notify !== false });
    recordAudit({ ...actorOf(user), action: verb, category: 'jobs', target: `${app.userName || 'candidate'} · ${job.title}` });
    sendJson(res, 200, { application: publicApplication(updated) });
  }

  // ── status email preview, auto "viewed" ───────────────────────────────────
  async function ownedApplication(req, id) {
    const user = await requireStaff(req);
    const app = await jobsStore()?.applicationById(id);
    if (!app) throw new HttpError(404, 'Application not found.');
    const job = await jobsStore().byId(app.jobId);
    if (!owns(user, job)) throw new HttpError(403, 'Not your job.', { code: 'forbidden' });
    return { user, app, job };
  }
  async function preview(req, res, id) {
    const { user, app, job } = await ownedApplication(req, id);
    const { status, note } = await readJson(req, 16 * 1024);
    if (!APPLICATION_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status.');
    const m = statusMail ? await statusMail.compose({ app, job, status, note: typeof note === 'string' ? note : '', actor: user }) : null;
    sendJson(res, 200, { email: m ? { to: m.to, subject: m.subject, text: m.text, enabled: m.enabled, source: m.source } : null });
  }
  async function markViewed(req, res, id) {
    const { user, app, job } = await ownedApplication(req, id);
    if (app.status !== 'applied') return sendJson(res, 200, { application: publicApplication(app), changed: false });
    const updated = await jobsStore().setApplicationStatus(id, 'viewed');
    await alertApplicant(app, job, 'viewed', user);
    sendJson(res, 200, { application: publicApplication(updated), changed: true });
  }

  // ── query builder (talent.search) ──────────────────────────────────────────
  async function members() {
    const users = (await store.list({ limit: 20_000, role: 'member' })).filter((u) => normalizeRole(u.role) === 'member');
    const profs = social?.profiles ? await social.profiles.getMany(users.map((u) => u.id)) : [];
    const byId = new Map(profs.map((p) => [p.userId, p]));
    return users.map((u) => ({ user: u, profile: byId.get(u.id) ?? null }));
  }
  async function talentSearch(req, res) {
    const user = await requirePermission(req, 'talent.search', 'the query builder');
    const b = await readJson(req, 32 * 1024);
    const page = Math.max(1, Number(b.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(b.limit) || 50));
    const rules = cleanRules(b.rules);
    let all = await members();
    if (rules.some((r) => r.field === 'app_status') && jobsStore()) {
      const ids = (await myJobs(user)).map((j) => j.id);
      const apps = ids.length ? await jobsStore().applicationsForJobIds(ids) : [];
      const byUser = new Map();
      for (const a of apps) (byUser.get(a.userId) ?? byUser.set(a.userId, []).get(a.userId)).push(a);
      all = all.map((c) => ({ ...c, apps: byUser.get(c.user.id) ?? [] }));
    }
    const found = runTalentQuery(all, { rules, match: b.match === 'any' ? 'any' : 'all', sort: ['newest', 'experience'].includes(b.sort) ? b.sort : 'readiness' });
    const slice = found.slice((page - 1) * limit, page * limit);
    const users = await Promise.all(slice.map(async (c) => ({ ...publicUser(c.user), readiness: c.readiness, years: c.years, profile: await directoryProfile(c.profile, media) })));
    sendJson(res, 200, { users, total: found.length, page, limit });
  }
  const qKey = (uid, id = '') => `talent.query.${uid}.${id}`;
  async function listQueries(req, res) {
    const user = await requirePermission(req, 'talent.search', 'the query builder');
    const rows = settings ? (await settings.list(qKey(user.id))).map((d) => d.value).filter(Boolean) : [];
    rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    sendJson(res, 200, { queries: rows });
  }
  async function saveQuery(req, res) {
    const user = await requirePermission(req, 'talent.search', 'the query builder');
    if (!settings) throw new HttpError(503, 'Saving isn’t available right now.');
    const b = await readJson(req, 32 * 1024);
    const name = String(b.name ?? '').trim().slice(0, 80);
    const rules = cleanRules(b.rules);
    if (name.length < 2) throw new HttpError(400, 'Give the query a name.', { fields: { name: 'Give the query a name.' } });
    if (!rules.length) throw new HttpError(400, 'Add at least one rule.');
    const existing = settings ? (await settings.list(qKey(user.id))).length : 0;
    if (existing >= 30) throw new HttpError(400, 'You can keep up to 30 saved queries. Delete one first.');
    const q = { id: randomBytes(6).toString('hex'), name, rules, match: b.match === 'any' ? 'any' : 'all', sort: String(b.sort ?? 'readiness'), at: new Date().toISOString() };
    await settings.set(qKey(user.id, q.id), q, user.id);
    sendJson(res, 201, { query: q });
  }
  async function deleteQuery(req, res, id) {
    const user = await requirePermission(req, 'talent.search', 'the query builder');
    await settings?.remove(qKey(user.id, id));
    sendJson(res, 200, { ok: true });
  }

  // ── put a candidate forward (talent.create) ────────────────────────────────
  async function openJobs(req, res, url) {
    await requirePermission(req, 'talent.create', 'creating candidates');
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const jobs = (await jobsStore()?.list({ activeOnly: true })) ?? [];
    const internal = jobs.filter((j) => !j.applyUrl && j.active !== false && (!q || `${j.title} ${j.company}`.toLowerCase().includes(q)));
    sendJson(res, 200, { jobs: internal.slice(0, 50).map(publicJob), total: internal.length });
  }
  async function applyFor(req, res, userId) {
    const user = await requirePermission(req, 'talent.create', 'creating candidates');
    const cand = await store.findById(userId);
    if (!cand || normalizeRole(cand.role) !== 'member') throw new HttpError(404, 'Candidate not found.');
    const b = await readJson(req, 16 * 1024);
    const ids = [...new Set((Array.isArray(b.jobIds) ? b.jobIds : []).map(String))];
    if (!ids.length) throw new HttpError(400, 'Pick at least one job.');
    if (ids.length > 10) throw new HttpError(400, 'Pick up to 10 jobs at a time.');
    const note = String(b.note ?? '').trim().slice(0, 1000);
    const profile = await social.profiles?.get?.(userId);
    const applied = [];
    const skipped = [];
    for (const id of ids) {
      const job = await jobsStore()?.byId(id);
      if (!job || job.active === false) { skipped.push({ id, reason: 'closed' }); continue; }
      if (job.applyUrl) { skipped.push({ id, reason: 'external', title: job.title }); continue; }
      if (await jobsStore().hasApplied(id, userId)) { skipped.push({ id, reason: 'already', title: job.title }); continue; }
      const app = await jobsStore().apply({
        jobId: id, userId, userName: profile?.name || cand.name, note,
        ...(profile?.cvKey ? { cvKey: profile.cvKey, cvName: profile.cvName || 'CV' } : {}),
        addedBy: { id: user.id, name: user.name },
      });
      applied.push({ id, title: job.title, applicationId: app.id });
      await alertApplicant(app, job, 'applied', user);
    }
    recordAudit({ ...actorOf(user), action: 'put a candidate forward', category: 'jobs', target: `${cand.name} → ${applied.map((a) => a.title).join(', ') || 'no jobs'}` });
    sendJson(res, 200, { applied, skipped });
  }

  async function handle(req, res, pathname) {
    if (!pathname.startsWith('/api/recruiter/')) return false;
    const m = req.method;
    let mm;
    if (pathname === '/api/recruiter/dashboard' && m === 'GET') return (await dashboard(req, res), true);
    if (pathname === '/api/recruiter/applicants' && m === 'GET') return (await allApplicants(req, res), true);
    if (pathname === '/api/recruiter/users' && m === 'GET') return (await listPeople(req, res), true);
    if (pathname === '/api/recruiter/jobs' && m === 'GET') return (await listMyJobs(req, res, new URL(req.url, 'http://x')), true);
    if (pathname === '/api/recruiter/jobs' && m === 'POST') return (await createMyJob(req, res), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/jobs\/([^/]+)\/applicants$/)) && m === 'GET') return (await jobApplicants(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/jobs\/([^/]+)$/)) && m === 'PATCH') return (await updateMyJob(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/jobs\/([^/]+)$/)) && m === 'DELETE') return (await deleteMyJob(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/applications\/([^/]+)$/)) && m === 'PATCH') return (await setStatus(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/applications\/([^/]+)\/preview$/)) && m === 'POST') return (await preview(req, res, decodeURIComponent(mm[1])), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/applications\/([^/]+)\/viewed$/)) && m === 'POST') return (await markViewed(req, res, decodeURIComponent(mm[1])), true);
    if (pathname === '/api/recruiter/talent/search' && m === 'POST') return (await talentSearch(req, res), true);
    if (pathname === '/api/recruiter/talent/queries' && m === 'GET') return (await listQueries(req, res), true);
    if (pathname === '/api/recruiter/talent/queries' && m === 'POST') return (await saveQuery(req, res), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/talent\/queries\/([a-f0-9]{12})$/)) && m === 'DELETE') return (await deleteQuery(req, res, mm[1]), true);
    if (pathname === '/api/recruiter/open-jobs' && m === 'GET') return (await openJobs(req, res, new URL(req.url, 'http://x')), true);
    if ((mm = pathname.match(/^\/api\/recruiter\/candidates\/([a-f0-9]{24})\/apply$/)) && m === 'POST') return (await applyFor(req, res, mm[1]), true);
    return false;
  }

  return { handle };
}
