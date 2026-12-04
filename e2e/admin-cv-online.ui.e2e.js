// Admin creates a profile from a CV (the member signs in with an email code),
// the green online dot on connections, the admin's "Online now", and the
// notifications panel on a phone.
const { test, expect } = require('@playwright/test');
const { signInAsAdmin, signInWithCode, signUpAndSignIn, textCv } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });

test('admin uploads a CV → profile is created → the member signs in with a code', async ({ page, browser }) => {
  await signInAsAdmin(page);
  await page.goto('/admin');
  await expect(page.getByTestId('admin-online')).toBeVisible();
  await page.getByRole('button', { name: 'Create from CV' }).click();
  await page.getByTestId('cv-create-file').setInputFiles({ name: 'Rahul Verma CV.txt', mimeType: 'text/plain', buffer: textCv() });
  await expect(page.getByTestId('cv-create-note')).toContainText('Rahul Verma CV.txt');
  await expect(page.getByTestId('cv-name')).toHaveValue('Rahul Verma');
  await expect(page.getByTestId('cv-skills')).toHaveValue(/Zendesk/);
  const email = `rahul-${Date.now()}@example.com`;
  await page.getByTestId('cv-email').fill(email);
  await page.getByTestId('cv-create-submit').click();
  const done = page.getByTestId('cv-create-done');
  await expect(done).toContainText('Profile created for Rahul Verma');
  await expect(done).toContainText('CV attached');

  // The member signs in with the email; no password ever set.
  const ctx = await browser.newContext();
  const mp = await ctx.newPage();
  await signInWithCode(mp, email);
  await expect(mp.getByTestId('rail-feed')).toBeVisible({ timeout: 10_000 });
  const me = await mp.evaluate(async () => {
    const { token } = JSON.parse(localStorage.getItem('huddle:session'));
    return (await fetch('/api/profile/me', { headers: { Authorization: `Bearer ${token}` } })).json();
  });
  expect(me.profile.hasCv).toBe(true);
  expect(me.profile.skills).toContain('Zendesk');
  await ctx.close();
});

test('a connection who is online shows a green dot', async ({ page, request, browser }) => {
  const a = await signUpAndSignIn(page, request, 'Online Ana');
  const ctx = await browser.newContext();
  const bp = await ctx.newPage();
  const b = await signUpAndSignIn(bp, request, 'Watcher Ben');
  const auth = (t) => ({ headers: { Authorization: `Bearer ${t}` } });
  expect((await request.post(`/api/connections/${a.user.id}/request`, { ...auth(b.token), data: {} })).status()).toBeLessThan(300);
  expect((await request.post(`/api/connections/${b.user.id}/accept`, { ...auth(a.token), data: {} })).status()).toBeLessThan(300);

  // Ana has the app open (presence connected); Ben opens his network.
  await bp.goto('/network');
  const row = bp.locator('.network-connection').filter({ hasText: a.creds.name });
  await expect(row.getByTestId('connection-online')).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText('Online');
  await expect(bp.getByTestId('network-online-count')).toContainText('1 online');
  await ctx.close();
});

test('notifications open as a full-width sheet on a phone', async ({ browser, request }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 } });
  const page = await ctx.newPage();
  await signUpAndSignIn(page, request, 'Phone User');
  await page.getByTestId('notif-bell').click();
  const panel = page.getByTestId('notif-panel');
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
  expect(box.width).toBeGreaterThan(340);
  await page.getByRole('button', { name: 'Close notifications' }).click();
  await expect(panel).toHaveCount(0);
  await ctx.close();
});
