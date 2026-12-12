// Jobs board: admin-managed listings, match score from profile skills,
// applications, and applicant review.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

let t;
let admin;
before(async () => {
  t = await startTestApp();
  admin = await registerUser(t.base, 'Admin User');
  await t.store.setRole(admin.user.id, 'admin');
});
after(() => t.app.close());

async function makeJob(overrides = {}) {
  const res = await api(
    t.base,
    'POST',
    '/api/admin/jobs',
    {
      title: 'Senior Angular Developer',
      company: 'Huddle Labs',
      category: 'tech',
      country: 'India',
      type: 'full-time',
      experience: 'senior',
      salaryMin: 2000000,
      salaryMax: 3500000,
      salaryCurrency: 'INR',
      remote: true,
      description: 'Build the web app.',
      requirements: ['5+ years', 'TypeScript'],
      skills: ['Angular', 'TypeScript', 'RxJS'],
      ...overrides,
    },
    admin.token,
  );
  return res;
}

test('admin routes reject non-admins', async () => {
  const u = await registerUser(t.base, 'Nobody');
  assert.equal((await api(t.base, 'GET', '/api/admin/jobs', null, u.token)).status, 403);
  assert.equal((await api(t.base, 'POST', '/api/admin/jobs', { title: 'x', company: 'y' }, u.token)).status, 403);
});

test('admin creates a job; validation requires a title and company', async () => {
  const ok = await makeJob();
  assert.equal(ok.status, 201);
  assert.ok(ok.body.job.id);
  assert.equal(ok.body.job.category, 'tech');

  const bad = await api(t.base, 'POST', '/api/admin/jobs', { title: '', company: '' }, admin.token);
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.title);
  assert.ok(bad.body.fields.company);
});

test('a member sees active jobs with a per-profile match score', async () => {
  await makeJob({ title: 'Match Role', skills: ['Angular', 'TypeScript', 'Go'] });
  const u = await registerUser(t.base, 'Skilled Member');
  await api(t.base, 'PUT', '/api/profile', { skills: ['Angular', 'TypeScript'] }, u.token);

  const res = await api(t.base, 'GET', '/api/jobs?q=Match Role', null, u.token);
  assert.equal(res.status, 200);
  const job = res.body.jobs.find((j) => j.title === 'Match Role');
  assert.ok(job, 'job is listed');
  assert.equal(job.matchScore, 67); // 2 of 3 skills
  assert.deepEqual(job.matchedSkills.sort(), ['Angular', 'TypeScript']);
  assert.equal(job.appliedByMe, false);
});

test('filters narrow the list by category', async () => {
  await makeJob({ title: 'Ops Lead', category: 'non-tech', skills: [] });
  const u = await registerUser(t.base, 'Filterer');
  const tech = await api(t.base, 'GET', '/api/jobs?category=tech', null, u.token);
  assert.ok(tech.body.jobs.every((j) => j.category === 'tech'));
  const nonTech = await api(t.base, 'GET', '/api/jobs?category=non-tech', null, u.token);
  assert.ok(nonTech.body.jobs.some((j) => j.title === 'Ops Lead'));
  assert.ok(nonTech.body.jobs.every((j) => j.category === 'non-tech'));
});

test('a member applies, sees it in My Applications, and re-applying is refused', async () => {
  const created = await makeJob({ title: 'Apply Here' });
  const jobId = created.body.job.id;
  const u = await registerUser(t.base, 'Applicant One');
  await completeProfile(t.base, u.token);

  const applied = await api(t.base, 'POST', `/api/jobs/${jobId}/apply`, { note: 'Keen to join!' }, u.token);
  assert.equal(applied.status, 201);
  assert.equal(applied.body.application.status, 'applied');
  assert.equal(applied.body.application.note, 'Keen to join!');

  // re-applying is refused (409) and does not create a duplicate
  const again = await api(t.base, 'POST', `/api/jobs/${jobId}/apply`, { note: 'Updated note' }, u.token);
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'already-applied');

  const mine = await api(t.base, 'GET', '/api/applications', null, u.token);
  assert.equal(mine.status, 200);
  const rows = mine.body.applications.filter((a) => a.jobId === jobId);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].job.title, 'Apply Here');

  // the single job now reports appliedByMe
  const one = await api(t.base, 'GET', `/api/jobs/${jobId}`, null, u.token);
  assert.equal(one.body.job.appliedByMe, true);
});

