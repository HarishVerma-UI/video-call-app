// Admin bulk email: audience, test send, throttled campaign, opens / clicks /
// unsubscribes through signed links, and suppression on the next campaign.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';
import { fillTags, nameFromEmail } from '../src/bulkMail.js';

const sent = [];
const mailer = { configured: true, kind: 'test', async send(m) { sent.push(m); return { delivered: !String(m.to).includes('bounce') }; }, async verify() { return { ok: true }; } };
let t;
let admin;
let member;
before(async () => {
  t = await startTestApp({ mailer, config: { bulkMailPerSec: 1000, appUrl: '' } });
  admin = await registerUser(t.base, 'Bulk Admin');
  member = await registerUser(t.base, 'Mina Member');
  await t.store.setRole(admin.user.id, 'super_admin');
});
after(() => t.app.close());

const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
};
const linkFrom = (html, kind) => html.match(new RegExp(`(http://[^"]+/api/mail/${kind}/[^"]+)`))[1].replace(/&amp;/g, '&');

test('names and tags', () => {
  assert.equal(nameFromEmail('asha.verma_22@x.com'), 'Asha Verma');
  assert.equal(nameFromEmail('j@x.com'), '');
  assert.equal(fillTags('Hi {{first_name}} ({{email}}), {{ name }}', { email: 'a@b.co', name: 'Ravi Kumar' }), 'Hi Ravi (a@b.co), Ravi Kumar');
  assert.equal(fillTags('Hi {{name}}', { email: 'j@x.com' }), 'Hi there');
});

test('only the super admin can use bulk email', async () => {
  assert.equal((await api(t.base, 'GET', '/api/admin/bulk-mail/audience', null, member.token)).status, 403);
  assert.equal((await api(t.base, 'GET', '/api/admin/bulk-mail/campaigns', null)).status, 401);
  const aud = await api(t.base, 'GET', '/api/admin/bulk-mail/audience', null, admin.token);
  assert.equal(aud.status, 200);
  assert.ok(aud.body.users.some((u) => u.id === member.user.id && u.role === 'member'));
  assert.equal(aud.body.mailConfigured, true);
});

test('validation and a test send to the admin', async () => {
  const bad = await api(t.base, 'POST', '/api/admin/bulk-mail/campaigns', { subject: '', body: 'x', recipients: [] }, admin.token);
  assert.equal(bad.status, 400);
  const badUrl = await api(t.base, 'POST', '/api/admin/bulk-mail/test', { subject: 'Hello', body: 'Hello there', ctaLabel: 'Go', ctaUrl: 'javascript:alert(1)' }, admin.token);
  assert.equal(badUrl.status, 400);
  assert.ok(badUrl.body.fields.ctaUrl);

  sent.length = 0;
  const ok = await api(t.base, 'POST', '/api/admin/bulk-mail/test', { subject: 'Hi {{first_name}}', body: 'Hello {{name}}', ctaLabel: 'Open', ctaUrl: 'https://huddlex.io/jobs' }, admin.token);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, admin.user.email);
  assert.match(sent[0].subject, /^\[Test\] Hi Bulk$/);
  assert.doesNotMatch(sent[0].html, /\/api\/mail\/o\//, 'no tracking on a test');
});

