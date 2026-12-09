// AI job post assistant: staff only, the model's draft fills the form, empty fields keep
// what the form had, nothing invalid gets through.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, registerUser, startTestApp } from './helpers.js';
import { cleanDraft } from '../src/jobAi.js';

const calls = [];
let next = null;
async function jobAiGenerate(args) { calls.push(args); return JSON.stringify(next); }

let t, partner, member;
before(async () => {
  t = await startTestApp({ jobAiGenerate, config: { ai: { geminiApiKey: 'test-key', geminiModel: 'gemini-test' } } });
  partner = await registerUser(t.base, 'Megha Partner');
  member = await registerUser(t.base, 'Plain Member');
  await t.store.setRole(partner.user.id, 'recruiter');
});
after(() => t.app.close());

test('only talent partners and admins can use it', async () => {
  const r = await api(t.base, 'POST', '/api/recruiter/job-ai', { messages: [{ role: 'user', text: 'hi' }] }, member.token);
  assert.equal(r.status, 403);
  assert.equal((await api(t.base, 'GET', '/api/recruiter/job-ai', null, partner.token)).body.configured, true);
});

test('asks, then drafts: the draft fills the form and keeps what the model left empty', async () => {
  next = { reply: 'Which company is this for?', suggestions: ['Acme', 'Skip'], draft: { title: 'Senior Angular Developer', experience: 'senior', skills: ['Angular', 'TypeScript', 'angular'] }, missing: ['company'], ready: false };
  const r1 = await api(t.base, 'POST', '/api/recruiter/job-ai', { messages: [{ role: 'user', text: 'Senior Angular dev in Pune' }], draft: { country: 'Pune, IN' } }, partner.token);
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  assert.equal(r1.body.reply, 'Which company is this for?');
  assert.equal(r1.body.draft.title, 'Senior Angular Developer');
  assert.equal(r1.body.draft.country, 'Pune, IN', 'kept from the form');
  assert.deepEqual(r1.body.draft.skills, ['Angular', 'TypeScript'], 'duplicates dropped');
  assert.equal(r1.body.ready, false);
  assert.match(calls.at(-1).input, /Current job draft/);
  assert.match(calls.at(-1).system, /Never invent facts/);

  next = { reply: 'Here is the draft.', draft: { company: 'Acme', description: 'You will build Angular apps — fast.', requirements: ['5+ years Angular'], category: 'nonsense', type: 'weekly', salaryMin: 3000000, salaryMax: 2000000 }, ready: true };
  const r2 = await api(t.base, 'POST', '/api/recruiter/job-ai', { messages: [{ role: 'user', text: 'Senior Angular dev in Pune' }, { role: 'assistant', text: 'Which company?' }, { role: 'user', text: 'Acme' }], draft: r1.body.draft }, partner.token);
  assert.equal(r2.body.ready, true);
  assert.equal(r2.body.draft.title, 'Senior Angular Developer', 'kept');
  assert.equal(r2.body.draft.category, 'tech', 'invalid value replaced');
  assert.equal(r2.body.draft.type, 'full-time');
  assert.equal(r2.body.draft.salaryMin, 2000000, 'min and max put in order');
  assert.ok(!r2.body.draft.description.includes('—'), 'no long dashes');
});

test('the last message must be the recruiter’s', async () => {
  const r = await api(t.base, 'POST', '/api/recruiter/job-ai', { messages: [{ role: 'assistant', text: 'hi' }] }, partner.token);
  assert.equal(r.status, 400);
});

test('cleanDraft keeps only job fields', () => {
  const d = cleanDraft({ title: ' X ', hack: 1, skills: 'not a list', remote: 'yes' });
  assert.equal(d.title, 'X');
  assert.equal(d.hack, undefined);
  assert.deepEqual(d.skills, []);
  assert.equal(d.remote, false);
});

test('mail writer: writes a status email with tags, keeps what it left empty, staff only', async () => {
  const blocked = await api(t.base, 'POST', '/api/recruiter/mail-ai', { messages: [{ role: 'user', text: 'hi' }] }, member.token);
  assert.equal(blocked.status, 403);
  next = { reply: 'Here is a warm interview invite.', suggestions: ['More formal', 'Shorter'], ready: true,
    draft: { subject: 'Interview for {{job_title}} at {{company}}', body: 'Hi {{first_name}},\n\n\n\nGood news — you are invited.\n\n{{note}}\n\n{{partner_name}}' } };
  const r = await api(t.base, 'POST', '/api/recruiter/mail-ai', {
    messages: [{ role: 'user', text: 'Invite them to an interview, friendly' }],
    status: 'Interview', draft: { subject: 'Old', body: 'Old body', button: 'View my application' },
  }, partner.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.draft.subject, 'Interview for {{job_title}} at {{company}}');
  assert.ok(!r.body.draft.body.includes('—'), 'no long dashes');
  assert.ok(!/\n{3,}/.test(r.body.draft.body), 'no runs of blank lines');
  assert.equal(r.body.draft.button, 'View my application', 'button kept when the model left it out');
  assert.equal(r.body.ready, true);
  assert.deepEqual(r.body.suggestions, ['More formal', 'Shorter']);
  assert.match(calls.at(-1).system, /no-reply/);
  assert.match(calls.at(-1).input, /status becomes: Interview/);
});