test('a member below 70% profile completion cannot apply and is told what is missing', async () => {
  const created = await makeJob({ title: 'Gated Role' });
  const u = await registerUser(t.base, 'Incomplete Applicant');
  const res = await api(t.base, 'POST', `/api/jobs/${created.body.job.id}/apply`, {}, u.token);
  assert.equal(res.status, 403);
  assert.equal(res.body.requiredCompletion, 70);
  assert.ok(res.body.completion < 70);
  assert.ok(res.body.missingItems.includes('Headline'));
});

test('admin reviews applicants and updates status; counts reflect applications', async () => {
  const created = await makeJob({ title: 'Reviewed Role' });
  const jobId = created.body.job.id;
  const u = await registerUser(t.base, 'Candidate X');
  await completeProfile(t.base, u.token, { headline: 'Angular lead' });
  await api(t.base, 'POST', `/api/jobs/${jobId}/apply`, { note: 'hi' }, u.token);

  const adminJobs = await api(t.base, 'GET', '/api/admin/jobs', null, admin.token);
  const row = adminJobs.body.jobs.find((j) => j.id === jobId);
  assert.equal(row.applicantCount, 1);

  const applicants = await api(t.base, 'GET', `/api/admin/jobs/${jobId}/applicants`, null, admin.token);
  assert.equal(applicants.status, 200);
  assert.equal(applicants.body.applicants.length, 1);
  const appId = applicants.body.applicants[0].id;
  assert.equal(applicants.body.applicants[0].profile.name, 'Candidate X');

  const shortlisted = await api(t.base, 'PATCH', `/api/admin/applications/${appId}`, { status: 'shortlisted' }, admin.token);
  assert.equal(shortlisted.status, 200);
  assert.equal(shortlisted.body.application.status, 'shortlisted');

  const bad = await api(t.base, 'PATCH', `/api/admin/applications/${appId}`, { status: 'nonsense' }, admin.token);
  assert.equal(bad.status, 400);
});

test('an inactive job is hidden from members but visible to admin', async () => {
  const created = await makeJob({ title: 'Hidden Role', active: false });
  const jobId = created.body.job.id;
  const u = await registerUser(t.base, 'Seeker');
  assert.ok(!(await api(t.base, 'GET', '/api/jobs', null, u.token)).body.jobs.some((j) => j.id === jobId));
  assert.equal((await api(t.base, 'GET', `/api/jobs/${jobId}`, null, u.token)).status, 404);
  assert.ok((await api(t.base, 'GET', '/api/admin/jobs', null, admin.token)).body.jobs.some((j) => j.id === jobId));
});

test('admin can edit and delete a job', async () => {
  const created = await makeJob({ title: 'Temp Role' });
  const jobId = created.body.job.id;
  const upd = await api(t.base, 'PATCH', `/api/admin/jobs/${jobId}`, { title: 'Renamed Role', remote: false }, admin.token);
  assert.equal(upd.status, 200);
  assert.equal(upd.body.job.title, 'Renamed Role');
  assert.equal(upd.body.job.remote, false);

  const del = await api(t.base, 'DELETE', `/api/admin/jobs/${jobId}`, null, admin.token);
  assert.equal(del.status, 200);
  assert.equal((await api(t.base, 'GET', `/api/jobs/${jobId}`, null, admin.token)).status, 404);
});

