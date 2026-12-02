// /sitemap.xml: the build's static pages plus every open job posting (/jobs/<id>).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';

let t;
let dist;
before(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>app</title>');
  fs.writeFileSync(path.join(dist, 'sitemap.xml'), '<?xml version="1.0"?>\n<urlset>\n  <url><loc>https://huddlex.io/</loc></url>\n</urlset>\n');
  t = await startTestApp({ config: { webDist: dist, appUrl: 'https://huddlex.io' } });
});
after(() => { t.app.close(); fs.rmSync(dist, { recursive: true, force: true }); });

test('sitemap lists the static pages and open jobs, not closed ones', async () => {
  const rec = await registerUser(t.base, 'Site Recruiter');
  await t.store.setRole(rec.user.id, 'recruiter');
  const open = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Open Role', company: 'Acme', skills: ['SQL'] }, rec.token)).body.job;
  const closed = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Closed Role', company: 'Acme', skills: ['SQL'] }, rec.token)).body.job;
  await api(t.base, 'PATCH', `/api/recruiter/jobs/${closed.id}`, { active: false }, rec.token);

  const res = await fetch(`${t.http}/sitemap.xml`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /xml/);
  const xml = await res.text();
  assert.ok(xml.includes('<loc>https://huddlex.io/</loc>'), 'static page kept');
  assert.ok(xml.includes(`<loc>https://huddlex.io/jobs/${open.id}</loc>`), 'open job listed');
  assert.ok(!xml.includes(closed.id), 'closed job left out');
  assert.ok(xml.trim().endsWith('</urlset>'));
});

test('public jobs list: open jobs only, no sign-in, no poster details, searchable', async () => {
  const rec = await registerUser(t.base, 'List Recruiter');
  await t.store.setRole(rec.user.id, 'recruiter');
  const a = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Kotlin Developer', company: 'Droid', skills: ['Kotlin'] }, rec.token)).body.job;
  const b = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Hidden Role', company: 'Droid', skills: ['Go'] }, rec.token)).body.job;
  await api(t.base, 'PATCH', `/api/recruiter/jobs/${b.id}`, { active: false }, rec.token);
  const all = await api(t.base, 'GET', '/api/public/jobs');
  assert.equal(all.status, 200);
  assert.ok(all.body.jobs.some((j) => j.id === a.id));
  assert.ok(!all.body.jobs.some((j) => j.id === b.id));
  assert.ok(all.body.jobs.every((j) => !('postedBy' in j) && !('postedByName' in j)));
  const found = await api(t.base, 'GET', '/api/public/jobs?q=Kotlin');
  assert.ok(found.body.jobs.length >= 1 && found.body.jobs.every((j) => /Kotlin/i.test(`${j.title} ${j.skills}`)));
});
