// Talent partner tools: admin-granted permissions, query builder + saved queries,
// creating candidates and putting them forward for jobs, status emails from
// templates (partner → admin → built-in), preview, auto "viewed", no-reply sender.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';
import { experienceYears, monthIndex, runTalentQuery } from '../src/talentQuery.js';

const sent = [];
const mailer = { configured: true, kind: 'test', from: 'huddlex <no-reply@huddlex.io>', async send(m) { sent.push(m); return { delivered: true }; }, async verify() { return { ok: true }; } };
let t;
let admin;
let partner;
let other;
let ownJob;
let otherJob;
let externalJob;
const settle = () => new Promise((r) => setTimeout(r, 30));

before(async () => {
  t = await startTestApp({ mailer });
  admin = await registerUser(t.base, 'Ada Admin');
  partner = await registerUser(t.base, 'Megha Partner');
  other = await registerUser(t.base, 'Omar Other');
  await t.store.setRole(admin.user.id, 'super_admin');
  await t.store.setRole(partner.user.id, 'recruiter');
  await t.store.setRole(other.user.id, 'recruiter');
  ownJob = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'React Lead', company: 'Acme', skills: ['React'] }, partner.token)).body.job;
  otherJob = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Java Dev', company: 'Globex', skills: ['Java'] }, other.token)).body.job;
  externalJob = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Outside', company: 'Ext', applyUrl: 'https://example.com/apply' }, other.token)).body.job;
});
after(() => t.app.close());

test('experience years and month parsing', () => {
  const now = new Date('2026-06-15');
  assert.equal(monthIndex('Mar 2020', now), 2020 * 12 + 2);
  assert.equal(monthIndex('2021-07', now), 2021 * 12 + 6);
  assert.equal(experienceYears({ experience: [{ start: 'Jan 2020', end: 'Jan 2022' }, { start: 'Jan 2021', end: 'Jan 2023' }] }, now), 3, 'overlaps count once');
  const people = [
    { user: { name: 'A', email: 'a@x', createdAt: '2026-06-01' }, profile: { skills: ['React', 'Node'], location: 'Pune', experience: [{ start: '2018', end: 'Present' }] } },
    { user: { name: 'B', email: 'b@x', createdAt: '2025-01-01' }, profile: { skills: ['Java'], location: 'Delhi', experience: [{ start: '2024', end: 'Present' }] } },
  ];
  const q = (rules, match) => runTalentQuery(people, { rules, match }, now.getTime()).map((c) => c.user.name);
  assert.deepEqual(q([{ field: 'skills', op: 'all', value: 'react, node' }]), ['A']);
  assert.deepEqual(q([{ field: 'skills', op: 'none', value: 'react' }]), ['B']);
  assert.deepEqual(q([{ field: 'experience', op: 'gte', value: 5 }]), ['A']);
  assert.deepEqual(q([{ field: 'location', op: 'contains', value: 'delhi' }, { field: 'skills', op: 'any', value: 'react' }], 'any').sort(), ['A', 'B']);
  assert.deepEqual(q([{ field: 'joined', op: 'within_days', value: 30 }]), ['A']);
});

test('features are locked until an admin grants the permission', async () => {
  const search = await api(t.base, 'POST', '/api/recruiter/talent/search', { rules: [] }, partner.token);
  assert.equal(search.status, 403);
  assert.match(search.body.error, /Ask an admin/);
  assert.equal((await api(t.base, 'POST', '/api/recruiter/candidates', { name: 'X Y', email: 'xy@example.test' }, partner.token)).status, 403);
  assert.equal((await api(t.base, 'GET', '/api/recruiter/status-templates', null, partner.token)).status, 403);

  const bad = await api(t.base, 'PATCH', `/api/admin/users/${partner.user.id}`, { permissions: ['talent.search', 'talent.create', 'talent.templates', 'talent.stats', 'root'] }, admin.token);
  assert.equal(bad.status, 200);
  assert.deepEqual(bad.body.user.permissions.sort(), ['talent.create', 'talent.search', 'talent.stats', 'talent.templates'], 'unknown permissions are dropped');
  const me = await api(t.base, 'GET', '/api/auth/me', null, partner.token);
  assert.equal(me.body.user.permissions.length, 4);
  assert.equal((await api(t.base, 'PATCH', `/api/admin/users/${partner.user.id}`, { permissions: ['talent.search'] }, partner.token)).status, 403, 'only admins grant');
});

