// Resume studio (/career), step by step in a real browser: Job match with an empty CV →
// a demo CV → a real CV upload (picker + drag & drop, scan, errors) → one CV across
// Job match / Templates / status bar → Save & sync → Jobs readiness → Templates
// downloads → navigation, deep links and old links → mobile layout.
// Needs the web app built first (npm run build).

const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio, studioNav, statusAts, savedProfile, textCv, loadDemo, cvPreviewText } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 90_000 });

test.describe('Resume studio: Job match & upload', () => {
  test('a new member sees the start guide, a red status and no scores', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Empty Member');
    await openStudio(page);
    await expect(page.locator('.aa-topbar__title')).toHaveText('Job match');
    await expect(page.getByTestId('cv-empty')).toContainText('Start with your CV');
    await expect(page.getByTestId('ats-analyzer')).toHaveCount(0);
    await expect(page.locator('.st-chip__text')).toHaveText('No CV file');
    await expect(page.getByTestId('status-ready')).toHaveClass(/st-badge--crit/);
    await expect(page.getByTestId('cv-drop')).toContainText('Drop your CV here');
    // no demo picker on this page; the CV side toggles between a file and pasted text
    await expect(page.getByTestId('cd-demo')).toHaveCount(0);
    await expect(page.getByTestId('cv-mode-file')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('cv-text')).toBeDisabled();
    await page.getByTestId('cv-mode-text').click();
    await expect(page.getByTestId('cv-drop')).toHaveCount(0);
    await expect(page.getByTestId('cv-text')).toBeEditable();
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    // the job side starts empty with a plain prompt
    await expect(page.getByTestId('jd-text')).toHaveValue('');
    await expect(page.getByTestId('jd-text')).toHaveAttribute('placeholder', 'Add your job description');
  });

  test('a demo CV loads into masterCV (unsaved) and is scored against the job', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Demo Member');
    await openStudio(page);
    const before = await statusAts(page);
    await loadDemo(page, 'callcenter');
    // the CV file is used as-is: the text box stays empty and locked, the drop zone names the example
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    await expect(page.getByTestId('cv-text')).toBeDisabled();
    await expect(page.getByTestId('cv-text')).toHaveAttribute('placeholder', /is selected and used for the match/);
    await expect(page.getByTestId('cv-drop')).toContainText('Example · Call Center');
    await expect(page.locator('.st-dot')).toHaveText('Unsaved');
    expect(await statusAts(page)).toBeGreaterThan(before);
    // switching to Paste text empties the box; back to Upload file shows the CV again
    await page.getByTestId('cv-mode-text').click();
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    await page.getByTestId('cv-mode-file').click();
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    expect(await cvPreviewText(page)).toMatch(/EXPERIENCE|Experience/);
    // pasting a job description re-targets the score
    await page.getByTestId('jd-text').fill('Requirements: Zendesk, CSAT, Escalation Handling, Workforce Management');
    await page.getByTestId('jd-analyze').click();
    await expect(page.getByTestId('jd-target')).toHaveText('Pasted job description');
    await expect(page.getByTestId('ats-analyzer')).toBeVisible();
  });

  test('uploading a real CV (file picker) scans, saves to the profile and shows the file', async ({ page, request }) => {
    const { token } = await signUpAndSignIn(page, request, 'Picker Upload');
    await openStudio(page);
    await page.getByTestId('cv-file-input').setInputFiles({ name: 'rahul-cv.txt', mimeType: 'text/plain', buffer: textCv() });
    await expect(page.getByTestId('cv-scan')).toBeVisible();
    await expect(page.getByTestId('cv-scan')).toHaveClass(/is-done/, { timeout: 15_000 });
    await expect(page.getByTestId('cv-scan')).toContainText('Saved to your profile');
    await expect(page.locator('.st-chip__text')).toHaveText('rahul-cv.txt');
    await expect(page.locator('.st-dot')).toHaveCount(0);
    const profile = await savedProfile(request, token);
    expect(profile.hasCv).toBe(true);
    expect(profile.cvName).toBe('rahul-cv.txt');
    expect(profile.skills).toEqual(expect.arrayContaining(['Zendesk']));
    await page.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByTestId('cv-drop')).toContainText('rahul-cv.txt');
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    expect(await cvPreviewText(page)).toContain('Zendesk');
  });

  test('drag & drop upload works, and an unsupported file shows a scan error with Try again', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Drop Upload');
    await openStudio(page);
    await page.getByTestId('cv-file-input').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('not a cv') });
    await expect(page.getByTestId('cv-scan')).toHaveClass(/is-error/);
    await expect(page.getByTestId('cv-scan')).toContainText('Scan failed');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('cv-drop')).toBeVisible();

    const dataTransfer = await page.evaluateHandle((text) => {
      const dt = new DataTransfer();
      dt.items.add(new File([text], 'dropped-cv.txt', { type: 'text/plain' }));
      return dt;
    }, textCv({ name: 'Dropped Person' }).toString('utf8'));
    await page.getByTestId('cv-drop').dispatchEvent('dragover', { dataTransfer });
    await expect(page.getByTestId('cv-drop')).toHaveClass(/is-over/);
    await page.getByTestId('cv-drop').dispatchEvent('drop', { dataTransfer });
    await expect(page.getByTestId('cv-scan')).toHaveClass(/is-done/, { timeout: 15_000 });
    await expect(page.locator('.st-chip__text')).toHaveText('dropped-cv.txt');
  });
});

