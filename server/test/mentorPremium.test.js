// Mentor profile page, admin-set prices, Google Calendar + Meet on accept, and an
// email for every step (to both sides, including a receipt to whoever acted).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { api, completeProfile, registerUser, startTestApp } from './helpers.js';

const sent = [];
const mailer = { configured: true, kind: 'test', async send(m) { sent.push(m); return { delivered: true }; }, async verify() { return { ok: true }; } };
const mailsTo = (email) => sent.filter((m) => m.to === email);

// A fake Google: token exchange/refresh, userinfo, create and delete events.
const google = { events: [], deleted: [] };
async function googleFetch(url, init = {}) {
  const u = String(url);
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.startsWith('https://oauth2.googleapis.com/token')) {
    const p = new URLSearchParams(init.body);
    if (p.get('grant_type') === 'authorization_code') return json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/calendar.events' });
    return json({ access_token: 'at-2', expires_in: 3600 });
  }
  if (u.includes('userinfo')) return json({ email: 'kavya.mentor@gmail.test' });
  if (u.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
    if (init.method === 'DELETE') { google.deleted.push(u); return new Response(null, { status: 204 }); }
    const body = JSON.parse(init.body);
    google.events.push({ url: u, body });
    return json({ id: 'ev123', hangoutLink: 'https://meet.google.com/abc-defg-hij', htmlLink: 'https://calendar.google.com/x' });
  }
  if (u.includes('/revoke')) return new Response(null, { status: 200 });
  throw new Error(`unexpected fetch ${u}`);
}

let t, mentor, mentee, admin;
const inHours = (h) => { const d = new Date(Date.now() + h * 3600_000); d.setSeconds(0, 0); return d.toISOString(); };
before(async () => {
  t = await startTestApp({ mailer, googleFetch, config: { appUrl: 'https://huddlex.test', mentorTickMs: 0, oauth: { google: { clientId: 'cid', clientSecret: 'csecret' } } } });
  mentor = await registerUser(t.base, 'Kavya Mentor');
  mentee = await registerUser(t.base, 'Priya Mentee');
  admin = await registerUser(t.base, 'Site Admin');
  await t.store.setRole(admin.user.id, 'super_admin');
  await completeProfile(t.base, mentor.token, { headline: 'Staff Frontend Architect', bio: 'I help frontend engineers grow.', mentor: true, skills: ['Angular'] });
  await completeProfile(t.base, mentee.token, { headline: 'Frontend Developer', skills: ['Angular'] });
  await api(t.base, 'PUT', '/api/mentor/studio/settings', { tracks: ['frontend'], slots: [inHours(30), inHours(40), inHours(50)], tz: 'Asia/Kolkata' }, mentor.token);
});
after(() => t.app.close());

test('only an admin sets a mentor’s price; the mentor is emailed; profile and directory show it', async () => {
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/price`, { amount: 999, currency: 'INR' }, mentor.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/price`, { amount: -5 }, admin.token)).status, 400);
  sent.length = 0;
  const r = await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/price`, { amount: 1499, currency: 'INR' }, admin.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.emailed, true);
  assert.match(mailsTo(mentor.user.email)[0].subject, /price is now ₹1,499 \/ session/);
  const list = await api(t.base, 'GET', '/api/admin/mentors', null, admin.token);
  assert.equal(list.body.mentors.find((m) => m.userId === mentor.user.id).price.amount, 1499);
  const dir = await api(t.base, 'GET', '/api/mentors', null, mentee.token);
  assert.equal(dir.body.mentors.find((m) => m.userId === mentor.user.id).price.label, '₹1,499 / session');
  const prof = await api(t.base, 'GET', `/api/mentors/${mentor.user.id}`, null, mentee.token);
  assert.equal(prof.status, 200);
  assert.equal(prof.body.mentor.bio, 'I help frontend engineers grow.');
  assert.equal(prof.body.mentor.price.label, '₹1,499 / session');
  assert.equal(prof.body.mentor.nextSlots.length, 3);
  assert.equal((await api(t.base, 'GET', `/api/mentors/${mentee.user.id}`, null, mentor.token)).status, 404, 'not a mentor');
  // Same price again: no second email
  sent.length = 0;
  await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/price`, { amount: 1499, currency: 'INR' }, admin.token);
  assert.equal(sent.length, 0);
});

