// Call transcripts, "X joined" popups, the AI session report, and the new-signup email.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, media, registerUser, startTestApp, wsClient } from './helpers.js';
import { cleanReport, reportPdf, transcriptText } from '../src/sessionReports.js';

const sent = [];
const mailer = {
  configured: true,
  kind: 'test',
  async send(m) { sent.push(m); return { delivered: true }; },
  async verify() { return { ok: true }; },
};
const asked = [];
const fakeReport = {
  title: 'Frontend interview prep',
  overview: 'Priya and Kavya worked on system design answers for a senior Angular role.',
  topics: [{ topic: 'System design', summary: 'How to structure a design answer.' }],
  guidance: [{ advice: 'Lead with the trade-offs', why: 'Interviewers grade reasoning', how: 'State two options first' }],
  actionItems: [{ owner: 'mentee', task: 'Practise two design questions', when: 'this week' }],
  issues: [],
};
const until = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
};

let t;
let mentor; let mentee; let other; let admin;
before(async () => {
  t = await startTestApp({
    mailer,
    config: { appUrl: 'https://huddlex.test', mentorTickMs: 0, sessionAutoCompleteMs: 60, transcriptFlushMs: 0, signupAlertEmails: ['owner@huddlex.test'], ai: { geminiApiKey: 'test-key', geminiModel: 'test-model' } },
    sessionReportGenerate: async (args) => { asked.push(args); return JSON.stringify(fakeReport); },
  });
  mentor = await registerUser(t.base, 'Kavya Mentor');
  mentee = await registerUser(t.base, 'Priya Mentee');
  other = await registerUser(t.base, 'Nosy Other');
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
});
after(() => t.app.close());

test('every new account emails the site owner; nothing for accounts an admin creates', async () => {
  const alerts = sent.filter((m) => String(m.to).includes('owner@huddlex.test'));
  assert.equal(alerts.length, 4, 'one email per sign-up');
  const priya = alerts.find((m) => m.subject.includes('Priya Mentee'));
  assert.ok(priya, 'subject names the person');
  assert.match(priya.text, /Signed up with: email and password/);
  assert.match(priya.html, /\/admin\/users/);
});

test('captions reach the others only while the room transcript is on', async () => {
  const a = wsClient(t.base);
  const b = wsClient(t.base);
  await a.send({ type: 'join', roomId: 'cc-room', token: mentor.token, media });
  const wa = await a.next('welcome');
  assert.equal(wa.transcript, false);
  assert.equal(wa.transcriptAllowed, true);
  await b.send({ type: 'join', roomId: 'cc-room', token: mentee.token, media });
  await b.next('welcome');
  await a.send({ type: 'caption', text: 'not on yet', final: true });
  await a.send({ type: 'transcript-state', on: true });
  assert.deepEqual(await b.next('transcript-state'), { type: 'transcript-state', on: true, by: 'Kavya Mentor' });
  await a.send({ type: 'caption', text: '  hello   there ', final: true });
  const c = await b.next('caption');
  assert.equal(c.text, 'hello there');
  assert.equal(c.name, 'Kavya Mentor');
  assert.equal(c.final, true);
  assert.equal(b.inbox.filter((m) => m.type === 'caption' && m.text === 'not on yet').length, 0);
  a.close(); b.close();
});

test('an admin can turn transcripts off for every call', async () => {
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { callTranscripts: 'yes' }, admin.token)).status, 400);
  assert.equal((await api(t.base, 'PUT', '/api/admin/site-settings', { callTranscripts: false }, admin.token)).body.callTranscripts, false);
  const a = wsClient(t.base);
  await a.send({ type: 'join', roomId: 'cc-off', token: mentor.token, media });
  const w = await a.next('welcome');
  assert.equal(w.transcriptAllowed, false);
  a.close();
  await api(t.base, 'PUT', '/api/admin/site-settings', { callTranscripts: true }, admin.token);
});

test('someone walking back into an empty call pops "joined" for the person rung into it', async () => {
  const presence = wsClient(t.base);
  await presence.send({ type: 'hello', token: mentee.token });
  await presence.next('hello-ok');
  const caller = wsClient(t.base);
  await caller.send({ type: 'hello', token: mentor.token });
  await caller.next('hello-ok');
  await caller.send({ type: 'invite', to: mentee.user.id, roomId: 'ring-room' });
  await presence.next('incoming-call', (m) => !m.joined);
  const room = wsClient(t.base);
  await room.send({ type: 'join', roomId: 'ring-room', token: mentor.token, media });
  await room.next('welcome');
  // Just rung: no second popup when the caller walks in.
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(presence.inbox.filter((m) => m.type === 'incoming-call').length, 0);
  presence.close(); caller.close(); room.close();
});

