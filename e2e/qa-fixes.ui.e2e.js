// QA bug list, day 1 fixes: calls ask first and call-backs share one room (#35, #37),
// accepting a request twice no longer contradicts itself (#31–#34), a registered
// email on "Create account" is told so (#3), and every screen titles the tab (#15, #28).
const { test, expect } = require('@playwright/test');
const { signInWithCode } = require('./career-helpers');
const { registerUser, authHeaders } = require('./helpers');

test.describe.configure({ timeout: 120_000 });

/** Two members who are connected; returns both. */
async function connectedPair(request, a = 'Caller', b = 'Callee') {
  const A = await registerUser(request, a);
  const B = await registerUser(request, b);
  await request.post(`/api/connections/${B.user.id}/request`, { headers: authHeaders(A.token) });
  await request.post(`/api/connections/${A.user.id}/accept`, { headers: authHeaders(B.token) });
  return { A, B };
}

test.describe('QA fixes', () => {
  test('calling a connection asks first; calling back joins their room (#35, #37)', async ({ page, request, browser }) => {
    const { A, B } = await connectedPair(request, 'Ring Caller', 'Ring Callee');

    // B is online (signed in, on the network page) so A's ring reaches them live.
    const bCtx = await browser.newContext();
    const bp = await bCtx.newPage();
    await signInWithCode(bp, B.creds.email);
    await bp.getByTestId('top-requests').click();
    await expect(bp.getByTestId('network')).toBeVisible();

    await signInWithCode(page, A.creds.email);
    await page.getByTestId('top-requests').click();
    const callB = page.getByRole('button', { name: `Video call ${B.user.name}` });

    // #35: one click asks first; Cancel stays put and rings no one.
    await callB.click();
    await expect(page.getByTestId('confirm-dialog')).toContainText(`Video call ${B.user.name}?`);
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/network$/);

    // Confirm: A enters a room and B is rung.
    await callB.click();
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/\/r\/[^/]+$/);
    // #36: the room says who is being called, not just "You're the only one here".
    await expect(page.getByTestId('waiting-invited')).toHaveText(`Calling ${B.user.name}…`, { timeout: 20_000 });
    const room = decodeURIComponent(new URL(page.url()).pathname.split('/r/')[1]);
    await expect(bp.getByRole('dialog', { name: `Incoming call from ${A.user.name}` })).toBeVisible({ timeout: 15_000 });

    // #37: B calls A back instead of answering: no second room, no question; B joins A's room.
    await bp.getByRole('button', { name: `Video call ${A.user.name}` }).click();
    await expect(bp).toHaveURL(new RegExp(`/r/${encodeURIComponent(room)}$`));
    await expect(bp.getByTestId('confirm-dialog')).toHaveCount(0);
    await bCtx.close();
  });

  test('accepting a request that was already accepted refreshes instead of erroring (#31–#34)', async ({ page, request }) => {
    const A = await registerUser(request, 'Req Sender');
    const B = await registerUser(request, 'Req Receiver');
    await request.post(`/api/connections/${B.user.id}/request`, { headers: authHeaders(A.token) });

    await signInWithCode(page, B.creds.email);
    await page.getByTestId('top-requests').click();
    const row = page.getByTestId('network').locator('li', { hasText: A.user.name }).filter({ has: page.getByRole('button', { name: 'Accept' }) });
    await expect(row).toBeVisible();
    await expect(page.getByTestId('top-requests')).toHaveAccessibleName(/1/);

    // Accepted elsewhere (another tab or device) while this page still offers Accept.
    expect((await request.post(`/api/connections/${A.user.id}/accept`, { headers: authHeaders(B.token) })).status()).toBe(200);
    await row.getByRole('button', { name: 'Accept' }).click();

    // No "try again" error; the request is gone; the header badge clears at once.
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0);
    await expect(page.getByTestId('top-requests')).not.toHaveAccessibleName(/1/);
  });

  test('"Create account" with a registered email says so after the code (#3)', async ({ page, request }) => {
    const A = await registerUser(request, 'Already Here');
    await page.goto('/login');
    await page.getByTestId('tab-register').click();
    await signInWithCode(page, A.creds.email, { goto: false });
    await expect(page.getByText('You already have an account')).toBeVisible();
    await expect(page.getByText(`${A.creds.email} is already registered`)).toBeVisible();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
  });

  test('every signed-in screen sets the tab title (#15, #28)', async ({ page, request }) => {
    const A = await registerUser(request, 'Title Check');
    await page.goto('/login');
    await expect(page).toHaveTitle('Sign in | huddlex');
    await signInWithCode(page, A.creds.email, { goto: false });
    await expect(page.getByTestId('rail-feed')).toBeVisible();
    await expect(page).toHaveTitle('Home | huddlex');
    await page.getByTestId('rail-jobs').click();
    await expect(page).toHaveTitle('Jobs | huddlex');
    await page.getByTestId('top-requests').click();
    await expect(page).toHaveTitle('My network | huddlex');
    await page.getByTestId('rail-meet').click();
    await expect(page).toHaveTitle('Meet | huddlex');
    await page.getByTestId('rail-profile').click();
    await expect(page).toHaveTitle('My profile | huddlex');
  });

  test('sign-up wording, name rule and skills (#1, #2, #5, #6, #8, #11, #12, #13, #14)', async ({ page }) => {
    // #8: the Terms line shows on Create account too, until the form has its own checkbox.
    await page.goto('/register');
    await expect(page.getByTestId('login-legal')).toContainText('18 or older');

    // #2: a new email entered on the Sign in tab continues as a sign-up, and says so.
    const email = `signup-${Date.now()}@example.com`;
    await signInWithCode(page, email);
    await expect(page.getByRole('heading', { name: 'Finish creating your account' })).toBeVisible();
    await expect(page.getByTestId('cross-register')).toHaveCount(0);
    await expect(page.getByTestId('login-legal')).not.toContainText('18 or older');

    // #1, #5, #6: honest tags; Talent Partner says it is for recruiters; cards have names.
    await expect(page.getByRole('radio', { name: /^Job Seeker: Find jobs and grow your career\. CV recommended\.$/ })).toBeVisible();
    await expect(page.getByRole('radio', { name: /^Talent Partner: For recruiters/ })).toBeVisible();
    await expect(page.getByText('CV required')).toHaveCount(0);
    await page.getByTestId('role-member').click();
    await page.getByTestId('role-continue').click();
    await page.getByTestId('cv-skip').click();

    // #13: no CV was used, so the link offers to add one.
    await expect(page.getByTestId('cv-change')).toHaveText('← Add a CV instead');

    // #12: comma-separated skills become separate chips.
    await page.getByTestId('skill-input').fill('Selenium, API Testing');
    await page.getByTestId('skill-input').press('Enter');
    await expect(page.locator('.otp__chip')).toHaveText(['Selenium×', 'API Testing×']);

    // #11: names are capped at 40 characters and take letters only.
    const nameBox = page.getByLabel('Full name');
    await nameBox.fill('A'.repeat(600));
    await expect(nameBox).toHaveValue('A'.repeat(40));
    await nameBox.fill('<b>Test</b> 12345 @#$%');
    // #14: the consent checkbox has a real name.
    await page.getByRole('checkbox', { name: 'I’m 18 or older and agree to the Terms and Privacy Policy' }).check();
    await page.getByTestId('code-create').click();
    await expect(page.getByText('Use letters only, plus spaces, dots, hyphens or apostrophes.')).toBeVisible();
    await nameBox.fill('Asha O’Neil-Rao');
    await page.getByTestId('code-create').click();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
  });

  test('jobs: no match badge without a CV, the full apply rule, empty filters disabled (#25, #26, #27)', async ({ page, request }) => {
    const admin = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
    const title = `QA Gate Job ${Date.now().toString(36)}`;
    expect((await request.post('/api/admin/jobs', {
      headers: authHeaders(admin.token),
      data: { title, company: 'Gatekeepers', category: 'tech', country: 'India', type: 'full-time', experience: 'mid', description: 'Build things.', skills: ['React', 'TypeScript'] },
    })).ok()).toBe(true);

    const A = await registerUser(request, 'No Cv Yet');
    await signInWithCode(page, A.creds.email);
    await page.getByTestId('rail-jobs').click();
    await page.getByTestId('global-search').fill(title);
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await expect(card).toBeVisible({ timeout: 20_000 });
    // #26: no "0% ATS match" with nothing to match (no CV, no skills).
    await expect(card.getByTestId('job-match')).toHaveCount(0);
    // #27: one rule, stated in full, and Apply shows a lock.
    await expect(card.getByTestId('apply-lock')).toContainText('add your CV and reach 70%');
    await expect(card.getByTestId('apply-job')).toHaveClass(/btn--secondary/);
    // The profile states the same rule.
    await page.getByTestId('rail-profile').click();
    await expect(page.getByTestId('profile-gate')).toHaveText('To apply: add your CV and reach 70%.');

    // #25: a filter option with no jobs can't be chosen.
    await page.getByTestId('rail-jobs').click();
    // One snapshot of every option (the list refreshes while the page is open).
    await expect(page.getByTestId('job-card').first()).toBeVisible();
    const options = await page.locator('.jobs__filter select option').evaluateAll((os) => os.map((o) => ({ text: o.textContent, disabled: o.disabled, selected: o.selected })));
    const empty = options.filter((o) => /\(0\)$/.test(o.text ?? '') && !o.selected);
    expect(empty.length).toBeGreaterThan(0);
    expect(empty.filter((o) => !o.disabled)).toEqual([]);
    // #14: Remote only has a name.
    await expect(page.getByTestId('remote-only')).toHaveAccessibleName(/Remote only \(\d+ jobs\)/);
  });
});
