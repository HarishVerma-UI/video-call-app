// Admin dashboard API and social-provider discovery.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';

let t;
before(async () => (t = await startTestApp()));
after(() => t.app.close());

test('new accounts default to the "member" role', async () => {
  const u = await registerUser(t.base, 'Plain User');
  assert.equal(u.user.role, 'member');
});

test('recruiter applications stay pending until an administrator approves them', async () => {
  const applicant = await api(t.base, 'POST', '/api/auth/register', { consent: true,
    name: 'Recruiter Applicant',
    email: `applicant-${Date.now()}@example.com`,
    password: 'candidate-123',
    profile: {
      headline: 'Talent specialist',
      location: 'Toronto',
      expectedSalary: 'CAD 100,000',
      skills: ['Hiring', 'Sourcing'],
      experience: [{ title: 'Recruiter', company: 'Northstar', start: '2021', end: 'Present', description: '' }],
      education: [{ school: 'Example University', degree: 'BA', year: '2020' }],
    },
    applyAsRecruiter: true,
    recruiterApplication: {
      company: 'Northstar',
      website: 'https://northstar.example',
      reason: 'I hire and support candidates every day.',
    },
  });
  assert.equal(applicant.status, 201);
  assert.equal(applicant.body.user.role, 'member');
  assert.equal(applicant.body.user.recruiterApplication.status, 'pending');

  const profile = await api(t.base, 'GET', '/api/profile/me', null, applicant.body.token);
  assert.equal(profile.body.profile.headline, 'Talent specialist');
  assert.equal(profile.body.profile.experience[0].company, 'Northstar');

  const prematureLogin = await api(t.base, 'POST', '/api/auth/login', {
    email: applicant.body.user.email,
    password: 'candidate-123',
    mode: 'recruiter',
  });
  assert.equal(prematureLogin.status, 403);
  assert.equal(prematureLogin.body.code, 'recruiter-pending');

  const admin = await registerUser(t.base, 'Approval Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  let res = await api(t.base, 'GET', '/api/admin/recruiter-applications', null, admin.token);
  assert.equal(res.status, 200);
  assert.ok(res.body.requests.some((request) => request.id === applicant.body.user.id));

  res = await api(t.base, 'PATCH', `/api/admin/users/${applicant.body.user.id}`, { recruiterApplicationStatus: 'approved' }, admin.token);
  assert.equal(res.status, 200);
  assert.equal(res.body.user.role, 'recruiter');
  assert.equal(res.body.user.recruiterApplication.status, 'approved');

  const approvedLogin = await api(t.base, 'POST', '/api/auth/login', {
    email: applicant.body.user.email,
    password: 'candidate-123',
    mode: 'recruiter',
  });
  assert.equal(approvedLogin.status, 200);
  assert.equal(approvedLogin.body.user.role, 'recruiter');
  const wrongModeLogin = await api(t.base, 'POST', '/api/auth/login', {
    email: applicant.body.user.email,
    password: 'candidate-123',
    mode: 'user',
  });
  assert.equal(wrongModeLogin.status, 403);
  assert.equal(wrongModeLogin.body.code, 'recruiter-mode-mismatch');
});

test('providers endpoint reports which social logins are configured', async () => {
  const res = await api(t.base, 'GET', '/api/auth/providers');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.providers, { google: false, github: false, facebook: false });
});

test('admin routes reject non-admins', async () => {
  const u = await registerUser(t.base, 'Normal User');
  const res = await api(t.base, 'GET', '/api/admin/users', null, u.token);
  assert.equal(res.status, 403);
});