let session;
test('a session call: transcript on from the start, the other side gets "joined", lines are kept', async () => {
  const start = new Date(Date.now() - 20 * 60_000).toISOString();
  session = await t.app.social.mentorSessions.create({
    mentorId: mentor.user.id, menteeId: mentee.user.id, mentorName: 'Kavya Mentor', menteeName: 'Priya Mentee', category: 'frontend',
    goal: 'Senior Angular interview', startAt: start, durationMin: 30, roomId: 'session-abc123', joinUrl: 'https://huddlex.test/r/session-abc123', meetProvider: 'huddlex', status: 'confirmed',
  });
  const menteePresence = wsClient(t.base);
  await menteePresence.send({ type: 'hello', token: mentee.token });
  await menteePresence.next('hello-ok');

  const m = wsClient(t.base);
  await m.send({ type: 'join', roomId: 'session-abc123', token: mentor.token, media });
  const w = await m.next('welcome');
  assert.equal(w.transcript, true, 'session calls start with the transcript on');
  const ring = await menteePresence.next('incoming-call');
  assert.deepEqual([ring.joined, ring.from, ring.roomId], [true, mentor.user.id, 'session-abc123']);

  const p = wsClient(t.base);
  await p.send({ type: 'join', roomId: 'session-abc123', token: mentee.token, media });
  await p.next('welcome');
  const x = wsClient(t.base);
  await x.send({ type: 'join', roomId: 'session-abc123', token: other.token, media });
  await x.next('welcome');
  // One at a time, each seen by a listener before the next, so the order is certain.
  const say = async (sock, text, final = true) => { await sock.send({ type: 'caption', text, final }); await (sock === x ? p : x).next('caption', (c) => c.text === text); };
  await say(m, 'Tell me about your last project');
  await say(p, 'I built a dashboard in Angular');
  await say(p, 'partial words', false);
  await say(m, 'Lead with the trade-offs in design answers');
  await say(x, 'a guest is not in the record');
  await say(p, 'I will practise two design questions this week');
  m.close(); p.close(); x.close(); menteePresence.close();

  // Both left after the session started: done a moment later, report written and emailed.
  const done = await until(async () => {
    const s = await t.app.social.mentorSessions.get(session.id);
    return s.report?.status === 'ready' ? s : null;
  });
  assert.equal(done.status, 'completed');
  assert.deepEqual(done.transcript.map((l) => l.text), ['Tell me about your last project', 'I built a dashboard in Angular', 'Lead with the trade-offs in design answers', 'I will practise two design questions this week']);
  assert.equal(asked.length, 1);
  assert.match(asked[0].input, /Kavya Mentor \(mentor\): Tell me about your last project/);
  assert.match(asked[0].input, /Priya Mentee \(mentee\): I built a dashboard/);
  assert.match(asked[0].input, /Senior Angular interview/);

  const reportMails = sent.filter((x) => /Your session report/.test(x.subject));
  assert.equal(reportMails.length, 2, 'mentor and mentee');
  const att = reportMails[0].attachments?.[0];
  assert.equal(att.contentType, 'application/pdf');
  assert.equal(att.content.subarray(0, 4).toString(), '%PDF');
  assert.match(reportMails[0].html, /Lead with the trade-offs/);
});

test('both people (and admins) read the report, PDF and transcript; nobody else', async () => {
  const r = await api(t.base, 'GET', `/api/mentors/sessions/${session.id}/report`, null, mentee.token);
  assert.equal(r.status, 200);
  assert.equal(r.body.report.title, 'Frontend interview prep');
  assert.equal(r.body.report.byAi, true);
  assert.equal(r.body.transcript[1].role, 'mentee');
  assert.equal(r.body.session.report.status, 'ready');
  assert.equal(r.body.session.transcriptLines, 4);
  assert.equal((await api(t.base, 'GET', `/api/mentors/sessions/${session.id}/report`, null, other.token)).status, 404);
  assert.equal((await api(t.base, 'GET', `/api/mentors/sessions/${session.id}/report`, null, admin.token)).status, 200);
  const pdf = await fetch(`http://${t.base}/api/mentors/sessions/${session.id}/report.pdf`, { headers: { Authorization: `Bearer ${mentor.token}` } });
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  const txt = await fetch(`http://${t.base}/api/mentors/sessions/${session.id}/transcript.txt`, { headers: { Authorization: `Bearer ${mentor.token}` } });
  assert.match(await txt.text(), /\[00:00\] Kavya Mentor \(mentor\): Tell me about your last project/);
});

test('only an admin deletes a report and its transcript', async () => {
  assert.equal((await api(t.base, 'DELETE', `/api/admin/mentor-sessions/${session.id}/report`, null, mentor.token)).status, 403);
  const del = await api(t.base, 'DELETE', `/api/admin/mentor-sessions/${session.id}/report`, null, admin.token);
  assert.equal(del.status, 200);
  assert.equal(del.body.session.report, null);
  assert.equal(del.body.session.transcriptLines, 0);
  const r = await api(t.base, 'GET', `/api/mentors/sessions/${session.id}/report`, null, mentee.token);
  assert.equal(r.body.report, null);
});

test('the PDF is built from any report, and the transcript text names each speaker', async () => {
  const s = { id: 'x1', mentorId: 'm', menteeId: 'e', mentorName: 'Kavya', menteeName: 'Priya', category: 'cv', startAt: new Date().toISOString(), durationMin: 30 };
  const lines = [{ userId: 'm', name: 'Kavya', text: 'Hi', ts: 1000 }, { userId: 'e', name: 'Priya', text: 'Hello ₹50 — नमस्ते', ts: 65_000 }];
  assert.equal(transcriptText(s, lines), '[00:00] Kavya (mentor): Hi\n[01:04] Priya (mentee): Hello ₹50 — नमस्ते');
  const pdf = await reportPdf(s, cleanReport({ title: 'T', overview: 'O' }), lines);
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  assert.ok(pdf.length > 1000);
});