test('admin bulk-imports external jobs, dedupes, and skips invalid ones', async () => {
  const jobs = [
    { title: 'Remote React Dev', company: 'RemoteCo', applyUrl: 'https://remoteco.example/jobs/1', source: 'Remotive', skills: ['React'] },
    { title: 'Remote React Dev', company: 'RemoteCo', applyUrl: 'https://remoteco.example/jobs/1', source: 'Remotive' }, // dup by applyUrl
    { title: 'Data Analyst', company: 'DataInc', applyUrl: 'https://datainc.example/apply', source: 'Arbeitnow' },
    { title: '', company: 'NoTitle' }, // invalid: no title
    { title: 'Bad URL', company: 'X', applyUrl: 'ftp://nope' }, // invalid: bad scheme
  ];
  const res = await api(t.base, 'POST', '/api/admin/jobs/import', { jobs }, admin.token);
  assert.equal(res.status, 201);
  assert.equal(res.body.created, 2);
  assert.ok(res.body.skipped >= 3);

  // members see the external apply URL + source
  const u = await registerUser(t.base, 'External Seeker');
  const list = await api(t.base, 'GET', '/api/jobs?q=Remote React Dev', null, u.token);
  const j = list.body.jobs.find((x) => x.title === 'Remote React Dev');
  assert.ok(j);
  assert.equal(j.applyUrl, 'https://remoteco.example/jobs/1');
  assert.equal(j.source, 'Remotive');

  // re-importing the same batch creates nothing new
  const again = await api(t.base, 'POST', '/api/admin/jobs/import', { jobs }, admin.token);
  assert.equal(again.body.created, 0);
});

test('import with dedupe:false inserts a curated batch verbatim (shared careers URL)', async () => {
  const jobs = [
    { title: 'UI Developer', company: 'Zoho', applyUrl: 'https://zoho.example/careers', source: 'Zoho' },
    { title: 'Backend Engineer', company: 'Zoho', applyUrl: 'https://zoho.example/careers', source: 'Zoho' }, // same URL, different role
  ];
  const res = await api(t.base, 'POST', '/api/admin/jobs/import', { jobs, dedupe: false }, admin.token);
  assert.equal(res.status, 201);
  assert.equal(res.body.created, 2);
});

test('import rejects non-admins', async () => {
  const u = await registerUser(t.base, 'Not Admin Two');
  const res = await api(t.base, 'POST', '/api/admin/jobs/import', { jobs: [{ title: 'x', company: 'y' }] }, u.token);
  assert.equal(res.status, 403);
});

test('public job endpoint is viewable without an account', async () => {
  const created = await makeJob({ title: 'Shared Role' });
  const jobId = created.body.job.id;

  // No token at all — a shared link must still show the job.
  const pub = await api(t.base, 'GET', `/api/public/jobs/${jobId}`, null, null);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.job.title, 'Shared Role');
  assert.equal(pub.body.job.company, 'Huddle Labs');
  // No personalised fields leak to anonymous viewers.
  assert.equal(pub.body.job.matchScore, undefined);
  assert.equal(pub.body.job.appliedByMe, undefined);

  // Missing or inactive jobs 404.
  assert.equal((await api(t.base, 'GET', '/api/public/jobs/does-not-exist', null, null)).status, 404);

  // Applying still requires auth.
  assert.equal((await api(t.base, 'POST', `/api/jobs/${jobId}/apply`, { note: 'hi' }, null)).status, 401);
});

test('a salary currency typed as a symbol is saved as its code (₹ → INR, $ → USD)', async () => {
  const rupee = await makeJob({ title: 'Rupee symbol job', salaryCurrency: '₹' });
  assert.equal(rupee.status, 201);
  assert.equal(rupee.body.job.salaryCurrency, 'INR');
  const rs = await makeJob({ title: 'Rs job', salaryCurrency: 'rs' });
  assert.equal(rs.body.job.salaryCurrency, 'INR');
  const dollar = await makeJob({ title: 'Dollar job', salaryCurrency: '$' });
  assert.equal(dollar.body.job.salaryCurrency, 'USD');
  const code = await makeJob({ title: 'Lower-case code job', salaryCurrency: 'eur' });
  assert.equal(code.body.job.salaryCurrency, 'EUR');
});
