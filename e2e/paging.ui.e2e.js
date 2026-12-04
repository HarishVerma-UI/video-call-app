// Long lists show one page at a time: the Jobs list pages 20 cards.
const { test, expect } = require('@playwright/test');
const { signUpAndSignIn } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });

test('the jobs list shows 20 at a time with page controls', async ({ page, request }) => {
  // API sign-in keeps the admin's email-code limit free for the UI tests.
  const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  const token = login.token;
  for (let i = 0; i < 22; i++) {
    const r = await request.post('/api/admin/jobs', { headers: { Authorization: `Bearer ${token}` }, data: { title: `Paged Role ${i}`, company: 'Pagerco' } });
    expect(r.status()).toBeLessThan(300);
  }

  await signUpAndSignIn(page, request, 'Job Pager');
  await page.goto('/jobs');
  const pager = page.getByTestId('jobs-pager');
  await expect(pager).toBeVisible({ timeout: 10_000 });
  await expect(pager).toContainText('1–20 of');
  await expect(page.locator('.jlist > article, .jlist > .jcard, .jlist > div[class*="jcard"]').first()).toBeVisible();
  await page.getByTestId('jobs-pager-next').click();
  await expect(pager).toContainText('Page 2');
  await expect(pager).toContainText('21–');
});
