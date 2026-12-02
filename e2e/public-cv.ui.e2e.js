// Public CV link from the Templates page, step by step: publish at /cv/<handle> →
// a visitor views and downloads it (phone and email hidden) → show contact → move to
// a new handle → turn off. Plus: someone else can't take your handle.

const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 90_000 });

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

test.describe('Public CV link', () => {
  test('publish → visitor views & downloads → show contact → new handle → turn off', async ({ page, request, browser }) => {
    await signUpAndSignIn(page, request, 'Public Owner');
    await openStudio(page, '/career/cv');

    // Step 1: load a demo CV so there's something to share
    await page.getByTestId('demo-menu').click();
    await page.getByRole('menuitem', { name: /Healthcare/ }).click();
    await expect(page.locator('.aa-msg--ok')).toContainText('Example loaded');

    // Step 2: open the panel: handle suggested from the name, contact hidden by default
    await page.getByTestId('cv-public-link').click();
    const panel = page.getByTestId('cv-public-panel');
    await expect(panel.getByTestId('cv-handle')).toHaveValue(/^dr-priya-nair/);
    await expect(panel.getByTestId('cv-show-contact')).not.toBeChecked();
    const handle = `priya-${tag()}`;
    await panel.getByTestId('cv-handle').fill(handle);
    await expect(panel.getByTestId('cv-handle-check')).toHaveText('Available');

    // Step 3: publish
    await panel.getByTestId('cv-publish').click();
    await expect(page.getByText('Your CV is live at the link below.')).toBeVisible();
    await expect(panel.getByTestId('cv-public-url')).toHaveText(new RegExp(`/cv/${handle}$`));
    await expect(page.getByTestId('cv-public-link')).toHaveText('Public link · on');

    // Step 4: a visitor (no sign-in) sees the CV without phone or email, and can download it
    const ctx = await browser.newContext();
    const visitor = await ctx.newPage();
    await visitor.goto(`/cv/${handle}`);
    const paper = visitor.getByTestId('pcv-paper');
    await expect(paper).toContainText('Priya Nair');
    await expect(paper).not.toContainText('@example.com');
    await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');
    const [pdf] = await Promise.all([visitor.waitForEvent('download'), visitor.getByTestId('pcv-pdf').click()]);
    expect(fs.readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe('%PDF-');
    const [csv] = await Promise.all([visitor.waitForEvent('download'), visitor.getByTestId('pcv-csv').click()]);
    expect(csv.suggestedFilename()).toMatch(/\.csv$/);

    // Step 5: show contact details → visible after update
    await panel.getByTestId('cv-show-contact').check();
    await panel.getByTestId('cv-publish').click();
    await expect(page.getByText('Public CV updated.')).toBeVisible();
    await visitor.reload();
    await expect(paper).toContainText('@example.com');

    // Step 6: a new handle moves the link; the old one stops working
    const moved = `${handle}-md`;
    await panel.getByTestId('cv-handle').fill(moved);
    await expect(panel.getByTestId('cv-handle-check')).toHaveText('Available');
    await panel.getByTestId('cv-publish').click();
    await expect(panel.getByTestId('cv-public-url')).toHaveText(new RegExp(`/cv/${moved}$`));
    await visitor.reload();
    await expect(visitor.getByTestId('pcv-missing')).toBeVisible();
    await visitor.goto(`/cv/${moved}`);
    await expect(visitor.getByTestId('pcv-paper')).toContainText('Priya Nair');

    // Step 7: turn the link off
    await panel.getByTestId('cv-unpublish').click();
    await expect(page.getByText('Link turned off, nobody can open it now.')).toBeVisible();
    await visitor.reload();
    await expect(visitor.getByTestId('pcv-missing')).toContainText('No CV at this link');
    await ctx.close();
  });

  test('a handle already used by another member is refused', async ({ page, request }) => {
    const handle = `taken-${tag()}`;
    const other = await (await request.post('/api/auth/register', { data: { consent: true, name: 'First Owner', email: `owner-${tag()}@example.com`, password: 'test-pass-1234' } })).json();
    expect((await request.put('/api/career/public-cv', { headers: { Authorization: `Bearer ${other.token}` }, data: { cv: { name: 'First Owner' }, handle } })).status()).toBe(200);

    await signUpAndSignIn(page, request, 'Second Owner');
    await openStudio(page, '/career/cv');
    await page.getByTestId('demo-menu').click();
    await page.getByRole('menuitem', { name: /Finance/ }).click();
    await page.getByTestId('cv-public-link').click();
    const panel = page.getByTestId('cv-public-panel');
    await panel.getByTestId('cv-handle').fill(handle);
    await expect(panel.getByTestId('cv-handle-check')).toHaveText('That handle is taken, try another.');
    await expect(panel.getByTestId('cv-publish')).toBeDisabled();
  });
});
