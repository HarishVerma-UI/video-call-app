// Video call extras: face looks (Soft / Hard), the room transcript with live captions and
// "Save transcript", "X joined" notices, the "X joined the call · Join / Not now" popup for a
// mentor session, and the admin switch that turns transcripts off.
const { test, expect } = require('@playwright/test');
const { signInAsAdmin } = require('./career-helpers');
const { registerUser, authHeaders } = require('./helpers');

test.describe.configure({ timeout: 120_000 });
test.use({
  launchOptions: { slowMo: 0, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
  permissions: ['camera', 'microphone'],
});

/** Speech-to-text stand-in: window.__say(text) gives the app a final result, like the browser would. */
function fakeSpeech() {
  class FakeRecognition {
    constructor() { this.onresult = null; this.onend = null; this.onerror = null; }
    start() { window.__rec = this; }
    stop() { this.onend?.(); }
    abort() { if (window.__rec === this) window.__rec = null; }
  }
  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
  window.__say = (text) => {
    if (!window.__rec) return false;
    window.__rec.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] });
    return true;
  };
}

async function member(browser, request, name) {
  const who = await registerUser(request, name);
  const ctx = await browser.newContext();
  await ctx.addInitScript(fakeSpeech);
  const page = await ctx.newPage();
  // Signed in the way the app stores a session (keeps the run fast and under the code limits).
  await page.goto('/login');
  await page.evaluate((x) => localStorage.setItem('huddle:session', JSON.stringify(x)), { token: who.token, user: who.user, expiresAt: who.expiresAt });
  await page.goto('/');
  await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
  return { ...who, ctx, page };
}
async function enterRoom(page, roomId) {
  await page.goto(`/r/${roomId}`);
  await page.getByTestId('join-now').click();
  await expect(page.getByTestId('tile-local')).toBeVisible({ timeout: 20_000 });
}
const say = async (page, text) => {
  await page.waitForFunction(() => !!window.__rec, null, { timeout: 10_000 });
  expect(await page.evaluate((t) => window.__say(t), text)).toBe(true);
};

