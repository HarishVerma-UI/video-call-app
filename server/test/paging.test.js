// Long lists load one page at a time: connections, mentors, a Talent Partner's jobs,
// and the open-jobs cap.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';

let t;
let me;
before(async () => {
  t = await startTestApp();
  me = await registerUser(t.base, 'Page Owner');
});
after(async () => { await t.app.close(); });

test('connections come one page at a time; search and counts cover all of them', async () => {
  const people = [];
  for (let i = 0; i < 25; i++) people.push(await registerUser(t.base, `Peer ${String(i).padStart(2, '0')}`));
  for (const [i, p] of people.entries()) {
    await api(t.base, 'POST', `/api/connections/${me.user.id}/request`, {}, p.token);
    await api(t.base, 'POST', `/api/connections/${p.user.id}/accept`, {}, me.token);
    if (i < 3) await api(t.base, 'PUT', '/api/profile', { mentor: true }, p.token);
  }
  const p1 = await api(t.base, 'GET', '/api/connections?page=1&limit=10', null, me.token);
  assert.equal(p1.status, 200);
  assert.equal(p1.body.connections.length, 10);
  assert.equal(p1.body.total, 25);
  assert.equal(p1.body.matched, 25);
  assert.equal(p1.body.mentors, 3);
  const p3 = await api(t.base, 'GET', '/api/connections?page=3&limit=10', null, me.token);
  assert.equal(p3.body.connections.length, 5);
  const ids = new Set([...p1.body.connections, ...p3.body.connections].map((p) => p.userId));
  assert.equal(ids.size, 15, 'pages do not overlap');

  const found = await api(t.base, 'GET', '/api/connections?q=peer%2024', null, me.token);
  assert.equal(found.body.matched, 1);
  assert.equal(found.body.connections[0].name, 'Peer 24');
  const mentors = await api(t.base, 'GET', '/api/connections?filter=mentors', null, me.token);
  assert.equal(mentors.body.matched, 3);
  assert.equal(mentors.body.total, 25);
});

test('a Talent Partner’s jobs page with a total; without page, all jobs (older callers)', async () => {
  const admin = await registerUser(t.base, 'Jobs Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  for (let i = 0; i < 7; i++) {
    const r = await api(t.base, 'POST', '/api/recruiter/jobs', { title: `Role ${i}`, company: i === 6 ? 'Zeta' : 'Acme' }, admin.token);
    assert.ok(r.status < 300, JSON.stringify(r.body));
  }
  const all = await api(t.base, 'GET', '/api/recruiter/jobs', null, admin.token);
  assert.equal(all.body.jobs.length, 7);
  const p2 = await api(t.base, 'GET', '/api/recruiter/jobs?page=2&limit=5', null, admin.token);
  assert.equal(p2.body.jobs.length, 2);
  assert.equal(p2.body.total, 7);
  const zeta = await api(t.base, 'GET', '/api/recruiter/jobs?page=1&q=zeta', null, admin.token);
  assert.equal(zeta.body.total, 1);

  const open = await api(t.base, 'GET', '/api/jobs?limit=3', null, me.token);
  assert.equal(open.body.jobs.length, 3);
  assert.equal(open.body.capped, true);
});

test('the mentors directory pages', async () => {
  for (let i = 0; i < 5; i++) {
    const m = await registerUser(t.base, `Guide ${i}`);
    await api(t.base, 'PUT', '/api/profile', { mentor: true, headline: 'Mentor' }, m.token);
    await api(t.base, 'PUT', '/api/mentor/studio/settings', { tracks: ['frontend'], accepting: true }, m.token);
  }
  const p1 = await api(t.base, 'GET', '/api/mentors?category=frontend&page=1&limit=2', null, me.token);
  assert.equal(p1.status, 200);
  assert.equal(p1.body.mentors.length, 2);
  assert.equal(p1.body.total, 5);
  const p3 = await api(t.base, 'GET', '/api/mentors?category=frontend&page=3&limit=2', null, me.token);
  assert.equal(p3.body.mentors.length, 1);
});
