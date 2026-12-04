// Admin creates a profile from a CV (the member then signs in with an email code),
// and who is online: the admin count and the green dot on connections.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp, wsClient } from './helpers.js';

const sent = [];
const mailer = { configured: true, kind: 'test', async send(m) { sent.push(m); return { delivered: true }; }, async verify() { return { ok: true }; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-admin-cv-'));
let t;
let admin;
let member;

before(async () => {
  t = await startTestApp({ mailer, config: { appUrl: 'https://huddlex.test', s3: { localDirectory: dir } } });
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  member = await registerUser(t.base, 'Plain Member');
});
after(async () => { await t.app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const cvText = 'Asha Rao\nasha@example.com\nFrontend Engineer\nSkills: React, TypeScript\n';

test('only a super admin can create a profile from a CV', async () => {
  assert.equal((await api(t.base, 'POST', '/api/admin/users/from-cv', { name: 'X Y', email: 'x@example.com' }, member.token)).status, 403);
  const bad = await api(t.base, 'POST', '/api/admin/users/from-cv', { name: 'X', email: 'nope' }, admin.token);
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.name && bad.body.fields.email);
});

test('admin creates the account + profile, attaches the CV, the member gets a welcome email and signs in with a code', async () => {
  const email = `asha-${Date.now()}@example.com`;
  const res = await api(t.base, 'POST', '/api/admin/users/from-cv', {
    name: 'Asha Rao', email, headline: 'Frontend Engineer', location: 'Pune', skills: ['React', 'TypeScript', 'React'],
    experience: [{ title: 'Engineer', company: 'Acme', start: '2021', end: 'Present' }], mentor: true, sendWelcome: true,
  }, admin.token);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.emailed, true);
  assert.deepEqual(res.body.profile.skills, ['React', 'TypeScript']);
  assert.equal(res.body.profile.mentor, true);
  const welcome = sent.find((m) => m.to === email);
  assert.match(welcome.subject, /profile is ready/);
  assert.ok(welcome.text.includes('https://huddlex.test/login'));

  // Same email again → 409
  assert.equal((await api(t.base, 'POST', '/api/admin/users/from-cv', { name: 'Asha Two', email }, admin.token)).status, 409);

  // Attach the CV file under the member's own account.
  const id = res.body.user.id;
  const up = await fetch(`http://${t.base}/api/admin/users/${id}/cv`, {
    method: 'POST', headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'text/plain', 'X-File-Name': 'Asha Rao CV.txt' }, body: cvText,
  });
  assert.equal(up.status, 200);
  const upBody = await up.json();
  assert.equal(upBody.profile.hasCv, true);
  assert.equal(upBody.profile.cvName, 'Asha Rao CV.txt');
  const files = fs.readdirSync(path.join(dir, 'cv', id));
  assert.equal(files.length, 1);
  const badType = await fetch(`http://${t.base}/api/admin/users/${id}/cv`, { method: 'POST', headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'image/png' }, body: 'x' });
  assert.equal(badType.status, 400);

  // The member signs in with an email code (no password exists).
  const code = await api(t.base, 'POST', '/api/auth/email-code', { email });
  assert.equal(code.status, 200);
  const otp = sent.filter((m) => m.to === email).at(-1).subject.match(/\d{6}/)[0];
  const v = await api(t.base, 'POST', '/api/auth/email-code/verify', { email, code: otp });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  assert.ok(v.body.token);
  const me = await api(t.base, 'GET', '/api/profile/me', null, v.body.token);
  assert.equal(me.body.profile.headline, 'Frontend Engineer');
  assert.equal(me.body.profile.hasCv, true);
});

test('admin sees who is online; connections carry an online flag', async () => {
  const a = await registerUser(t.base, 'Online Ann');
  const b = await registerUser(t.base, 'Offline Bob');
  await api(t.base, 'POST', `/api/connections/${a.user.id}/request`, {}, b.token);
  await api(t.base, 'POST', `/api/connections/${b.user.id}/accept`, {}, a.token);

  let conns = await api(t.base, 'GET', '/api/connections', null, b.token);
  assert.equal(conns.body.connections[0].online, false);

  const ws = wsClient(t.base);
  await ws.send({ type: 'hello', token: a.token });
  await ws.next('hello-ok');
  conns = await api(t.base, 'GET', '/api/connections', null, b.token);
  assert.equal(conns.body.connections[0].online, true);
  assert.equal(conns.body.online, 1);

  const stats = await api(t.base, 'GET', '/api/admin/stats', null, admin.token);
  assert.equal(stats.body.online.count, 1);
  assert.deepEqual(stats.body.online.users, [{ userId: a.user.id, name: 'Online Ann' }]);
  assert.equal((await api(t.base, 'GET', '/api/stats', null, b.token)).body.online, 1);

  ws.ws.close();
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await api(t.base, 'GET', '/api/admin/stats', null, admin.token)).body.online.count, 0);
});
