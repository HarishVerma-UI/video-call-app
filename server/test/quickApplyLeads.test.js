// Public site: paged open jobs, Quick Apply without an account (one CV to up to 10
// jobs, multipart), and Request Talent enquiries landing in the admin lead list.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'huddle-quick-apply-'));
const PDF = '%PDF-1.4\nquick apply cv\n%%EOF\n';
let t;
let rec;
let admin;
const jobs = [];
before(async () => {
  t = await startTestApp({ config: { s3: { localDirectory: dir } } });
  rec = await registerUser(t.base, 'Talent Partner');
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(rec.user.id, 'recruiter');
  await t.store.setRole(admin.user.id, 'super_admin');
  for (let i = 0; i < 23; i++) {
    jobs.push((await api(t.base, 'POST', '/api/recruiter/jobs', { title: `Role ${i}`, company: 'Acme', skills: ['React'] }, rec.token)).body.job);
  }
  jobs.push((await api(t.base, 'POST', '/api/recruiter/jobs', { title: 'Outside role', company: 'Elsewhere', applyUrl: 'https://example.com/apply' }, rec.token)).body.job);
});
after(async () => { await t.app.close(); fs.rmSync(dir, { recursive: true, force: true }); });

function quickApply(fields, file = { name: 'Asha CV.pdf', type: 'application/pdf', body: PDF }) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [].concat(v)) fd.append(k, x);
  if (file) fd.append('cv', new Blob([file.body], { type: file.type }), file.name);
  return fetch(`http://${t.base}/api/public/quick-apply`, { method: 'POST', body: fd }).then(async (r) => ({ status: r.status, body: await r.json() }));
}

test('public jobs come 20 a page with applicant counts', async () => {
  const p1 = await api(t.base, 'GET', '/api/public/jobs', null);
  assert.equal(p1.status, 200);
  assert.equal(p1.body.jobs.length, 20);
  assert.equal(p1.body.total, 24);
  assert.equal(p1.body.hasMore, true);
  assert.equal(typeof p1.body.jobs[0].applicants, 'number');
  assert.equal(p1.body.jobs[0].postedBy, undefined, 'poster account stays private');
  const p2 = await api(t.base, 'GET', '/api/public/jobs?page=2', null);
  assert.equal(p2.body.jobs.length, 4);
  assert.equal(p2.body.hasMore, false);
});

test('Quick Apply: one CV to several jobs, recruiter sees contact + CV, no duplicates', async () => {
  const ids = [jobs[0].id, jobs[1].id, jobs[23].id];
  const res = await quickApply({ name: 'Asha Guest', email: 'Asha.Guest@example.test', phone: '+91 98765 43210', consent: 'true', jobIds: ids });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body.applied.sort(), [jobs[0].id, jobs[1].id].sort());
  assert.equal(res.body.external[0].applyUrl, 'https://example.com/apply', 'company-site jobs are handed back');

  const list = await api(t.base, 'GET', `/api/recruiter/jobs/${jobs[0].id}/applicants`, null, rec.token);
  const a = list.body.applicants.find((x) => x.guest);
  assert.equal(a.userName, 'Asha Guest');
  assert.equal(a.guest.email, 'asha.guest@example.test');
  assert.equal(a.guest.phone, '+91 98765 43210');
  assert.equal(a.cvName, 'Asha CV.pdf');
  assert.ok(a.cvUrl, 'recruiter gets a link to the CV');

  const again = await quickApply({ name: 'Asha Guest', email: 'asha.guest@example.test', consent: 'true', jobId: jobs[0].id });
  assert.equal(again.status, 201);
  const after2 = await api(t.base, 'GET', `/api/recruiter/jobs/${jobs[0].id}/applicants`, null, rec.token);
  assert.equal(after2.body.applicants.filter((x) => x.guest).length, 1, 'same email → one application');

  const counts = await api(t.base, 'GET', '/api/public/jobs?page=1&limit=60', null);
  assert.equal(counts.body.jobs.find((j) => j.id === jobs[0].id).applicants, 1);
});