test.describe('Resume studio: one CV everywhere (masterCV)', () => {
  test('a demo shows in Templates and the status bar, survives reload, then Save & sync updates profile and Jobs', async ({ page, request }) => {
    const { token } = await signUpAndSignIn(page, request, 'One CV');
    await loadDemo(page, 'tech');
    const ats = await statusAts(page);

    // the same CV on the Templates page
    await studioNav(page, 'Templates');
    await expect(page.locator('.tg__card.is-center')).toContainText('Harish Kumar Verma');
    expect(await statusAts(page)).toBe(ats);

    // unsaved work survives a reload
    await page.reload();
    await expect(page.locator('.st-dot')).toHaveText('Unsaved');
    await expect(page.locator('.tg__card.is-center')).toContainText('Harish Kumar Verma');

    // Save & sync from Job match → server profile + Jobs readiness follow
    await studioNav(page, 'Job match');
    await page.getByTestId('dash-save').click();
    await expect(page.getByTestId('dash-save')).toHaveText('Synced ✓');
    await expect(page.locator('.st-dot')).toHaveCount(0);
    const prof = await savedProfile(request, token);
    expect(prof.headline).toContain('Front-End');
    expect(prof.skills.length).toBeGreaterThanOrEqual(5);
    await page.getByRole('button', { name: /Back to Huddle/ }).click({ force: true });
    await page.getByTestId('rail-jobs').click();
    await expect(page.getByTestId('profile-status')).toBeVisible();
    expect(Number((await page.getByTestId('profile-status').getAttribute('aria-label'))?.match(/\d+/)?.[0])).toBeGreaterThanOrEqual(60);
  });
});

test.describe('Resume studio: Templates', () => {
  test('filters, demo menu, and PDF / CSV downloads', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Templates');
    await openStudio(page, '/career/cv');
    await expect(page.locator('.aa-topbar__title')).toHaveText('Templates');
    await page.getByTestId('demo-menu').click();
    await page.getByRole('menuitem', { name: /Call Center/ }).click();
    await page.getByTestId('template-filters').getByRole('button', { name: 'Executive' }).click();
    await expect(page.locator('.tg__card.is-center')).toHaveAttribute('aria-label', /template/);
    const [csv] = await Promise.all([page.waitForEvent('download'), page.getByTestId('cv-download-csv').click()]);
    expect(fs.readFileSync(await csv.path(), 'utf8')).toContain('Experience');
    const [pdf] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.getByTestId('cv-download-pdf').click()]);
    expect(fs.readFileSync(await pdf.path()).subarray(0, 5).toString()).toBe('%PDF-');
    await page.getByRole('button', { name: /Use this template/ }).click();
    await expect(page).toHaveURL(/\/career\/builder\/\w+$/);
  });
});

test.describe('Resume studio: navigation & layout', () => {
  test('deep links, old links, Back button, Back to Huddle', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Navigator');
    for (const [path, title] of [['/career', 'Job match'], ['/career/builder', 'My CVs'], ['/career/cv', 'Templates'], ['/career/expert', 'Expert help']]) {
      await openStudio(page, path);
      await expect(page.locator('.aa-topbar__title')).toHaveText(title);
    }
    // removed / renamed pages land somewhere sensible
    await openStudio(page, '/career/jd');
    await expect(page).toHaveURL(/\/career$/);
    await openStudio(page, '/career/experts');
    await expect(page).toHaveURL(/\/career\/expert$/);
    // "My Profile & Sync" is now the Huddle profile
    await page.goto('/career/sync');
    await expect(page).toHaveURL(/\/career$/);
    // Back button moves between sections
    await studioNav(page, 'Templates');
    await studioNav(page, 'My CVs');
    await page.goBack();
    await expect(page.locator('.aa-topbar__title')).toHaveText('Templates');
    await page.getByRole('button', { name: /Back to Huddle/ }).click({ force: true });
    await expect(page.getByTestId('rail-feed')).toBeVisible();
  });

  test('mobile: no horizontal scroll, hamburger menu opens and navigates', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpAndSignIn(page, request, 'Mobile');
    await openStudio(page);
    expect(await page.evaluate(() => document.querySelector('.admin-app').scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.locator('.aa-side')).toHaveClass(/is-open/);
    await studioNav(page, 'Expert help');
    await expect(page.locator('.aa-side')).not.toHaveClass(/is-open/);
    await expect(page.locator('.aa-topbar__title')).toHaveText('Expert help');
    expect(await page.evaluate(() => document.querySelector('.admin-app').scrollWidth <= window.innerWidth)).toBe(true);
  });
});