test('a mentor connects Google; accepting puts the session in their calendar with a Meet link', async () => {
  const st = await api(t.base, 'GET', '/api/mentor/google', null, mentor.token);
  assert.deepEqual([st.body.configured, st.body.connected], [true, false]);
  const c = await api(t.base, 'POST', '/api/mentor/google/connect', {}, mentor.token);
  const authUrl = new URL(c.body.url);
  assert.equal(authUrl.searchParams.get('access_type'), 'offline');
  assert.match(authUrl.searchParams.get('scope'), /calendar\.events/);
  const cb = await fetch(`http://${t.base}/api/mentor/google/callback?code=abc&state=${encodeURIComponent(authUrl.searchParams.get('state'))}`, { redirect: 'manual' });
  assert.equal(cb.status, 302);
  assert.match(cb.headers.get('location'), /\/mentor\/studio\?google=connected$/);
  assert.equal((await api(t.base, 'GET', '/api/mentor/google', null, mentor.token)).body.email, 'kavya.mentor@gmail.test');
  // A forged state is refused
  const bad = await fetch(`http://${t.base}/api/mentor/google/callback?code=abc&state=nope`, { redirect: 'manual' });
  assert.match(bad.headers.get('location'), /google=expired/);

  sent.length = 0;
  const slots = (await api(t.base, 'GET', `/api/mentors/${mentor.user.id}`, null, mentee.token)).body.mentor.nextSlots;
  const b = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'frontend', startAt: slots[0], goal: 'Mock interview' }, mentee.token);
  assert.equal(b.status, 201);
  assert.equal(b.body.session.meetProvider, 'google');
  const req = mailsTo(mentee.user.email)[0];
  assert.match(req.text, /Google Meet link: sent when the request is accepted/);
  assert.equal(req.attachments?.length ?? 0, 0, 'no .ics with a link that will change');

  sent.length = 0;
  const a = await api(t.base, 'POST', `/api/mentors/sessions/${b.body.session.id}/accept`, {}, mentor.token);
  assert.equal(a.status, 200);
  assert.equal(a.body.session.meetUrl, 'https://meet.google.com/abc-defg-hij');
  assert.equal(a.body.session.joinUrl, 'https://meet.google.com/abc-defg-hij');
  const ev = google.events.at(-1);
  assert.match(ev.url, /conferenceDataVersion=1&sendUpdates=all/);
  assert.deepEqual(ev.body.attendees, [{ email: mentee.user.email }]);
  assert.equal(ev.body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.match(mailsTo(mentee.user.email)[0].text, /Google Meet: https:\/\/meet\.google\.com/);
  assert.match(mailsTo(mentor.user.email)[0].subject, /Confirmed/);

  // Cancel: the Google event is cancelled; both sides get an email
  sent.length = 0;
  const x = await api(t.base, 'POST', `/api/mentors/sessions/${b.body.session.id}/cancel`, {}, mentee.token);
  assert.equal(x.body.session.status, 'cancelled');
  assert.match(google.deleted.at(-1), /events\/ev123\?sendUpdates=all/);
  assert.match(mailsTo(mentor.user.email)[0].subject, /^Cancelled: 1:1 with Priya Mentee/);
  assert.match(mailsTo(mentee.user.email)[0].subject, /^You cancelled: 1:1 with Kavya Mentor/);
});

