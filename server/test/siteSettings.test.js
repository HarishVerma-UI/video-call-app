// Site settings: an admin can hide the Resume section; everyone can read the switch;
// applying to jobs keeps working while it is hidden.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

let t, admin, member, partner;
before(async () => {
  t = await startTestApp();
  admin = await registerUser(t.base, 'Site Admin');
  member = await registerUser(t.base, 'Job Seeker');
  partner = await registerUser(t.base, 'Hiring Partner');
  await t.store.setRole(admin.user.id, 'super_admin');
  await t.store.setRole(partner.user.id, 'recruiter');
});
after(() => t.app.close());

test('the Resume section is shown by default and anyone can read the switch', async () => {
  const r = await api(t.base, 'GET', '/api/site-settings');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { resume: true, directApply: [], callTranscripts: true, sessionReports: true });
});

test('only a super admin changes it; bad values are refused', async () => {
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { resume: false }, member.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { resume: false }, partner.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { resume: 'no' }, admin.token)).status, 400);
  const r = await api(t.base, 'PUT', '/api/admin/site-settings', { resume: false }, admin.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.resume, false);
  assert.equal((await api(t.base, 'GET', '/api/site-settings')).body.resume, false);
  assert.equal((await api(t.base, 'GET', '/api/admin/site-settings', null, admin.token)).body.resume, false);
});

test('with the Resume section hidden, members still apply to jobs', async () => {
  const job = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Support Engineer', company: 'Acme' }, partner.token)).body.job;
  await completeProfile(t.base, member.token, { headline: 'Support Engineer', bio: 'I help customers every day.', skills: ['Zendesk', 'SQL', 'Excel'], experience: [{ title: 'Support', company: 'Globex', start: '2020' }], education: [{ school: 'Delhi University', degree: 'B.Com' }], location: 'Pune' });
  const r = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, {}, member.token);
  assert.ok(r.status === 200 || r.status === 201, JSON.stringify(r.body));
  await api(t.base, 'PUT', '/api/admin/site-settings', { resume: true }, admin.token);
  assert.equal((await api(t.base, 'GET', '/api/site-settings')).body.resume, true, 'turned back on');
});
