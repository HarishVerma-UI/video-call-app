// Single-CV apply: Easy Apply with the profile CV, a CV uploaded for one job
// (analyze-for-job), "save as my default CV", one application per job, and the
// CV prep mentors an admin picks (or that take turns).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-single-cv-'));
let t, admin, job;
const inHours = (h) => { const d = new Date(Date.now() + h * 3600_000); d.setSeconds(0, 0); return d.toISOString(); };

before(async () => {
  t = await startTestApp({ config: { s3: { localDirectory: dir }, mentorTickMs: 0 } });
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  job = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Angular Lead', company: 'Acme', skills: ['Angular', 'TypeScript'] }, admin.token)).body.job;
});
after(async () => { await t.app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const PDF = '%PDF-1.4\n1 0 obj<<>>endobj\nBT (Angular TypeScript RxJS developer) Tj ET\n%%EOF\n';
async function analyze(token, { name = 'Tailored.pdf', body = PDF, jobId = job.id } = {}) {
  const form = new FormData();
  form.append('jobId', jobId);
  form.append('file', new Blob([body], { type: 'application/pdf' }), name);
  const res = await fetch(`http://${t.base}/api/cv/analyze-for-job`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, body: await res.json() };
}
async function uploadProfileCv(token) {
  const { body } = await api(t.base, 'POST', '/api/media/upload-url', { kind: 'cv', contentType: 'application/pdf' }, token);
  const url = body.uploadUrl.startsWith('http') ? body.uploadUrl : `http://${t.base}${body.uploadUrl}`;
  await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` }, body: PDF });
  const saved = await api(t.base, 'PUT', '/api/profile', { cvKey: body.key, cvName: 'Master.pdf' }, token);
  assert.equal(saved.status, 200);
  return body.key;
}

test('Easy Apply sends the profile CV and the ATS score; a second apply is refused', async () => {
  const me = await registerUser(t.base, 'Easy Applicant');
  await completeProfile(t.base, me.token);
  const noCv = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { useDefaultCv: true }, me.token);
  assert.equal(noCv.status, 400);
  assert.equal(noCv.body.code, 'no-default-cv');

  await uploadProfileCv(me.token);
  const prof = (await api(t.base, 'GET', '/api/profile/me', null, me.token)).body.profile;
  assert.equal(prof.cvName, 'Master.pdf');
  assert.ok(prof.cvUpdatedAt, 'the profile says when the CV last changed');

  const r = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { useDefaultCv: true, atsScore: 82.4, coverNote: 'Keen!' }, me.token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.application.cvName, 'Master.pdf');
  assert.equal(r.body.application.atsScore, 82);
  assert.equal(r.body.application.note, 'Keen!');

  const again = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { useDefaultCv: true }, me.token);
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'already-applied');
  const mine = (await api(t.base, 'GET', '/api/applications', null, me.token)).body.applications.filter((a) => a.jobId === job.id);
  assert.equal(mine.length, 1);
});

test('a CV uploaded for one job is read, applied with, and can become the default CV', async () => {
  const me = await registerUser(t.base, 'Tailor Applicant');
  await completeProfile(t.base, me.token);
  const oldKey = await uploadProfileCv(me.token);

  const bad = await analyze(me.token, { name: 'virus.exe' });
  assert.equal(bad.status, 400);
  assert.equal((await analyze(me.token, { jobId: 'nope' })).status, 404);

  const a = await analyze(me.token);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.fileName, 'Tailored.pdf');
  assert.ok(a.body.tempCvId.includes(me.user.id), 'stored as the applicant’s own file');
  assert.ok(a.body.previewUrl);
  assert.ok(Array.isArray(a.body.parsed.skills));

  // someone else can't apply with it
  const other = await registerUser(t.base, 'Other Person');
  await completeProfile(t.base, other.token);
  assert.equal((await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { tempCvId: a.body.tempCvId }, other.token)).status, 400);

  const r = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { tempCvId: a.body.tempCvId, cvName: a.body.fileName, setAsDefault: true, atsScore: 74 }, me.token);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.application.cvName, 'Tailored.pdf');
  assert.equal(r.body.defaultCv.cvName, 'Tailored.pdf');
  const prof = (await api(t.base, 'GET', '/api/profile/me', null, me.token)).body.profile;
  assert.equal(prof.cvName, 'Tailored.pdf');
  assert.notEqual(prof.cvKey, oldKey);
});

test('without "save as default" the profile CV stays as it was', async () => {
  const me = await registerUser(t.base, 'Keep Default');
  await completeProfile(t.base, me.token);
  const key = await uploadProfileCv(me.token);
  const a = await analyze(me.token, { name: 'ForAcme.pdf' });
  const r = await api(t.base, 'POST', `/api/jobs/${job.id}/apply`, { tempCvId: a.body.tempCvId, cvName: a.body.fileName }, me.token);
  assert.equal(r.status, 201);
  assert.equal(r.body.application.cvName, 'ForAcme.pdf');
  assert.equal((await api(t.base, 'GET', '/api/profile/me', null, me.token)).body.profile.cvKey, key);
});

test('CV prep mentors: none → empty; CV mentors take turns; an admin can pick one', async () => {
  const me = await registerUser(t.base, 'Mentee Applicant');
  await completeProfile(t.base, me.token);
  const none = await api(t.base, 'GET', '/api/mentors/recommended?skills=angular&limit=2', null, me.token);
  assert.equal(none.status, 200);
  assert.deepEqual(none.body.mentors, [], 'no CV mentors → no suggestion');

  const mk = async (name, tracks) => {
    const u = await registerUser(t.base, name);
    await completeProfile(t.base, u.token, { headline: 'CV coach', mentor: true, skills: ['Angular', 'ATS'] });
    const s = await api(t.base, 'PUT', '/api/mentor/studio/settings', { tracks, accepting: true, slots: [inHours(30)], tz: 'UTC' }, u.token);
    assert.equal(s.status, 200, JSON.stringify(s.body));
    return u;
  };
  const a = await mk('Cv Mentor A', ['cv']);
  const b = await mk('Cv Mentor B', ['cv', 'frontend']);
  const c = await mk('Cv Mentor C', ['cv']);
  await mk('Backend Only', ['backend']);

  // one at a time, in turn: every CV mentor comes up once in three asks
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const r = await api(t.base, 'GET', '/api/mentors/recommended?skills=angular&limit=1', null, me.token);
    assert.equal(r.body.mentors.length, 1);
    seen.push(r.body.mentors[0].userId);
  }
  assert.deepEqual([...seen].sort(), [a.user.id, b.user.id, c.user.id].sort());
  const one = (await api(t.base, 'GET', '/api/mentors/recommended?skills=angular&limit=2', null, me.token)).body.mentors[0];
  assert.deepEqual(one.matchedSkills, ['Angular']);
  assert.ok(one.nextSlot);

  // only an admin chooses; picking one means always that mentor
  assert.equal((await api(t.base, 'PUT', '/api/admin/mentors/cv-prep', { mode: 'pick', mentorId: b.user.id }, me.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', '/api/admin/mentors/cv-prep', { mode: 'pick', mentorId: me.user.id }, admin.token)).status, 400);
  const set = await api(t.base, 'PUT', '/api/admin/mentors/cv-prep', { mode: 'pick', mentorId: b.user.id }, admin.token);
  assert.equal(set.status, 200);
  assert.equal(set.body.pool.length, 3);
  for (let i = 0; i < 3; i++) {
    const r = await api(t.base, 'GET', '/api/mentors/recommended?limit=2', null, me.token);
    assert.deepEqual(r.body.mentors.map((m) => m.userId), [b.user.id]);
  }
  const back = await api(t.base, 'PUT', '/api/admin/mentors/cv-prep', { mode: 'rotate' }, admin.token);
  assert.equal(back.body.mode, 'rotate');
  assert.equal((await api(t.base, 'GET', '/api/mentors/recommended?limit=2', null, me.token)).body.mentors.length, 2);
});

test('direct apply categories: the profile CV only, no other CV; other categories unchanged', async () => {
  const me = await registerUser(t.base, 'Telecaller Applicant');
  await completeProfile(t.base, me.token);
  const call = (await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Telecaller', company: 'CallCo', category: 'telecalling', skills: ['Hindi'] }, admin.token)).body.job;
  assert.equal(call.category, 'telecalling');

  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { directApply: ['telecalling'] }, me.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { directApply: ['nope'] }, admin.token)).status, 400);
  const set = await api(t.base, 'PUT', '/api/admin/site-settings', { directApply: ['telecalling', 'non-tech'] }, admin.token);
  assert.equal(set.status, 200);
  assert.deepEqual(set.body.directApply, ['telecalling', 'non-tech']);
  assert.deepEqual((await api(t.base, 'GET', '/api/site-settings')).body.directApply, ['telecalling', 'non-tech']);

  // no CV on the profile yet → told to add one
  const none = await api(t.base, 'POST', `/api/jobs/${call.id}/apply`, {}, me.token);
  assert.equal(none.status, 400);
  assert.equal(none.body.code, 'no-default-cv');
  await uploadProfileCv(me.token);
  // another CV is refused, both to read and to apply with
  assert.equal((await analyze(me.token, { jobId: call.id })).status, 400);
  const own = await analyze(me.token); // fine for a job outside those categories
  assert.equal(own.status, 200);
  const other = await api(t.base, 'POST', `/api/jobs/${call.id}/apply`, { tempCvId: own.body.tempCvId }, me.token);
  assert.equal(other.status, 400);
  assert.equal(other.body.code, 'profile-cv-only');
  // a plain apply sends the profile CV
  const ok = await api(t.base, 'POST', `/api/jobs/${call.id}/apply`, {}, me.token);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.application.cvName, 'Master.pdf');

  await api(t.base, 'PUT', '/api/admin/site-settings', { directApply: [] }, admin.token);
});
