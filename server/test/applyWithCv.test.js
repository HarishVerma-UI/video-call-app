// Applying with a CV picked for the job: the file must be the applicant's own, it is
// stored on the application, and the Talent Partner and admin get a link to it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-apply-cv-'));
let t;
let rec;
let admin;
let job;
before(async () => {
  t = await startTestApp({ config: { s3: { localDirectory: dir } } });
  rec = await registerUser(t.base, 'Talent Partner');
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(rec.user.id, 'recruiter');
  await t.store.setRole(admin.user.id, 'super_admin');
  job = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Angular Lead', company: 'Acme', skills: ['Angular'] }, rec.token)).body.job;
});
after(async () => { await t.app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function uploadCv(token, text = '%PDF-1.4\ntailored cv\n%%EOF\n') {
  const { body } = await api(t.base, 'POST', '/api/media/upload-url', { kind: 'cv', contentType: 'application/pdf' }, token);
  const url = body.uploadUrl.startsWith('http') ? body.uploadUrl : `http://${t.base}${body.uploadUrl}`;
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` }, body: text });
  assert.ok(res.ok, `upload ${res.status}`);
  return body.key;
}

test('apply with my own CV for this job; Talent Partner and admin get its link', async () => {
  const me = await registerUser(t.base, 'Asha Applicant');
  await completeProfile(t.base, me.token);
  const other = await registerUser(t.base, 'Someone Else');
  const theirs = await uploadCv(other.token);

  const bad = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { cvKey: theirs, cvName: 'x.pdf' }, me.token);
  assert.equal(bad.status, 400, 'someone else’s file is refused');

  const key = await uploadCv(me.token);
  const ok = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { note: 'Hi', cvKey: key, cvName: 'CV for Angular Lead.pdf' }, me.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.application.cvName, 'CV for Angular Lead.pdf');
  assert.equal(ok.body.application.cvKey, undefined, 'the storage key is not exposed');

  const list = await api(t.base, 'GET', `/api/recruiter/jobs/${job.id}/applicants`, null, rec.token);
  const mine = list.body.applicants.find((a) => a.userId === me.user.id);
  assert.equal(mine.cvName, 'CV for Angular Lead.pdf');
  assert.ok(mine.cvUrl, 'Talent Partner gets a link to the CV');

  const all = await api(t.base, 'GET', '/api/admin/applications', null, admin.token);
  assert.ok(all.body.applications.find((a) => a.userId === me.user.id).cvUrl);

  const apps = await api(t.base, 'GET', '/api/applications', null, me.token);
  assert.equal(apps.body.applications[0].cvName, 'CV for Angular Lead.pdf');
});

test('applying without a picked CV still works (profile CV is used)', async () => {
  const me = await registerUser(t.base, 'Ravi Applicant');
  await completeProfile(t.base, me.token);
  const res = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, {}, me.token);
  assert.equal(res.status, 201);
  assert.equal(res.body.application.cvName, '');
});
