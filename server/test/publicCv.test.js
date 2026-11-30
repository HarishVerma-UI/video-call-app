// Public CV links at /cv/<handle>: publish, read without sign-in, contact hidden by
// default, handle ownership, legacy number links, New CV designs, unpublish.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanHandle, handleProblem, phoneSlug } from '../src/publicCv.js';
import { api, registerUser, startTestApp } from './helpers.js';

let t;
before(async () => { t = await startTestApp(); });
after(async () => { await t.app.close(); });

const tag = Date.now().toString(36);
const cv = (extra = {}) => ({ name: 'Asha Rao', title: 'Product Manager', email: 'asha@example.com', phone: '+91 98765 00001', skills: ['SQL'], experience: [{ title: 'PM', company: 'Acme', start: '2021', end: 'Present', description: '• Shipped X' }], ...extra });

test('handles: cleaned to lower-case words, validated, reserved words refused', () => {
  assert.equal(cleanHandle('  Priya Sharma! '), 'priya-sharma');
  assert.equal(cleanHandle('José  García--CV'), 'jose-garcia-cv');
  assert.equal(handleProblem('ab'), 'Use at least 3 letters or numbers.');
  assert.match(handleProblem('919876543210'), /letter/);
  assert.match(handleProblem('admin'), /reserved/);
  assert.equal(handleProblem('asha-rao'), '');
  assert.equal(phoneSlug('+91 98765-43210'), '919876543210');
});

test('publishing needs sign-in and a name; the handle defaults to the name', async () => {
  assert.equal((await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv() })).status, 401);
  const u = await registerUser(t.base, 'No Name');
  assert.equal((await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv({ name: '' }) }, u.token)).status, 400);
  const r = await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv({ name: `Zed ${tag}` }) }, u.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.published.handle, `zed-${tag}`);
  assert.equal(r.body.published.showContact, false);
});

test('publish → anyone reads it at /cv/handle with phone and email hidden → show contact → unpublish', async () => {
  const u = await registerUser(t.base, 'Asha');
  const handle = `asha-${tag}`;
  const pub = await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv({ secret: 'x' }), template: 'ats-pro', handle }, u.token);
  assert.equal(pub.status, 200);
  assert.deepEqual([pub.body.published.slug, pub.body.published.handle, pub.body.published.template], [handle, handle, 'ats-pro']);

  let read = await api(t.base, 'GET', `/api/public/cv/${handle}`); // no token
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('x-robots-tag'), 'noindex');
  assert.equal(read.body.cv.name, 'Asha Rao');
  assert.equal(read.body.cv.secret, undefined);
  assert.equal(read.body.cv.email, ''); // hidden by default
  assert.equal(read.body.cv.phone, '');
  assert.equal(read.body.showContact, false);

  await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv(), handle, showContact: true }, u.token);
  read = await api(t.base, 'GET', `/api/public/cv/${handle}`);
  assert.equal(read.body.cv.email, 'asha@example.com');
  assert.equal(read.body.cv.phone, '+91 98765 00001');

  // a new handle moves the link; the old one stops working
  await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv(), handle: `${handle}-pm` }, u.token);
  assert.equal((await api(t.base, 'GET', `/api/public/cv/${handle}`)).status, 404);
  assert.equal((await api(t.base, 'GET', `/api/public/cv/${handle}-pm`)).status, 200);

  assert.equal((await api(t.base, 'DELETE', '/api/career/public-cv', null, u.token)).status, 200);
  assert.equal((await api(t.base, 'GET', `/api/public/cv/${handle}-pm`)).status, 404);
});

test('a handle someone else owns is refused, and the check endpoint says so', async () => {
  const a = await registerUser(t.base, 'First');
  const b = await registerUser(t.base, 'Second');
  const handle = `taken-${tag}`;
  assert.equal((await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv(), handle }, a.token)).status, 200);
  const res = await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv(), handle }, b.token);
  assert.equal(res.status, 409);
  assert.equal(res.body.code, 'handle-taken');
  const check = await api(t.base, 'GET', `/api/career/public-cv/check?handle=${encodeURIComponent(handle.toUpperCase())}`, null, b.token);
  assert.deepEqual([check.body.handle, check.body.available], [handle, false]);
  const own = await api(t.base, 'GET', `/api/career/public-cv/check?handle=${handle}`, null, a.token);
  assert.equal(own.body.available, true); // your own handle is fine
  const bad = await api(t.base, 'GET', '/api/career/public-cv/check?handle=api', null, b.token);
  assert.match(bad.body.problem, /reserved/);
});

test('a New CV design is published with it; unsafe CSS and photos are cleaned', async () => {
  const u = await registerUser(t.base, 'Designer');
  const handle = `design-${tag}`;
  const resume = {
    basics: { name: 'Asha Rao', headline: 'PM', email: 'asha@example.com', phone: '+91 1', photo: 'javascript:alert(1)' },
    sections: [{ id: 's', kind: 'summary', title: 'Summary', hidden: false, column: 'main', text: 'Hi', items: [] }],
    design: { template: 'modern', customCss: '@import url(https://evil.example/x.css); .rb-name { background: url(https://evil.example/t.png); color: red }' },
  };
  assert.equal((await api(t.base, 'PUT', '/api/career/public-cv', { cv: cv(), handle, resume }, u.token)).status, 200);
  const read = (await api(t.base, 'GET', `/api/public/cv/${handle}`)).body;
  assert.equal(read.resume.design.template, 'modern');
  assert.doesNotMatch(read.resume.design.customCss, /evil|@import|url\(/);
  assert.match(read.resume.design.customCss, /color: red/);
  assert.equal(read.resume.basics.photo, '');
  assert.equal(read.resume.basics.email, ''); // hidden by default here too
});

test('links published before handles (by phone number) keep working', async () => {
  const u = await registerUser(t.base, 'Legacy');
  // what the old version stored: slug = phone digits, no showContact flag
  await t.app.social.publicCvs.put(u.user.id, '919876500009', { cv: cv(), template: 'ats-pro' });
  const read = await api(t.base, 'GET', '/api/public/cv/919876500009');
  assert.equal(read.status, 200);
  assert.equal(read.body.cv.phone, '+91 98765 00001'); // published with contact visible
  assert.equal((await api(t.base, 'GET', '/api/career/public-cv', null, u.token)).body.published.handle, null);
});