test('an admin can list, create, update and delete users', async () => {
  const admin = await registerUser(t.base, 'Admin User');
  await t.store.setRole(admin.user.id, 'super_admin'); // promote (seeding happens in index.js, not in tests)

  // list
  let res = await api(t.base, 'GET', '/api/admin/users', null, admin.token);
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.users));
  assert.ok(typeof res.body.total === 'number');

  // create
  const email = `created-${Date.now()}@example.com`;
  res = await api(t.base, 'POST', '/api/admin/users', { name: 'Created Person', email, password: 'secret-123', role: 'member' }, admin.token);
  assert.equal(res.status, 201);
  const id = res.body.user.id;
  assert.equal(res.body.user.role, 'member');
  assert.equal(res.body.user.email, email);

  // the created user can sign in with the password the admin set
  res = await api(t.base, 'POST', '/api/auth/login', { email, password: 'secret-123' });
  assert.equal(res.status, 200);

  // update (rename + promote)
  res = await api(t.base, 'PATCH', `/api/admin/users/${id}`, { name: 'Renamed', role: 'recruiter' }, admin.token);
  assert.equal(res.status, 200);
  assert.equal(res.body.user.name, 'Renamed');
  assert.equal(res.body.user.role, 'recruiter');

  // super-admins can't strip their own super-admin role or delete themselves
  res = await api(t.base, 'PATCH', `/api/admin/users/${admin.user.id}`, { role: 'member' }, admin.token);
  assert.equal(res.status, 400);
  res = await api(t.base, 'DELETE', `/api/admin/users/${admin.user.id}`, null, admin.token);
  assert.equal(res.status, 400);

  // delete the created user
  res = await api(t.base, 'DELETE', `/api/admin/users/${id}`, null, admin.token);
  assert.equal(res.status, 200);
  // the deleted user can no longer sign in
  res = await api(t.base, 'POST', '/api/auth/login', { email, password: 'secret-123' });
  assert.equal(res.status, 401);
});

test('admin user directory supports server-side search and pagination', async () => {
  const admin = await registerUser(t.base, 'Directory Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  for (const [index, suffix] of ['Alpha', 'Beta'].entries()) {
    const res = await api(t.base, 'POST', '/api/admin/users', {
      name: `Directory Match ${suffix}`,
      email: `directory-${Date.now()}-${index}@example.com`,
      password: 'secret-123',
    }, admin.token);
    assert.equal(res.status, 201);
  }

  const query = encodeURIComponent('directory match');
  const first = await api(t.base, 'GET', `/api/admin/users?page=1&limit=1&search=${query}`, null, admin.token);
  const second = await api(t.base, 'GET', `/api/admin/users?page=2&limit=1&search=${query}`, null, admin.token);

  assert.equal(first.status, 200);
  assert.equal(first.body.total, 2);
  assert.equal(first.body.users.length, 1);
  assert.equal(second.body.users.length, 1);
  assert.notEqual(first.body.users[0].id, second.body.users[0].id);
});

