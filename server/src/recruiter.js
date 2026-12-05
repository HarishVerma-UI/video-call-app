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
//   PATCH  /api/recruiter/applications/:id      → set status on an applicant to my job

import { HttpError, readJson, sendJson } from './http.js';
import { directoryProfile, publicApplication, publicJob, publicProfile } from './db/socialStore.js';
import { publicUser } from './db/userStore.js';
import { APPLICATION_STATUSES, emptyStatusCounts, jobPatchFrom } from './jobsValidate.js';
import { isStaff, isSuperAdmin } from './auth/roles.js';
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
  const { requireUser, social, log, store, media, alertApplicant = async () => {} } = opts;
  const jobsStore = () => social?.jobs;

  async function requireStaff(req) {
    const user = await requireUser(req);
    if (!isStaff(user.role)) throw new HttpError(403, 'Talent partners only.', { code: 'forbidden' });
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
    const recentApplicants = recent.map((a) => {
      const j = jobById.get(a.jobId);
      return { ...a, job: j ? { id: j.id, title: j.title, company: j.company } : undefined };
    });
    sendJson(res, 200, {
      jobCount: list.length,
      funnel,
      jobs: list.map((j) => ({ ...publicJob(j), applicantCount: perJob.get(j.id) ?? 0 })),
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
    const { status } = await readJson(req);
    if (!APPLICATION_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status.');
    const updated = await jobsStore().setApplicationStatus(id, status);
    const VERBS = { shortlisted: 'shortlisted a candidate', interview: 'invited a candidate to interview', offer: 'made an offer', hired: 'hired a candidate', rejected: 'declined a candidate' };
    const verb = VERBS[status] ?? 'updated an application';
    if (app.status !== status) await alertApplicant(app, job, status, user);
    recordAudit({ ...actorOf(user), action: verb, category: 'jobs', target: `${app.userName || 'candidate'} · ${job.title}` });
    sendJson(res, 200, { application: publicApplication(updated) });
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
    return false;
  }

  return { handle };
}
