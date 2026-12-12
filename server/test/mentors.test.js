// Mentors: directory, booking with a unique meet link, emails to both sides
// (with a calendar invite), accept, reminder, auto-complete, ratings, admin view.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';
import { sessionIcs } from '../src/mentors.js';

const sent = [];
const mailer = {
  configured: true,
  kind: 'test',
  async send(m) { sent.push(m); return { delivered: true }; },
  async verify() { return { ok: true }; },
};
const mailsTo = (email) => sent.filter((m) => m.to === email);

let t;
let mentor;
let mentee;
let other;
let admin;
const inHours = (h) => { const d = new Date(Date.now() + h * 3600_000); d.setSeconds(0, 0); return d.toISOString(); };

before(async () => {
  t = await startTestApp({ mailer, config: { appUrl: 'https://huddlex.test', mentorTickMs: 0 } });
  mentor = await registerUser(t.base, 'Kavya Mentor');
  mentee = await registerUser(t.base, 'Priya Mentee');
  other = await registerUser(t.base, 'Nosy Other');
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  await completeProfile(t.base, mentor.token, { headline: 'Staff Frontend Architect', mentor: true });
  await completeProfile(t.base, mentee.token, { headline: 'Frontend Developer', skills: ['Angular', 'RxJS'] });
});
after(() => t.app.close());

test('only mentors can open the Mentor Studio', async () => {
  assert.equal((await api(t.base, 'GET', '/api/mentor/studio', null, mentee.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', '/api/mentor/studio/settings', { tracks: ['cv'] }, mentee.token)).status, 403);
  assert.equal((await api(t.base, 'GET', '/api/mentor/studio', null)).status, 401);
  const res = await api(t.base, 'GET', '/api/mentor/studio', null, mentor.token);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.settings.tracks, []);
});

let slotA;
let slotB;
test('a mentor publishes tracks and slots; the directory shows them', async () => {
  slotA = inHours(30);
  slotB = inHours(50);
  const saved = await api(t.base, 'PUT', '/api/mentor/studio/settings', { tracks: ['frontend', 'cv', 'nope'], slots: [slotA, slotB, inHours(-5)], tz: 'Asia/Kolkata' }, mentor.token);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.settings.tracks, ['frontend', 'cv']);
  assert.deepEqual(saved.body.openSlots, [slotA, slotB]); // the past slot is dropped
  const list = await api(t.base, 'GET', '/api/mentors', null, mentee.token);
  const k = list.body.mentors.find((m) => m.userId === mentor.user.id);
  assert.ok(k, 'mentor listed');
  assert.deepEqual(k.nextSlots, [slotA, slotB]);
  assert.equal((await api(t.base, 'GET', '/api/mentors?category=ai', null, mentee.token)).body.mentors.some((m) => m.userId === mentor.user.id), false);
  assert.equal((await api(t.base, 'GET', '/api/mentors?q=architect', null, mentee.token)).body.mentors.length, 1);
});

let session;
test('booking makes a unique meet link and emails both sides at once', async () => {
  sent.length = 0;
  const bad = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'ai', startAt: slotA }, mentee.token);
  assert.equal(bad.status, 400, JSON.stringify(bad.body)); // not one of the mentor's tracks
  const self = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'cv', startAt: slotA }, mentor.token);
  assert.equal(self.status, 400);
  const res = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'frontend', startAt: slotA, goal: 'Mock interview for a senior Angular role', ats: 82, tz: 'Asia/Kolkata' }, mentee.token);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  session = res.body.session;
  assert.equal(session.status, 'pending');
  assert.match(session.joinUrl, /^https:\/\/huddlex\.test\/r\/session-[a-f0-9]{18}$/);
  assert.deepEqual(res.body.emailed, { mentee: true, mentor: true });

  const toMentee = mailsTo(mentee.user.email);
  const toMentor = mailsTo(mentor.user.email);
  assert.equal(toMentee.length, 1);
  assert.equal(toMentor.length, 1);
  assert.match(toMentee[0].subject, /Request sent: Frontend 1:1 with Kavya Mentor/);
  assert.ok(toMentee[0].text.includes(session.joinUrl));
  assert.equal(toMentee[0].attachments[0].filename, 'huddlex-session.ics');
  assert.match(toMentee[0].attachments[0].content, /BEGIN:VEVENT[\s\S]*DTSTART:\d{8}T\d{6}Z/);
  assert.match(toMentor[0].subject, /New 1:1 request: Priya Mentee/);
  assert.ok(toMentor[0].text.includes('Smart CV ATS score: 82/100'));
  assert.ok(toMentor[0].text.includes(`/mentor/studio?accept=${session.id}`));
  assert.ok(toMentor[0].text.includes(session.joinUrl));

  // The slot is gone from the directory, and can't be booked twice.
  const again = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'cv', startAt: slotA }, other.token);
  assert.equal(again.status, 409);
  const k = (await api(t.base, 'GET', '/api/mentors', null, other.token)).body.mentors.find((m) => m.userId === mentor.user.id);
  assert.deepEqual(k.nextSlots, [slotB]);
});