test('admin user list includes candidate profile details', async () => {
  const admin = await registerUser(t.base, 'Profile Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  const candidate = await registerUser(t.base, 'Profile Candidate');
  await api(t.base, 'PUT', '/api/profile', {
    headline: 'Senior designer',
    location: 'Toronto',
    expectedSalary: 'CAD 120,000 per year',
    skills: ['Figma', 'Research'],
    experience: [{ title: 'Designer', company: 'Studio', start: '2021', end: 'Present', description: '' }],
    education: [{ school: 'Design College', degree: 'BA', year: '2020' }],
  }, candidate.token);

  const res = await api(t.base, 'GET', '/api/admin/users', null, admin.token);
  assert.equal(res.status, 200);
  const listed = res.body.users.find((user) => user.id === candidate.user.id);
  assert.equal(listed.profile.headline, 'Senior designer');
  assert.equal(listed.profile.location, 'Toronto');
  assert.equal(listed.profile.expectedSalary, 'CAD 120,000 per year');
  assert.deepEqual(listed.profile.experience[0], { title: 'Designer', company: 'Studio', start: '2021', end: 'Present', description: '' });
  assert.deepEqual(listed.profile.education[0], { school: 'Design College', degree: 'BA', year: '2020' });
  assert.deepEqual(listed.profile.skills, ['Figma', 'Research']);
  assert.equal(listed.profile.cvUrl, null);
});

test('admin stats endpoint returns dashboard data', async () => {
  const admin = await registerUser(t.base, 'Stats Admin');
  await t.store.setRole(admin.user.id, 'admin');
  const res = await api(t.base, 'GET', '/api/admin/stats', null, admin.token);
  assert.equal(res.status, 200);
  assert.ok(typeof res.body.totalUsers === 'number');
  assert.ok(typeof res.body.byRole.super_admin === 'number');
  assert.ok(typeof res.body.byRole.member === 'number');
  assert.ok(typeof res.body.byRole.recruiter === 'number');
  assert.ok(Array.isArray(res.body.dailyActivity));
  assert.equal(res.body.dailyActivity.length, 7);
  assert.ok(typeof res.body.activeCalls.rooms === 'number');
  assert.ok(typeof res.body.activeCalls.participants === 'number');
  assert.ok(Array.isArray(res.body.activeRooms));
  assert.ok(typeof res.body.uptimeSec === 'number');
});

test('admin stats rejects non-admins', async () => {
  const u = await registerUser(t.base, 'Stats Normal');
  const res = await api(t.base, 'GET', '/api/admin/stats', null, u.token);
  assert.equal(res.status, 403);
});

test('duplicate email is rejected on admin create', async () => {
  const admin = await registerUser(t.base, 'Admin Two');
  await t.store.setRole(admin.user.id, 'admin');
  const email = `dupe-${Date.now()}@example.com`;
  let res = await api(t.base, 'POST', '/api/admin/users', { name: 'First', email, password: 'secret-123' }, admin.token);
  assert.equal(res.status, 201);
  res = await api(t.base, 'POST', '/api/admin/users', { name: 'Second', email, password: 'secret-123' }, admin.token);
  assert.equal(res.status, 409);
});

test('ads: admin CRUD and members see only active ads', async () => {
  const admin = await registerUser(t.base, 'Ads Admin');
  await t.store.setRole(admin.user.id, 'admin');
  const member = await registerUser(t.base, 'Ads Member');

  // non-admin cannot manage ads
  let res = await api(t.base, 'GET', '/api/admin/ads', null, member.token);
  assert.equal(res.status, 403);

  // create an active ad and an inactive one
  res = await api(t.base, 'POST', '/api/admin/ads', { title: 'Buy our thing', body: 'Great deal', linkUrl: 'https://example.com', active: true }, admin.token);
  assert.equal(res.status, 201);
  const activeId = res.body.ad.id;
  assert.equal(res.body.ad.title, 'Buy our thing');
  assert.equal(res.body.ad.active, true);

  res = await api(t.base, 'POST', '/api/admin/ads', { title: 'Hidden ad', active: false }, admin.token);
  assert.equal(res.status, 201);
  const hiddenId = res.body.ad.id;

  // admin list shows both
  res = await api(t.base, 'GET', '/api/admin/ads', null, admin.token);
  assert.equal(res.status, 200);
  assert.ok(res.body.ads.some((a) => a.id === activeId));
  assert.ok(res.body.ads.some((a) => a.id === hiddenId));

  // members' feed-ads endpoint shows only the active one
  res = await api(t.base, 'GET', '/api/ads', null, member.token);
  assert.equal(res.status, 200);
  assert.ok(res.body.ads.some((a) => a.id === activeId), 'active ad is visible to members');
  assert.ok(!res.body.ads.some((a) => a.id === hiddenId), 'inactive ad is hidden from members');

  // bad link is rejected
  res = await api(t.base, 'POST', '/api/admin/ads', { title: 'Bad link', linkUrl: 'javascript:alert(1)' }, admin.token);
  assert.equal(res.status, 400);

  // update + delete
  res = await api(t.base, 'PATCH', `/api/admin/ads/${activeId}`, { title: 'Updated title', active: false }, admin.token);
  assert.equal(res.status, 200);
  assert.equal(res.body.ad.title, 'Updated title');
  assert.equal(res.body.ad.active, false);

  res = await api(t.base, 'DELETE', `/api/admin/ads/${hiddenId}`, null, admin.token);
  assert.equal(res.status, 200);
  res = await api(t.base, 'GET', '/api/admin/ads', null, admin.token);
  assert.ok(!res.body.ads.some((a) => a.id === hiddenId), 'deleted ad is gone');
});
