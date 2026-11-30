// New CV workspace sync, waitlists, and account export / delete.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(async () => { await t.app.close(); });

const store = (name) => ({ docs: [{ id: 'd1', kind: 'resume', name, basics: { name: 'Asha' }, sections: [], design: {} }], apps: [] });

test('workspace: needs sign-in, starts empty, saves, and refuses a stale save from another device', async () => {
  assert.equal((await api(t.base, 'GET', '/api/career/workspace')).status, 401);
  const u = await registerUser(t.base, 'Workspace');
  let r = await api(t.base, 'GET', '/api/career/workspace', null, u.token);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.store, r.body.rev], [null, 0]);

  r = await api(t.base, 'PUT', '/api/career/workspace', { store: store('Laptop CV'), baseRev: 0 }, u.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.rev, 1);
  r = await api(t.base, 'GET', '/api/career/workspace', null, u.token);
  assert.equal(r.body.store.docs[0].name, 'Laptop CV');

  // a second device still on rev 0 gets a 409 with the newer copy to merge
  r = await api(t.base, 'PUT', '/api/career/workspace', { store: store('Phone CV'), baseRev: 0 }, u.token);
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'stale');
  assert.equal(r.body.store.docs[0].name, 'Laptop CV');
  assert.equal(r.body.rev, 1);

  assert.equal((await api(t.base, 'PUT', '/api/career/workspace', { store: { nope: true }, baseRev: 1 }, u.token)).status, 400);
});

test('waitlist: join, see what you joined, admins see every sign-up', async () => {
  const u = await registerUser(t.base, 'Waiter');
  assert.equal((await api(t.base, 'POST', '/api/waitlist', { feature: 'nope' }, u.token)).status, 400);
  assert.equal((await api(t.base, 'POST', '/api/waitlist', { feature: 'mock-interview' }, u.token)).status, 200);
  assert.equal((await api(t.base, 'POST', '/api/waitlist', { feature: 'mock-interview' }, u.token)).status, 200); // idempotent
  assert.deepEqual((await api(t.base, 'GET', '/api/waitlist', null, u.token)).body.joined, ['mock-interview']);

  assert.equal((await api(t.base, 'GET', '/api/admin/waitlist', null, u.token)).status, 403);
  const admin = await registerUser(t.base, 'Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  const all = (await api(t.base, 'GET', '/api/admin/waitlist', null, admin.token)).body.entries;
  const mine = all.filter((e) => e.userId === u.user.id);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].feature, 'mock-interview');
  assert.equal(mine[0].email, u.user.email);
});

test('export: everything about you as a JSON download', async () => {
  const u = await registerUser(t.base, 'Exporter');
  await completeProfile(t.base, u.token);
  await api(t.base, 'PUT', '/api/career/workspace', { store: store('Exported CV'), baseRev: 0 }, u.token);
  await api(t.base, 'POST', '/api/waitlist', { feature: 'expert-review' }, u.token);
  const r = await api(t.base, 'GET', '/api/account/export', null, u.token);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="huddle-my-data.json"/);
  assert.equal(r.body.account.email, u.user.email);
  assert.equal(r.body.profile.headline, 'Frontend Engineer');
  assert.equal(r.body.newCvDocuments.docs[0].name, 'Exported CV');
  assert.equal(r.body.waitlists[0].feature, 'expert-review');
  assert.equal(r.body.profile.cvKey, undefined); // storage keys stay private
});

test('delete account: needs DELETE + the password, then removes the account and its data', async () => {
  const u = await registerUser(t.base, 'Leaver');
  await completeProfile(t.base, u.token);
  await api(t.base, 'PUT', '/api/career/workspace', { store: store('Gone CV'), baseRev: 0 }, u.token);
  await api(t.base, 'PUT', '/api/career/public-cv', { cv: { name: 'Leaver', phone: '+91 90000 77777' }, handle: `leaver-${Date.now().toString(36)}` }, u.token);

  let r = await api(t.base, 'DELETE', '/api/account', { confirm: 'yes', password: 'correct-horse-1' }, u.token);
  assert.equal(r.status, 400);
  r = await api(t.base, 'DELETE', '/api/account', { confirm: 'DELETE', password: 'wrong-password' }, u.token);
  assert.equal(r.status, 403);
  r = await api(t.base, 'DELETE', '/api/account', { confirm: 'DELETE', password: 'correct-horse-1' }, u.token);
  assert.equal(r.status, 200);

  // the session no longer works, the account can't sign in, and the data is gone
  assert.equal((await api(t.base, 'GET', '/api/career/workspace', null, u.token)).status, 401);
  assert.equal((await api(t.base, 'POST', '/api/auth/login', { email: u.user.email, password: 'correct-horse-1' })).status, 401);
  assert.equal(await t.store.findById(u.user.id), null);
});

test('admin delete uses the same full clean-up', async () => {
  const admin = await registerUser(t.base, 'Admin Two');
  await t.store.setRole(admin.user.id, 'super_admin');
  const u = await registerUser(t.base, 'Removed By Admin');
  await api(t.base, 'PUT', '/api/career/workspace', { store: store('Admin Gone'), baseRev: 0 }, u.token);
  assert.equal((await api(t.base, 'DELETE', `/api/admin/users/${u.user.id}`, null, admin.token)).status, 200);
  // re-registering with a new account must not inherit the old workspace
  const v = await registerUser(t.base, 'Fresh');
  assert.equal((await api(t.base, 'GET', '/api/career/workspace', null, v.token)).body.store, null);
});