test('query builder searches every member; queries can be saved', async () => {
  const seeker = await registerUser(t.base, 'Priya Query');
  await api(t.base, 'PUT', '/api/profile', { headline: 'Senior React Developer', location: 'Bengaluru', skills: ['React', 'TypeScript', 'Node'], experience: [{ title: 'Dev', company: 'A', start: 'Jan 2018', end: 'Present' }] }, seeker.token);
  const r = await api(t.base, 'POST', '/api/recruiter/talent/search', {
    match: 'all', rules: [{ field: 'skills', op: 'all', value: 'react, typescript' }, { field: 'experience', op: 'gte', value: 5 }, { field: 'location', op: 'contains', value: 'bengaluru' }],
  }, partner.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.total, 1);
  assert.equal(r.body.users[0].id, seeker.user.id);
  assert.ok(r.body.users[0].years >= 5);
  assert.ok(!r.body.users.some((u) => u.role !== 'member'), 'staff never listed');

  const saved = await api(t.base, 'POST', '/api/recruiter/talent/queries', { name: 'Senior React in BLR', rules: [{ field: 'skills', op: 'any', value: 'react' }] }, partner.token);
  assert.equal(saved.status, 201);
  const list = await api(t.base, 'GET', '/api/recruiter/talent/queries', null, partner.token);
  assert.equal(list.body.queries[0].name, 'Senior React in BLR');
  assert.equal((await api(t.base, 'GET', '/api/recruiter/talent/queries', null, other.token)).status, 403);
  await api(t.base, 'DELETE', `/api/recruiter/talent/queries/${saved.body.query.id}`, null, partner.token);
  assert.equal((await api(t.base, 'GET', '/api/recruiter/talent/queries', null, partner.token)).body.queries.length, 0);
});

test('a partner creates a candidate and puts them forward for internal jobs only', async () => {
  sent.length = 0;
  const made = await api(t.base, 'POST', '/api/recruiter/candidates', { name: 'Ravi Candidate', email: 'ravi.cand@example.test', headline: 'Java Developer', skills: ['Java', 'Spring'], role: 'super_admin', mentor: true, sendWelcome: true }, partner.token);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.user.role, 'member', 'always a job seeker');
  assert.equal(made.body.profile.mentor, false);
  assert.match(sent.find((m) => m.to === 'ravi.cand@example.test').text, /Megha Partner/);
  const dup = await api(t.base, 'POST', '/api/recruiter/candidates', { name: 'Someone', email: 'ravi.cand@example.test' }, partner.token);
  assert.equal(dup.status, 409);
  assert.match(dup.body.error, /Talent Pool/);

  const open = await api(t.base, 'GET', '/api/recruiter/open-jobs', null, partner.token);
  assert.ok(open.body.jobs.some((j) => j.id === otherJob.id), 'any internal job, not just mine');
  assert.ok(!open.body.jobs.some((j) => j.id === externalJob.id));

  sent.length = 0;
  const cid = made.body.user.id;
  const ap = await api(t.base, 'POST', `/api/recruiter/candidates/${cid}/apply`, { jobIds: [ownJob.id, otherJob.id, externalJob.id], note: 'Strong Java background' }, partner.token);
  assert.equal(ap.status, 200, JSON.stringify(ap.body));
  assert.deepEqual(ap.body.applied.map((a) => a.id).sort(), [ownJob.id, otherJob.id].sort());
  assert.equal(ap.body.skipped[0].reason, 'external');
  await settle();
  assert.ok(sent.some((m) => m.to === 'ravi.cand@example.test' && /We received your application/.test(m.subject)));
  const again = await api(t.base, 'POST', `/api/recruiter/candidates/${cid}/apply`, { jobIds: [ownJob.id] }, partner.token);
  assert.equal(again.body.skipped[0].reason, 'already');
  assert.equal((await api(t.base, 'POST', `/api/recruiter/candidates/${cid}/apply`, { jobIds: Array.from({ length: 11 }, (_, i) => `j${i}`) }, partner.token)).status, 400);

  // the other job's owner sees who put the candidate forward
  const theirs = await api(t.base, 'GET', `/api/recruiter/jobs/${otherJob.id}/applicants`, null, other.token);
  assert.deepEqual(theirs.body.applicants[0].addedBy, { id: partner.user.id, name: 'Megha Partner' });
});