test('the request shows in the Mentor Studio; only the mentor answers it', async () => {
  const studio = await api(t.base, 'GET', '/api/mentor/studio', null, mentor.token);
  const req = studio.body.sessions.find((s) => s.id === session.id);
  assert.equal(req.status, 'pending');
  assert.equal(req.joinUrl, session.joinUrl);
  assert.equal(studio.body.stats.pending, 1);
  const cv = await api(t.base, 'GET', `/api/mentor/sessions/${session.id}/mentee`, null, mentor.token);
  assert.equal(cv.status, 200);
  assert.deepEqual(cv.body.mentee.skills, ['Angular', 'RxJS']);
  assert.equal((await api(t.base, 'GET', `/api/mentor/sessions/${session.id}/mentee`, null, mentee.token)).status, 403);
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/accept`, {}, mentee.token)).status, 403);
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/accept`, {}, other.token)).status, 404);
  sent.length = 0;
  const ok = await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/accept`, {}, mentor.token);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.session.status, 'confirmed');
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/accept`, {}, mentor.token)).status, 409);
  assert.match(mailsTo(mentee.user.email)[0].subject, /^Confirmed: 1:1 with Kavya Mentor/);
  assert.match(mailsTo(mentor.user.email)[0].subject, /^Confirmed: 1:1 with Priya Mentee/);
  // One-click calendar links (an attached .ics alone often won't open in Gmail or on phones).
  const confirmed = mailsTo(mentee.user.email)[0];
  const g = confirmed.html.match(/href="(https:\/\/calendar\.google\.com\/calendar\/render\?[^"]+)"/);
  assert.ok(g, 'Google Calendar link in the email');
  const q = new URL(g[1].replace(/&amp;/g, '&')).searchParams;
  assert.equal(q.get('action'), 'TEMPLATE');
  assert.match(q.get('dates'), /^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);
  assert.match(q.get('details'), /Join the video call: http/);
  assert.match(confirmed.html, /href="https:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?/);
  assert.match(confirmed.text, /Add to Google Calendar: https:\/\/calendar\.google\.com/);
  assert.match(mailsTo(mentee.user.email)[0].attachments[0].content, /STATUS:CONFIRMED/);
  const mine = await api(t.base, 'GET', '/api/mentors/sessions', null, mentee.token);
  assert.equal(mine.body.sessions[0].as, 'mentee');
  assert.equal(mine.body.sessions[0].joinUrl, session.joinUrl);
});

test('a reminder with the join link goes to both once, before the start', async () => {
  const start = new Date(session.startAt).getTime();
  sent.length = 0;
  assert.equal((await t.app.mentors.tick(start - 3 * 3600_000)).reminded, 0); // too early
  assert.equal((await t.app.mentors.tick(start - 30 * 60_000)).reminded, 1);
  assert.equal((await t.app.mentors.tick(start - 20 * 60_000)).reminded, 0); // once only
  for (const who of [mentee, mentor]) {
    const m = mailsTo(who.user.email);
    assert.equal(m.length, 1);
    assert.match(m[0].subject, /^Starts in 30 minutes: 1:1 with/);
    assert.ok(m[0].text.includes(session.joinUrl));
  }
});