test('Quick Apply validates the form, the file and the 10-job cap', async () => {
  const noConsent = await quickApply({ name: 'Ravi', email: 'ravi@example.test', jobIds: [jobs[2].id] });
  assert.equal(noConsent.status, 400);
  assert.ok(noConsent.body.fields.consent);

  const badType = await quickApply({ name: 'Ravi', email: 'ravi@example.test', consent: 'true', jobIds: [jobs[2].id] }, { name: 'cv.png', type: 'image/png', body: 'x' });
  assert.equal(badType.status, 400);
  assert.ok(badType.body.fields.cv);

  const fake = await quickApply({ name: 'Ravi', email: 'ravi@example.test', consent: 'true', jobIds: [jobs[2].id] }, { name: 'cv.pdf', type: 'application/pdf', body: 'not a pdf' });
  assert.equal(fake.status, 400, 'contents are checked, not just the extension');

  const tooMany = await quickApply({ name: 'Ravi', email: 'ravi@example.test', consent: 'true', jobIds: JSON.stringify(jobs.slice(0, 11).map((j) => j.id)) });
  assert.equal(tooMany.status, 400);
  assert.ok(tooMany.body.fields.jobIds);

  const noFile = await quickApply({ name: 'Ravi', email: 'ravi@example.test', consent: 'true', jobIds: [jobs[2].id] }, null);
  assert.equal(noFile.status, 400);
  assert.ok(noFile.body.fields.cv);
});

test('Request Talent enquiry reaches the admin lead list; status can be updated', async () => {
  const bad = await api(t.base, 'POST', '/api/public/enquiries', { name: 'P', email: 'nope', company: '', message: '', consent: false });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.email && bad.body.fields.company && bad.body.fields.consent);

  const ok = await api(t.base, 'POST', '/api/public/enquiries', {
    name: 'Priya Hiring', email: 'priya@acme.test', company: 'Acme Labs', phone: '+91 90000 00000',
    service: 'it-recruitment', roles: '3 React engineers', message: 'We need three senior React engineers in Bengaluru.', consent: true,
  });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));

  const denied = await api(t.base, 'GET', '/api/admin/enquiries', null, rec.token);
  assert.equal(denied.status, 403, 'only the super admin sees leads');

  const list = await api(t.base, 'GET', '/api/admin/enquiries', null, admin.token);
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 1);
  const lead = list.body.leads[0];
  assert.equal(lead.company, 'Acme Labs');
  assert.equal(lead.status, 'new');

  const upd = await api(t.base, 'PATCH', `/api/admin/enquiries/${lead.id}`, { status: 'contacted', note: 'Called Priya' }, admin.token);
  assert.equal(upd.status, 200);
  assert.equal(upd.body.lead.status, 'contacted');
  const filtered = await api(t.base, 'GET', '/api/admin/enquiries?status=contacted', null, admin.token);
  assert.equal(filtered.body.total, 1);
  assert.equal(filtered.body.counts.contacted, 1);

  const bot = await api(t.base, 'POST', '/api/public/enquiries', { website: 'spam.example', name: 'x' });
  assert.equal(bot.status, 201, 'honeypot answers quietly');
  assert.equal((await api(t.base, 'GET', '/api/admin/enquiries', null, admin.token)).body.total, 1, '…and stores nothing');
});

test('a talent request is emailed to every LEADS_EMAIL address, reply-to the sender', async () => {
  const sent = [];
  const mailer = { configured: true, kind: 'test', async send(m) { sent.push(m); return { delivered: true }; }, async verify() { return { ok: true }; } };
  const t2 = await startTestApp({ mailer, config: { leadsEmails: ['sales@huddlex.io', 'harish.verma@huddlex.io'] } });
  try {
    const r = await api(t2.base, 'POST', '/api/public/enquiries', {
      name: 'Meera Lead', email: 'meera@client.test', company: 'Client Co', service: 'contract', message: 'Need two QA contractors for March.', consent: true,
    });
    assert.equal(r.status, 201);
    await new Promise((res) => setTimeout(res, 20));
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].to, ['sales@huddlex.io', 'harish.verma@huddlex.io']);
    assert.equal(sent[0].replyTo, 'meera@client.test');
    assert.match(sent[0].subject, /Client Co/);
    assert.match(sent[0].text, /Need two QA contractors/);
  } finally { await t2.app.close(); }
});