test('status emails: preview, note, notify:false, auto viewed, templates partner → admin → built-in', async () => {
  const seeker = await registerUser(t.base, 'Sana Seeker');
  await t.app.social.jobs.apply({ jobId: ownJob.id, userId: seeker.user.id, userName: 'Sana Seeker' });
  const appId = (await api(t.base, 'GET', `/api/recruiter/jobs/${ownJob.id}/applicants`, null, partner.token)).body.applicants.find((a) => a.userId === seeker.user.id).id;

  // opening the CV marks it viewed (once) and tells the candidate
  sent.length = 0;
  const v = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/viewed`, {}, partner.token);
  assert.equal(v.body.application.status, 'viewed');
  assert.equal((await api(t.base, 'POST', `/api/recruiter/applications/${appId}/viewed`, {}, partner.token)).body.changed, false);
  await settle();
  const viewed = sent.find((m) => m.to === seeker.user.email);
  assert.equal(viewed.subject, 'Your application for React Lead was viewed');
  assert.equal(viewed.replyTo, undefined, 'no reply-to: no-reply sender');
  assert.equal(viewed.from, undefined, 'default (no-reply) sender');
  assert.match(viewed.text, /no-reply address/);

  // preview with a note, then send it
  const pv = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/preview`, { status: 'interview', note: 'Tuesday 10:30 IST on Google Meet.' }, partner.token);
  assert.equal(pv.body.email.subject, 'Interview for React Lead at Acme');
  assert.match(pv.body.email.text, /Hi Sana,[\s\S]*Tuesday 10:30 IST/);
  assert.equal(pv.body.email.to, seeker.user.email);
  sent.length = 0;
  await api(t.base, 'PATCH', `/api/recruiter/applications/${appId}`, { status: 'interview', note: 'Tuesday 10:30 IST on Google Meet.' }, partner.token);
  await settle();
  assert.match(sent[0].text, /Tuesday 10:30 IST/);
  sent.length = 0;
  await api(t.base, 'PATCH', `/api/recruiter/applications/${appId}`, { status: 'on_hold', notify: false }, partner.token);
  await settle();
  assert.equal(sent.length, 0, 'notify:false sends no email');

  // admin default, then the partner's own version wins, and switching a template off stops it
  await api(t.base, 'PUT', '/api/admin/status-templates/shortlisted', { enabled: true, subject: 'Admin says: shortlisted for {{job_title}}', body: 'Hello {{name}}, admin default.' }, admin.token);
  let p = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/preview`, { status: 'shortlisted' }, partner.token);
  assert.equal(p.body.email.subject, 'Admin says: shortlisted for React Lead');
  const own = await api(t.base, 'PUT', '/api/recruiter/status-templates/shortlisted', { enabled: true, subject: '{{partner_name}}: you are shortlisted, {{first_name}}', body: 'Partner version for {{company}}.' }, partner.token);
  assert.equal(own.status, 200);
  assert.equal(own.body.templates.shortlisted.custom, true);
  p = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/preview`, { status: 'shortlisted' }, partner.token);
  assert.equal(p.body.email.subject, 'Megha Partner: you are shortlisted, Sana');
  await api(t.base, 'PUT', '/api/recruiter/status-templates/rejected', { enabled: false, subject: 'Not this time', body: 'Switched off here.' }, partner.token);
  sent.length = 0;
  await api(t.base, 'PATCH', `/api/recruiter/applications/${appId}`, { status: 'rejected' }, partner.token);
  await settle();
  assert.equal(sent.length, 0, 'a switched-off template sends nothing: ' + JSON.stringify(sent.map((m) => m.subject)));
  // once the permission is taken away, the partner's own versions stop applying
  await api(t.base, 'PATCH', `/api/admin/users/${partner.user.id}`, { permissions: ['talent.search', 'talent.create'] }, admin.token);
  p = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/preview`, { status: 'shortlisted' }, partner.token);
  assert.equal(p.body.email.subject, 'Admin says: shortlisted for React Lead');
  await api(t.base, 'DELETE', '/api/admin/status-templates/shortlisted', null, admin.token);
  p = await api(t.base, 'POST', `/api/recruiter/applications/${appId}/preview`, { status: 'shortlisted' }, partner.token);
  assert.equal(p.body.email.subject, 'You are shortlisted for React Lead');
});