test('every step emails both people: decline and an unanswered request', async () => {
  const slots = (await api(t.base, 'GET', `/api/mentors/${mentor.user.id}`, null, mentee.token)).body.mentor.nextSlots;
  const b = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'frontend', startAt: slots[0] }, mentee.token);
  sent.length = 0;
  await api(t.base, 'POST', `/api/mentors/sessions/${b.body.session.id}/decline`, {}, mentor.token);
  assert.match(mailsTo(mentee.user.email)[0].subject, /was not confirmed/);
  assert.match(mailsTo(mentor.user.email)[0].subject, /^You declined/);
  const c = await api(t.base, 'POST', '/api/mentors/book-session', { mentorId: mentor.user.id, category: 'frontend', startAt: slots[1] }, mentee.token);
  sent.length = 0;
  await t.app.mentors.tick(new Date(c.body.session.startAt).getTime() + 60_000);
  assert.match(mailsTo(mentee.user.email)[0].subject, /was not confirmed/);
  assert.match(mailsTo(mentor.user.email)[0].subject, /^Closed: unanswered 1:1 request/);
});

test('disconnecting Google goes back to the huddlex room', async () => {
  assert.equal((await api(t.base, 'DELETE', '/api/mentor/google', null, mentor.token)).status, 200);
  assert.equal((await api(t.base, 'GET', '/api/mentor/google', null, mentor.token)).body.connected, false);
});

test('admin verifies a mentor (blue tick) and the mentor is emailed; removing it emails too', async () => {
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/verified`, { verified: true }, mentor.token)).status, 403);
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/verified`, { verified: 'yes' }, admin.token)).status, 400);
  sent.length = 0;
  const on = await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/verified`, { verified: true }, admin.token);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.emailed, true);
  assert.match(mailsTo(mentor.user.email)[0].subject, /verified huddlex mentor/);
  assert.equal((await api(t.base, 'GET', `/api/mentors/${mentor.user.id}`, null, mentee.token)).body.mentor.verified, true);
  assert.equal((await api(t.base, 'GET', '/api/mentors', null, mentee.token)).body.mentors.find((m) => m.userId === mentor.user.id).verified, true);
  // Saving the same value again sends nothing.
  sent.length = 0;
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/verified`, { verified: true }, admin.token)).body.emailed, false);
  assert.equal(sent.length, 0);
  const off = await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/verified`, { verified: false }, admin.token);
  assert.equal(off.body.emailed, true);
  assert.match(mailsTo(mentor.user.email)[0].subject, /verification was removed/);
  assert.equal((await api(t.base, 'GET', '/api/admin/mentors', null, admin.token)).body.mentors.find((m) => m.userId === mentor.user.id).verified, false);
});

test('admin opens and closes slots on a mentor’s behalf; one email lists the changes; members can book them', async () => {
  assert.equal((await api(t.base, 'GET', `/api/admin/mentors/${mentor.user.id}/slots`, null, mentee.token)).status, 403);
  const before = await api(t.base, 'GET', `/api/admin/mentors/${mentor.user.id}/slots`, null, admin.token);
  assert.equal(before.status, 200, JSON.stringify(before.body));
  assert.equal(before.body.settings.tz, 'Asia/Kolkata');
  const keep = before.body.settings.slots.filter((x) => !before.body.booked.includes(x));
  const added = inHours(70);
  sent.length = 0;
  const r = await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/slots`, { slots: [...keep.slice(1), added], accepting: true }, admin.token);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.opened, 1);
  assert.equal(r.body.closed, 1);
  assert.equal(r.body.emailed, true);
  const mail = mailsTo(mentor.user.email);
  assert.equal(mail.length, 1, 'one email for the whole change');
  assert.match(mail[0].subject, /opened 1 slot for you/);
  assert.match(mail[0].text, /Closed:/);
  assert.match(mail[0].text, /IST|GMT\+5:30/, 'times in the mentor’s own time zone');
  const prof = await api(t.base, 'GET', `/api/mentors/${mentor.user.id}`, null, mentee.token);
  assert.ok(prof.body.mentor.nextSlots.includes(added), 'the new slot is bookable');
  assert.equal((await api(t.base, 'PUT', `/api/admin/mentors/${mentor.user.id}/slots`, { slots: ['not a date'] }, admin.token)).status, 400);
});