test('no rating before the session is done; after it ends both get a rate email', async () => {
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/rate`, { stars: 5 }, mentee.token)).status, 409);
  const start = new Date(session.startAt).getTime();
  sent.length = 0;
  const r = await t.app.mentors.tick(start + 60 * 60_000);
  assert.equal(r.completed, 1);
  for (const who of [mentee, mentor]) {
    const m = mailsTo(who.user.email);
    assert.equal(m.length, 1);
    assert.match(m[0].subject, /Rate the session/);
    assert.ok(m[0].text.includes(`/mentors?rate=${session.id}`));
  }
});

test('mentee and mentor rate each other once; the mentor’s rating shows in the directory', async () => {
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/rate`, { stars: 6 }, mentee.token)).status, 400);
  const a = await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/rate`, { stars: 5, comment: 'Super useful' }, mentee.token);
  assert.equal(a.status, 200);
  assert.deepEqual(a.body.session.ratings.mentor, { stars: 5, comment: 'Super useful' });
  assert.equal((await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/rate`, { stars: 4 }, mentee.token)).status, 409);
  const b = await api(t.base, 'POST', `/api/mentors/sessions/${session.id}/rate`, { stars: 4, comment: 'Well prepared' }, mentor.token);
  assert.equal(b.body.session.ratings.mentee.stars, 4);
  const k = (await api(t.base, 'GET', '/api/mentors', null, other.token)).body.mentors.find((m) => m.userId === mentor.user.id);
  assert.deepEqual(k.rating, { avg: 5, count: 1 });
  assert.equal(k.sessionsDone, 1);
});

test('decline, cancel and unanswered requests close and tell the mentee', async () => {
  const b = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'cv', startAt: slotB }, other.token);
  assert.equal(b.status, 201);
  sent.length = 0;
  const d = await api(t.base, 'POST', `/api/mentors/sessions/${b.body.session.id}/decline`, {}, mentor.token);
  assert.equal(d.body.session.status, 'declined');
  assert.match(mailsTo(other.user.email)[0].subject, /was not confirmed/);
  // the slot is free again; book and let it expire
  const c = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'cv', startAt: slotB }, other.token);
  assert.equal(c.status, 201);
  const r = await t.app.mentors.tick(new Date(slotB).getTime() + 60_000);
  assert.equal(r.expired, 1);
});

test('the admin sees every session with a summary; others can’t', async () => {
  assert.equal((await api(t.base, 'GET', '/api/admin/mentor-sessions', null, mentee.token)).status, 403);
  const res = await api(t.base, 'GET', '/api/admin/mentor-sessions', null, admin.token);
  assert.equal(res.status, 200);
  assert.equal(res.body.summary.total, 3);
  assert.deepEqual(res.body.summary.byStatus, { completed: 1, declined: 1, expired: 1 });
  assert.equal(res.body.summary.avgMentorRating, 5);
  const done = res.body.sessions.find((s) => s.id === session.id);
  assert.equal(done.reminderSent, true);
  assert.equal(done.ratings.mentee.stars, 4);
  const filtered = await api(t.base, 'GET', '/api/admin/mentor-sessions?status=completed&search=priya', null, admin.token);
  assert.equal(filtered.body.total, 1);
});

test('a calendar invite is a valid single event with an alarm', () => {
  const ics = sessionIcs({ id: 'abc', startAt: '2027-01-05T14:00:00.000Z', durationMin: 30, category: 'ai', mentorName: 'A, B', menteeName: 'C', joinUrl: 'https://x.test/r/session-1', goal: 'Line1\nLine2', status: 'confirmed' });
  assert.match(ics.content, /DTSTART:20270105T140000Z\r\nDTEND:20270105T143000Z/);
  assert.match(ics.content, /SUMMARY:huddlex 1:1 · AI Coach · A\\, B & C/);
  assert.match(ics.content, /BEGIN:VALARM\r\nTRIGGER:-PT15M/);
  assert.ok(ics.content.endsWith('END:VCALENDAR\r\n'));
});