test.describe('Video call extras', () => {
  test('face looks, a shared transcript with captions, save it, and join/leave notices', async ({ browser, request }, info) => {
    const A = await member(browser, request, 'Asha Look');
    const B = await member(browser, request, 'Bala Look');
    const room = `fx-${Date.now().toString(36)}`;
    await enterRoom(A.page, room);
    await enterRoom(B.page, room);
    await expect(A.page.getByTestId('tile-remote')).toBeVisible({ timeout: 20_000 });
    await expect(A.page.locator('.toast')).toContainText(`${B.user.name} joined`);

    // Soft look: what everyone receives is the filtered canvas track; Natural goes back to the camera.
    await A.page.getByTestId('btn-effects').click();
    await expect(A.page.getByTestId('look-menu')).toBeVisible();
    await A.page.getByTestId('look-soft').click();
    await expect.poll(() => A.page.evaluate(() => window.__call.outgoingVideoTrack?.constructor?.name)).toBe('CanvasCaptureMediaStreamTrack');
    await A.page.getByTestId('btn-effects').click();
    await expect(A.page.getByTestId('look-soft')).toHaveAttribute('aria-checked', 'true');
    await A.page.getByTestId('look-hard').click();
    await expect.poll(() => A.page.evaluate(() => window.__call.outgoingVideoTrack?.constructor?.name)).toBe('CanvasCaptureMediaStreamTrack');
    await A.page.getByTestId('btn-effects').click();
    await A.page.getByTestId('look-off').click();
    await expect.poll(() => A.page.evaluate(() => window.__call.outgoingVideoTrack?.constructor?.name)).toBe('MediaStreamTrack');

    // Transcript: off until someone turns it on, then on for everyone.
    await expect(B.page.getByTestId('transcript-banner')).toHaveCount(0);
    await A.page.getByTestId('btn-transcript').click();
    await A.page.getByTestId('transcript-toggle').check();
    await expect(A.page.getByTestId('transcript-banner')).toBeVisible();
    await expect(B.page.getByTestId('transcript-banner')).toBeVisible();
    await expect(B.page.locator('.toast')).toContainText(`${A.user.name} turned the transcript on`);

    await say(A.page, 'Hello from Asha about the roadmap');
    await expect(B.page.getByTestId('captions')).toContainText('Hello from Asha about the roadmap');
    await say(B.page, 'Thanks, I will share the notes');
    await expect(A.page.getByTestId('transcript-lines')).toContainText('Hello from Asha about the roadmap');
    await expect(A.page.getByTestId('transcript-lines')).toContainText('Thanks, I will share the notes');
    await expect(A.page.getByTestId('transcript-lines').locator('.tx-line--self')).toContainText('You');
    await say(B.page, 'And the captions show at the bottom');
    await A.page.screenshot({ path: info.outputPath('call-desktop.png') });
    await B.page.setViewportSize({ width: 390, height: 844 });
    await B.page.getByTestId('btn-effects').click();
    await B.page.screenshot({ path: info.outputPath('call-phone-effects.png') });
    await B.page.getByTestId('btn-effects').click();
    await expect.poll(() => B.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

    // Save transcript: a text file with both people's lines.
    const [download] = await Promise.all([A.page.waitForEvent('download'), A.page.getByTestId('transcript-save').click()]);
    expect(download.suggestedFilename()).toMatch(/^huddlex-transcript-.*\.txt$/);
    const text = require('node:fs').readFileSync(await download.path(), 'utf8');
    expect(text).toContain('Asha Look');
    expect(text).toContain(`${B.user.name}: Thanks, I will share the notes`);

    // Muted: your speech isn't listened to.
    await A.page.getByTestId('btn-mic').click();
    await expect.poll(() => A.page.evaluate(() => !!window.__rec)).toBe(false);

    await B.page.getByTestId('btn-leave').click();
    await expect(A.page.locator('.toast')).toContainText(`${B.user.name} left`);
    await A.ctx.close(); await B.ctx.close();
  });

  test('a mentor session call: the mentee gets "joined the call" and joins; the transcript is on from the start', async ({ browser, request }) => {
    const mentor = await member(browser, request, 'Kavya Session');
    const mentee = await member(browser, request, 'Priya Session');
    const profile = { headline: 'Frontend Engineer', bio: 'Builds web apps.', location: 'Bengaluru', skills: ['Angular'], experience: [{ title: 'Engineer', company: 'Acme' }], education: [{ school: 'IIT', degree: 'B.Tech' }] };
    expect((await request.put('/api/profile', { headers: authHeaders(mentor.token), data: { ...profile, mentor: true } })).status()).toBe(200);
    const slot = new Date(Date.now() + 8 * 60_000); slot.setSeconds(0, 0);
    expect((await request.put('/api/mentor/studio/settings', { headers: authHeaders(mentor.token), data: { tracks: ['frontend'], slots: [slot.toISOString()] } })).status()).toBe(200);
    const booked = await request.post('/api/mentors/book-session', { headers: authHeaders(mentee.token), data: { mentorId: mentor.user.id, category: 'frontend', startAt: slot.toISOString(), goal: 'System design' } });
    expect(booked.status()).toBe(201);
    const { session } = await booked.json();
    expect((await request.post(`/api/mentors/sessions/${session.id}/accept`, { headers: authHeaders(mentor.token), data: {} })).status()).toBe(200);

    // The mentee is just using the app; the mentor walks into the session room.
    await mentee.page.getByTestId('rail-jobs').click();
    await enterRoom(mentor.page, session.roomId);
    await expect(mentor.page.getByTestId('transcript-banner')).toContainText('session report');
    const popup = mentee.page.getByRole('dialog', { name: `${mentor.user.name} joined the call` });
    await expect(popup).toBeVisible({ timeout: 15_000 });
    await expect(popup).toContainText('joined the call and is waiting for you');
    await popup.getByTestId('incoming-accept').click();
    await expect(mentee.page).toHaveURL(new RegExp(`/r/${session.roomId}$`));
    await expect(mentee.page.getByTestId('tile-local')).toBeVisible({ timeout: 20_000 }); // straight into the call
    await expect(mentor.page.getByTestId('tile-remote')).toBeVisible({ timeout: 20_000 });
    await expect(mentee.page.getByTestId('transcript-banner')).toBeVisible();
    await mentor.ctx.close(); await mentee.ctx.close();
  });

  test('an admin turns call transcripts off: no Transcript button in calls', async ({ page, browser, request }) => {
    await signInAsAdmin(page);
    await page.goto('/admin');
    await page.locator('.aa-nav__item', { hasText: 'Site settings' }).click();
    const sw = page.getByTestId('site-transcripts');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('site-reports')).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await page.getByTestId('confirm-ok').click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    try {
      const A = await member(browser, request, 'Nora NoText');
      await enterRoom(A.page, `nt-${Date.now().toString(36)}`);
      await expect(A.page.getByTestId('btn-chat')).toBeVisible();
      await expect(A.page.getByTestId('btn-transcript')).toHaveCount(0);
      await A.ctx.close();
    } finally {
      await sw.click();
      await page.getByTestId('confirm-ok').click();
      await expect(sw).toHaveAttribute('aria-checked', 'true');
    }
  });
});