test('a campaign sends to each unique address, tracks opens and clicks, and honours unsubscribe', async () => {
  sent.length = 0;
  const res = await api(t.base, 'POST', '/api/admin/bulk-mail/campaigns', {
    name: 'March roles', template: 'role-alert',
    subject: 'New roles for {{first_name}}', body: 'Hi {{name}},\n\nThree new React roles.', ctaLabel: 'See roles', ctaUrl: 'https://huddlex.io/jobs',
    recipients: [
      { email: 'priya.sharma@example.test' },
      { email: 'PRIYA.sharma@example.test', name: 'dup' },
      { email: 'ravi@example.test', name: 'Ravi K' },
      { email: 'bounce@example.test' },
      { email: 'not-an-email' },
    ],
  }, admin.token);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.campaign.total, 3);
  assert.equal(res.body.invalid, 1);
  assert.equal(res.body.duplicates, 1);
  const id = res.body.campaign.id;

  const c = await until(async () => { const d = (await api(t.base, 'GET', `/api/admin/bulk-mail/campaigns/${id}`, null, admin.token)).body.campaign; return d.status === 'done' && d; });
  assert.equal(c.sent, 2);
  assert.equal(c.failed, 1);
  const priya = sent.find((m) => m.to === 'priya.sharma@example.test');
  assert.equal(priya.subject, 'New roles for Priya', 'name is taken from the email');
  assert.match(priya.headers['List-Unsubscribe'], /\/api\/mail\/u\//);
  assert.equal(priya.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  const base = `http://${t.base}`;
  const pixel = await fetch(linkFrom(priya.html, 'o'));
  assert.equal(pixel.headers.get('content-type'), 'image/gif');
  await fetch(linkFrom(priya.html, 'o'));
  const click = await fetch(linkFrom(priya.html, 'c'), { redirect: 'manual' });
  assert.equal(click.status, 302);
  assert.equal(click.headers.get('location'), 'https://huddlex.io/jobs');
  const forged = await fetch(`${base}/api/mail/c/${id}.0.AAAAAAAAAAAAAAAAAAAAAA`, { redirect: 'manual' });
  assert.equal(forged.headers.get('location'), 'https://huddlex.io', 'a forged token goes home, not to an attacker URL');

  const unsubUrl = linkFrom(priya.html, 'u');
  assert.match(await (await fetch(unsubUrl)).text(), /Unsubscribe\?/);
  const done = await fetch(unsubUrl, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.match(await done.text(), /unsubscribed/);

  const after = (await api(t.base, 'GET', `/api/admin/bulk-mail/campaigns/${id}`, null, admin.token)).body.campaign;
  assert.equal(after.opened, 1);
  assert.equal(after.opens, 2);
  assert.equal(after.clicked, 1);
  assert.equal(after.unsubscribed, 1);
  assert.equal(after.recipients.find((r) => r.email === 'priya.sharma@example.test').opens, 2);

  const next = await api(t.base, 'POST', '/api/admin/bulk-mail/campaigns', { subject: 'Again', body: 'Second message', recipients: [{ email: 'priya.sharma@example.test' }, { email: 'ravi@example.test' }] }, admin.token);
  assert.equal(next.body.campaign.skipped, 1, 'unsubscribed address is skipped');
  const list = await api(t.base, 'GET', '/api/admin/bulk-mail/campaigns', null, admin.token);
  assert.equal(list.body.total, 2);
  assert.equal(list.body.campaigns[0].recipients, undefined, 'list stays light');
});

test('the sender comes from the allow-list and replies go to it', async () => {
  const aud = await api(t.base, 'GET', '/api/admin/bulk-mail/audience', null, admin.token);
  assert.ok(aud.body.senders.includes('Huddlex Sales Desk <sales@huddlex.io>'));
  const spoof = await api(t.base, 'POST', '/api/admin/bulk-mail/test', { from: 'ceo@bank.example', subject: 'Hi', body: 'Hello there' }, admin.token);
  assert.equal(spoof.status, 400, 'free-text senders are refused');
  sent.length = 0;
  const ok = await api(t.base, 'POST', '/api/admin/bulk-mail/campaigns', { from: 'Huddlex Sales Desk <sales@huddlex.io>', subject: 'From sales', body: 'Hello there', recipients: [{ email: 'lead@example.test' }] }, admin.token);
  assert.equal(ok.status, 201);
  await until(() => sent.find((m) => m.to === 'lead@example.test'));
  const m = sent.find((x) => x.to === 'lead@example.test');
  assert.equal(m.from, 'Huddlex Sales Desk <sales@huddlex.io>');
  assert.equal(m.replyTo, 'sales@huddlex.io');
});
