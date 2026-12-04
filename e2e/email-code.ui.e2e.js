// Passwordless sign-in and onboarding (OtpAuth), step by step in a real browser.
// No mail provider in the test server, so the code is shown on screen (dev only)
// and we type it like a person would.
const { test, expect } = require('@playwright/test');
const { signInWithCode, signUpAndSignIn, textCv } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

test.describe('Passwordless sign-in and onboarding', () => {
  test('no password anywhere; bad email caught; masked email; resend waits 30 s', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByTestId('email-code')).toBeVisible();
    await expect(page.getByRole('list', { name: '3-step sign-in' })).toBeVisible();
    await expect(page.getByLabel(/password/i)).toHaveCount(0);
    await expect(page.getByTestId('use-password')).toHaveCount(0);
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByTestId('code-send').click();
    await expect(page.locator('.line__error')).toContainText('name@example.com');
    const email = `mask-${tag()}@example.com`;
    await page.getByLabel('Email').fill(email);
    await page.getByTestId('code-send').click();
    await expect(page.getByTestId('code-email-shown')).toHaveText(`${email.slice(0, 2)}•••@example.com`);
    await expect(page.getByTestId('code-resend')).toHaveCount(0);
    await expect(page.getByTestId('code-resend-wait')).toContainText('s');
    // the cross-link switches to Create account
    await page.getByTestId('cross-register').click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('list', { name: '4-step onboarding' })).toBeVisible();
  });

  test('an existing account: wrong code shakes and clears, pasted code signs straight in', async ({ page, request, browser }) => {
    const { creds } = await signUpAndSignIn(page, request, 'Code Returning');
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto('/login');
    await p.getByLabel('Email').fill(creds.email);
    await p.getByTestId('code-send').click();
    const code = (await p.getByTestId('code-dev').locator('strong').textContent()).trim();
    const wrong = code === '000000' ? '111111' : '000000';
    await p.getByTestId('code-digit-0').click();
    await p.keyboard.type(wrong);
    await expect(p.getByTestId('auth-message')).toContainText('isn’t right');
    await expect(p.locator('.otp__boxes.is-shaking')).toBeVisible();
    await expect(p.getByTestId('code-digit-0')).toHaveValue('');
    await p.evaluate(async (c) => {
      const el = document.querySelector('[data-testid="code-digit-0"]');
      const dt = new DataTransfer(); dt.setData('text/plain', c);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
    }, code);
    await expect(p.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
    await ctx.close();
  });

  test('new member: role → CV read with skills and ATS score → edited profile saved', async ({ page }, info) => {
    const fs = require('node:fs');
    const file = info.outputPath('cv.txt');
    fs.mkdirSync(require('node:path').dirname(file), { recursive: true });
    fs.writeFileSync(file, textCv());
    await page.goto('/register');
    await signInWithCode(page, `member-${tag()}@example.com`, { goto: false });
    await expect(page.getByTestId('role-continue')).toBeDisabled();
    await page.getByTestId('role-member').click();
    await page.getByTestId('role-continue').click();
    await page.getByTestId('cv-file').setInputFiles(file);
    await expect(page.getByTestId('cv-reading')).toBeVisible();
    await expect(page.getByTestId('cv-review')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('ats-badge')).toContainText('/100');
    await page.getByLabel('Full name').fill('Onboard Member');
    await page.getByTestId('skill-input').fill('Kubernetes');
    await page.getByTestId('skill-input').press('Enter');
    await expect(page.locator('.otp__chip', { hasText: 'Kubernetes' })).toBeVisible();
    await page.getByTestId('code-consent').check();
    await page.getByTestId('code-create').click();
    await expect(page.getByTestId('otp-welcome')).toBeVisible();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('huddle:session')).token);
    const me = await page.request.get('/api/profile/me', { headers: { Authorization: `Bearer ${token}` } });
    const { profile } = await me.json();
    expect(profile.skills).toContain('Kubernetes');
    expect(profile.cvName).toBe('cv.txt');
  });

  test('new mentor via the sample CV gets the mentor flag', async ({ page }) => {
    await page.goto('/register');
    await signInWithCode(page, `mentor-${tag()}@example.com`, { goto: false });
    await page.getByTestId('role-mentor').click();
    await page.getByTestId('role-continue').click();
    await page.getByTestId('cv-sample').click(); // dev/demo only
    await expect(page.getByTestId('cv-review')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('code-consent').check();
    await page.getByTestId('code-create').click();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('huddle:session')).token);
    const { profile } = await (await page.request.get('/api/profile/me', { headers: { Authorization: `Bearer ${token}` } })).json();
    expect(profile.mentor).toBe(true);
  });

  test('new recruiter: no CV, access stays pending until an admin approves', async ({ page }) => {
    await page.goto('/register?role=recruiter');
    await signInWithCode(page, `recruit-${tag()}@example.com`, { goto: false });
    await expect(page.getByTestId('role-recruiter')).toHaveAttribute('aria-checked', 'true');
    await page.getByLabel('Your name').fill('Rita Recruiter');
    await page.getByLabel('Company or organization').fill('Acme Hiring');
    await page.getByLabel('Why do you need talent partner access?').fill('We hire frontend engineers every month.');
    await page.getByTestId('code-consent').check();
    await page.getByTestId('code-create').click();
    await expect(page.getByTestId('otp-welcome')).toContainText('pending review');
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
  });

  test('/reset-password without a link says no password is needed', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByRole('heading', { name: 'No password needed' })).toBeVisible();
    await page.getByTestId('reset-to-login').click();
    await expect(page).toHaveURL(/\/login$/);
  });
});
