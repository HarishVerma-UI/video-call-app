// Email-code sign-in: POST /api/auth/email-code → /verify → (new email) /email-signup.
// No mail provider in tests, so the code comes back as devCode (never in production).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(() => t.app.close());

const mail = () => `code-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
const sendCode = (email) => api(t.base, 'POST', '/api/auth/email-code', { email });
const verify = (email, code, mode) => api(t.base, 'POST', '/api/auth/email-code/verify', { email, code, ...(mode ? { mode } : {}) });

test('a new email: code → sign-up ticket → passwordless account with consent', async () => {
  const email = mail();
  const sent = await sendCode(email);
  assert.equal(sent.status, 200);
  assert.match(sent.body.devCode, /^\d{6}$/);
  const v = await verify(email, sent.body.devCode);
  assert.equal(v.status, 200);
  assert.equal(v.body.needsSignup, true);
  assert.ok(v.body.ticket);
  // consent is required
  const noConsent = await api(t.base, 'POST', '/api/auth/email-signup', { ticket: v.body.ticket, name: 'Code Person' });
  assert.equal(noConsent.status, 400);
  assert.ok(noConsent.body.fields.consent);
  const made = await api(t.base, 'POST', '/api/auth/email-signup', { ticket: v.body.ticket, name: 'Code Person', consent: true });
  assert.equal(made.status, 201);
  assert.equal(made.body.user.email, email);
  assert.ok(made.body.token);
  const me = await api(t.base, 'GET', '/api/auth/me', null, made.body.token);
  assert.equal(me.body.user.name, 'Code Person');
  // the ticket works once
  assert.equal((await api(t.base, 'POST', '/api/auth/email-signup', { ticket: v.body.ticket, name: 'Again', consent: true })).status, 400);
});

test('an existing account signs straight in with the code', async () => {
  const u = await registerUser(t.base, 'Existing Coder');
  const sent = await sendCode(u.user.email);
  const v = await verify(u.user.email, sent.body.devCode);
  assert.equal(v.status, 200);
  assert.equal(v.body.user.id, u.user.id);
  assert.ok(v.body.token);
});

test('codes are one-use; wrong codes are limited; resend is throttled', async () => {
  const email = mail();
  const { body } = await sendCode(email);
  // immediate resend is throttled
  assert.equal((await sendCode(email)).status, 429);
  // 4 wrong tries are allowed, the 5th kills the code
  const wrongCode = body.devCode === '000000' ? '111111' : '000000';
  for (let i = 0; i < 4; i++) assert.equal((await verify(email, wrongCode)).body.code, 'code-invalid');
  const fifth = await verify(email, wrongCode);
  assert.match(fifth.body.error, /Too many wrong codes/);
  // now even the right code is gone
  assert.match((await verify(email, body.devCode)).body.error, /expired/);
});

test('recruiter mode: an unapproved member is refused, an approved recruiter gets in', async () => {
  const m = await registerUser(t.base, 'Not A Recruiter');
  let sent = await sendCode(m.user.email);
  assert.equal((await verify(m.user.email, sent.body.devCode, 'recruiter')).status, 403);
  const r = await registerUser(t.base, 'Real Recruiter');
  await t.store.setRole(r.user.id, 'recruiter');
  sent = await sendCode(r.user.email);
  assert.equal((await verify(r.user.email, sent.body.devCode, 'recruiter')).status, 200);
});

test('a bad email is rejected', async () => {
  assert.equal((await sendCode('not-an-email')).status, 400);
});

test('a sign-up ticket lets a new member read their CV before the account exists', async () => {
  const email = mail();
  const sent = await sendCode(email);
  const v = await verify(email, sent.body.devCode);
  assert.ok(v.body.ticket);
  const parse = (ticket) => fetch(`http://${t.base}/api/profile/cv/parse`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Signup-Ticket': ticket },
    body: 'Asha Rao\nSenior Angular Developer\nSkills: Angular, TypeScript, RxJS\n',
  });
  const ok = await parse(v.body.ticket);
  assert.equal(ok.status, 200);
  const { parsed } = await ok.json();
  assert.ok(Array.isArray(parsed.skills));
  // garbage ticket is refused
  assert.equal((await parse('not-a-ticket')).status, 401);
  // once the account is made the ticket is used up, so it no longer reads CVs
  await api(t.base, 'POST', '/api/auth/email-signup', { ticket: v.body.ticket, name: 'Asha Rao', consent: true });
  assert.equal((await parse(v.body.ticket)).status, 401);
  // with no token and no ticket it still needs sign-in
  const anon = await fetch(`http://${t.base}/api/profile/cv/parse`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(anon.status, 401);
});

test('sign-up names: 2–40 characters, letters only (QA #11)', async () => {
  const email = mail();
  const v = await verify(email, (await sendCode(email)).body.devCode);
  const tryName = (name) => api(t.base, 'POST', '/api/auth/email-signup', { ticket: v.body.ticket, name, consent: true });
  for (const bad of ['<b>Test</b> 12345 @#$%', 'A'.repeat(41), 'Ayaan_ved 55', 'x']) {
    const r = await tryName(bad);
    assert.equal(r.status, 400, bad);
    assert.ok(r.body.fields.name, bad);
  }
  const ok = await tryName('Asha O’Neil-Rao');
  assert.equal(ok.status, 201);
  assert.equal(ok.body.user.name, 'Asha O’Neil-Rao');
});
