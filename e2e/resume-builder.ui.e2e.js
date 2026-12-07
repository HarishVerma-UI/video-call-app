// New CV (Resume Builder) at /career/builder, step by step: library, editor
// content, design, checks, undo/redo, command bar, versions, exports, import,
// cover letters and the applications tracker.

const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio, studioNav, savedProfile, cvPreviewText } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 120_000 });

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

/** Open "Personal details" in the editor if it is collapsed. */
async function openDetails(page) {
  if (!(await page.getByTestId('rb-name').isVisible())) await page.getByRole('button', { name: /Personal details/ }).click();
}

async function newBlank(page) {
  await page.getByTestId('rb-new').click();
  await page.getByTestId('rb-new-blank').click();
  await expect(page.getByTestId('rb-editor')).toBeVisible();
}

test.describe('New CV: resume builder', () => {
  test('library → content → design → checks → undo → versions → export', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Builder Member');
    await openStudio(page, '/career');

    // Step 1: the "New CV" menu opens the empty library
    await studioNav(page, 'My CVs');
    await expect(page).toHaveURL(/\/career\/builder$/);
    await expect(page.getByTestId('rb-library')).toContainText('Create your first resume');

    // Step 2: a blank resume opens in the editor with the standard sections
    await newBlank(page);
    await expect(page).toHaveURL(/\/career\/builder\/\w+$/);
    const kinds = await page.getByTestId('rb-section').evaluateAll((els) => els.map((e) => e.dataset.kind));
    expect(kinds).toEqual(['summary', 'experience', 'education', 'skills', 'languages']);

    // Step 3: personal details appear live on the page
    await page.getByRole('button', { name: /Personal details/ }).click();
    await page.getByTestId('rb-name').fill('Asha Rao');
    await page.getByTestId('rb-headline').fill('Senior Product Designer');
    await page.getByTestId('rb-email').fill('asha@example.com');
    await page.getByTestId('rb-phone').fill('+91 90000 12345');
    const preview = page.getByTestId('rb-preview');
    await expect(preview.locator('.rb-name')).toHaveText('Asha Rao');
    await expect(preview.locator('.rb-headline')).toHaveText('Senior Product Designer');

    // Step 4: summary with rich text (bold renders as <strong>)
    await page.getByTestId('rb-summary').fill('Designer with **8 years** shipping B2B products.');
    await expect(preview.locator('.rb-summary strong')).toHaveText('8 years');

    // Step 5: an experience entry with dates, current role and bullets
    const exp = page.locator('[data-testid="rb-section"][data-kind="experience"]');
    await exp.getByTestId('rb-add-item').click();
    const item = exp.getByTestId('rb-item').first();
    await item.getByTestId('rb-item-title').fill('Lead Designer');
    await item.getByTestId('rb-item-subtitle').fill('Acme Corp');
    await item.getByLabel('Start year').fill('2021');
    await item.getByLabel('Start month').selectOption('03');
    await item.getByLabel(/I currently work here/).check();
    await item.getByTestId('rb-item-desc').fill('- Led a redesign that grew activation by 32%\n- Built the design system');
    const pItem = preview.locator('.rb-section--experience .rb-item');
    await expect(pItem.locator('.rb-item-title')).toHaveText('Lead Designer');
    await expect(pItem.locator('.rb-date')).toHaveText('Mar 2021 – Present');
    await expect(pItem.locator('li')).toHaveCount(2);

    // Step 6: rename + hide a section; hidden sections leave the page
    const lang = page.locator('[data-testid="rb-section"][data-kind="languages"]');
    await lang.getByTestId('rb-section-title').fill('Spoken languages');
    await lang.getByTestId('rb-section-hide').click();
    await expect(lang).toHaveClass(/is-hidden/);

    // Step 7: add a Projects section from the picker
    await page.getByTestId('rb-add-kind').selectOption('projects');
    await page.getByTestId('rb-add-section').click();
    await expect(page.locator('[data-testid="rb-section"][data-kind="projects"]')).toHaveCount(1);

    // Step 8: undo / redo (buttons and keyboard)
    await page.getByTestId('rb-undo').click();
    await expect(page.locator('[data-testid="rb-section"][data-kind="projects"]')).toHaveCount(0);
    await page.getByTestId('rb-redo').click();
    await expect(page.locator('[data-testid="rb-section"][data-kind="projects"]')).toHaveCount(1);
    await page.locator('body').press(`${mod}+z`);
    await expect(page.locator('[data-testid="rb-section"][data-kind="projects"]')).toHaveCount(0);

    // Step 9: clicking the page selects the section in the editor
    await preview.locator('.rb-section--experience .rb-item-title').click();
    await expect(page.locator('[data-testid="rb-item"].is-sel')).toBeVisible();

    // Step 10: Design → template, colour, paper
    await page.getByTestId('rb-tab-design').click();
    await page.getByTestId('rb-tpl-modern').click();
    await expect(preview.locator('.rb-page')).toHaveClass(/rb-t-modern/);
    await expect(preview.locator('.rb-side')).toBeVisible();
    await page.getByRole('button', { name: 'ATS-safe', exact: true }).click();
    await expect(page.getByTestId('rb-tpl-modern')).toHaveCount(0);
    await page.getByTestId('rb-tpl-classic').click();
    await page.getByTestId('rb-paper').selectOption('letter');
    await expect(page.getByTestId('rb-pages')).toContainText('US Letter');

    // Step 11: custom styles are applied to this page only
    await page.getByTestId('rb-css').fill('.rb-name { color: rgb(255, 0, 0); }');
    await expect(preview.locator('.rb-name')).toHaveCSS('color', 'rgb(255, 0, 0)');

    // Step 12: Checks → findings, ATS score, job keyword match, plain text
    await page.getByTestId('rb-tab-checks').click();
    await expect(page.getByTestId('rb-ats')).toBeVisible();
    await expect(page.getByTestId('rb-findings')).toContainText('Skills section');
    await page.getByTestId('rb-posting').fill('Senior Product Designer. Figma, design system, user research, prototyping. Figma expert. Design system ownership.');
    await expect(page.getByTestId('rb-match-score')).toBeVisible();
    // missing keywords are offered in the posting's own spelling
    await expect(page.getByTestId('rb-jobmatch').getByTestId('rb-add-kw').filter({ hasText: 'Figma' })).toBeVisible();
    await expect(page.getByTestId('rb-plain')).toContainText('Lead Designer · Acme Corp');

    // Step 13: command bar (Ctrl/⌘ K) runs commands
    await page.locator('body').press(`${mod}+k`);
    await page.getByTestId('cmd-input').fill('slate');
    await page.getByTestId('cmd-input').press('Enter');
    await expect(preview.locator('.rb-page')).toHaveClass(/rb-t-slate/);

    // Step 14: versions → save, change, restore
    await page.getByTestId('rb-tab-versions').click();
    await page.getByTestId('rb-version-name').fill('Before rename');
    await page.getByTestId('rb-version-save').click();
    await expect(page.getByTestId('rb-version').filter({ hasText: 'Before rename' })).toBeVisible();
    await page.getByTestId('rb-tab-content').click();
    await page.getByTestId('rb-name').fill('Changed Name');
    await page.getByTestId('rb-tab-versions').click();
    await page.getByTestId('rb-version').filter({ hasText: 'Before rename' }).getByTestId('rb-version-restore').click();
    await page.getByTestId('confirm-ok').click();
    await expect(preview.locator('.rb-name')).toHaveText('Asha Rao');

    // Step 15: exports download real files
    await page.getByTestId('rb-tab-export').click();
    for (const [id, ext] of [['pdf', '.pdf'], ['docx', '.docx'], ['md', '.md'], ['json', '.huddle.json'], ['jsonresume', '.resume.json'], ['txt', '.txt']]) {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(`rb-export-${id}`).click()]);
      expect(dl.suggestedFilename()).toMatch(new RegExp(`${ext.replace(/\./g, '\\.')}$`));
      const file = await dl.path();
      const buf = fs.readFileSync(file);
      if (id === 'pdf') expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
      if (id === 'docx') expect(buf.subarray(0, 2).toString()).toBe('PK');
      if (id === 'md') expect(buf.toString()).toContain('# Asha Rao');
      if (id === 'jsonresume') expect(JSON.parse(buf.toString()).work[0].name).toBe('Acme Corp');
    }

    // Step 16: save to my profile (replaces the profile CV) → the server profile has it
    await page.getByTestId('rb-save-profile').click();
    await page.getByTestId('confirm-ok').click({ timeout: 3000 }).catch(() => {}); // "Replace it with this resume?" (only when names differ)
    await expect(page.getByTestId('rb-share')).toContainText('Saved to your profile');
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('huddle:session')).token);
    const prof = await savedProfile(request, token);
    expect(prof.headline).toBe('Senior Product Designer');
    expect(prof.experience[0].company).toBe('Acme Corp');

    // Step 16b: publish at /cv/<handle> (suggested from the name), then turn it off
    await page.getByTestId('rb-public').getByTestId('cv-public-link').click();
    await expect(page.getByTestId('rb-public').getByTestId('cv-download-pdf')).toHaveCount(0); // link only
    const handle = `asha-rao-${Date.now().toString(36)}`;
    await page.getByTestId('cv-handle').fill(handle);
    await page.getByTestId('cv-publish').click();
    await expect(page.getByTestId('cv-public-url')).toHaveText(new RegExp(`/cv/${handle}$`));
    const pub = await (await request.get(`/api/public/cv/${handle}`)).json();
    expect(pub.cv.name).toBe('Asha Rao');
    expect(pub.resume.design.template).toBeTruthy(); // the My CVs design travels with it
    expect(pub.cv.phone).toBe(''); // hidden by default
    await page.getByTestId('cv-unpublish').click();
    await expect(page.getByTestId('cv-public-url')).toHaveCount(0);

    // Step 17: autosave survives a reload
    await expect(page.getByTestId('rb-saved')).toContainText('Saved');
    await page.reload();
    await expect(page.getByTestId('rb-preview').locator('.rb-name')).toHaveText('Asha Rao');

    // Step 18: back to the library: duplicate, trash with Undo, restore from Trash
    await page.getByRole('button', { name: 'Documents' }).click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(1);
    await page.getByTestId('rb-duplicate').click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(2);
    await page.getByTestId('rb-trash-doc').first().click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(1);
    await page.getByTestId('rb-toast').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(2);
    await page.getByTestId('rb-trash-doc').first().click();
    await page.getByTestId('rb-nav-trash').click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(1);
    await page.getByTestId('rb-restore').click();
    await page.getByTestId('rb-nav-docs').click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(2);
  });

  test('old Live CV Editor links open the master CV in New CV (one reused document)', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Editor Link');
    await openStudio(page, '/career/editor');
    await expect(page).toHaveURL(/\/career\/builder\/\w+$/);
    await expect(page.locator('.aa-nav__item', { hasText: 'Live AI CV Editor' })).toHaveCount(0);
    await expect(page.locator('.rb-editor__name')).toHaveValue('Master CV');
    await expect(page.getByTestId('rb-preview').locator('.rb-name')).toHaveText(/Editor Link/);
    // Opening the master CV again reuses the same document
    await openStudio(page, '/career/editor');
    await expect(page).toHaveURL(/\/career\/builder\/\w+$/);
    await page.getByRole('button', { name: 'Documents' }).click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(1);
  });

  test('import JSON Resume and a LinkedIn CSV', async ({ page, request }, info) => {
    await signUpAndSignIn(page, request, 'Import Member');
    await openStudio(page, '/career/builder');
    const dir = info.outputPath('imports');
    fs.mkdirSync(dir, { recursive: true });
    const jr = path.join(dir, 'me.json');
    fs.writeFileSync(jr, JSON.stringify({
      basics: { name: 'Jay Resume', label: 'Data Analyst', email: 'jay@example.com', profiles: [{ network: 'GitHub', username: 'jay', url: 'https://github.com/jay' }] },
      work: [{ name: 'Globex', position: 'Analyst', startDate: '2020-02-01', highlights: ['Cut reporting time by 40%'] }],
      skills: [{ name: 'SQL', level: 'Advanced', keywords: ['Postgres'] }],
    }));
    await page.getByTestId('rb-import-file').setInputFiles(jr);
    await expect(page.getByTestId('rb-editor')).toBeVisible();
    const preview = page.getByTestId('rb-preview');
    await expect(preview.locator('.rb-name')).toHaveText('Jay Resume');
    await expect(preview.locator('.rb-section--experience')).toContainText('Feb 2020 – Present');
    await expect(preview.locator('.rb-section--skills')).toContainText('SQL');

    await page.getByRole('button', { name: 'Documents' }).click();
    const csv = path.join(dir, 'Positions.csv');
    fs.writeFileSync(csv, 'Company Name,Title,Description,Location,Started On,Finished On\nInitech,Engineer,"Built TPS reports",Pune,Jan 2019,Mar 2021\n');
    await page.getByTestId('rb-import-file').setInputFiles(csv);
    await expect(page.getByTestId('rb-preview').locator('.rb-section--experience')).toContainText('Initech');
    await expect(page.getByTestId('rb-preview').locator('.rb-section--experience')).toContainText('Jan 2019 – Mar 2021');
  });

  test('cover letter linked to a resume + applications tracker', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Tracker Member');
    await openStudio(page, '/career/builder');
    await newBlank(page);
    await page.getByRole('button', { name: /Personal details/ }).click();
    await page.getByTestId('rb-name').fill('Mira Shah');
    await page.getByTestId('rb-headline').fill('Backend Engineer');
    await page.getByRole('button', { name: 'Documents' }).click();

    // Applications: save a job, it appears on the board
    await page.getByTestId('rb-nav-apps').click();
    await page.getByTestId('rb-app-new').click();
    await page.getByTestId('rb-job-role').fill('Backend Engineer');
    await page.getByTestId('rb-job-company').fill('Umbrella');
    await page.getByTestId('rb-job-posting').fill('We need Go, Kubernetes and PostgreSQL experience.');
    await page.getByTestId('rb-job-save').click();
    await expect(page.getByTestId('rb-col-saved').getByTestId('rb-jobcard')).toContainText('Umbrella');

    // Drag the card to Applied
    await page.getByTestId('rb-col-saved').getByTestId('rb-jobcard').dragTo(page.getByTestId('rb-col-applied'));
    await expect(page.getByTestId('rb-col-applied').getByTestId('rb-jobcard')).toHaveCount(1);

    // Insights and calendar views
    await page.getByTestId('rb-apps-insights').click();
    await expect(page.getByTestId('rb-insights')).toContainText('Total tracked');
    await page.getByTestId('rb-apps-calendar').click();
    await expect(page.getByTestId('rb-calendar')).toContainText('No interviews');

    // Draft a cover letter for the job → opens the letter, linked to the resume
    await page.getByTestId('rb-apps-board').click();
    await page.getByTestId('rb-jobcard').click();
    await page.getByTestId('rb-job-letter').click();
    await expect(page.getByTestId('rb-letter-editor')).toBeVisible();
    await expect(page.getByTestId('rb-letter-body')).toHaveValue(/Backend Engineer position at Umbrella/);
    await expect(page.locator('.rb-letter .rb-name')).toHaveText('Mira Shah');

    // Tailor a resume: a copy opens on Checks with the posting
    await page.getByRole('button', { name: 'Documents' }).click();
    await page.getByTestId('rb-nav-apps').click();
    await page.getByTestId('rb-jobcard').click();
    await page.getByTestId('rb-job-tailor').click();
    await expect(page.getByTestId('rb-jobmatch')).toBeVisible();
    await expect(page.getByTestId('rb-posting')).toHaveValue(/Kubernetes/);
  });

  test('make one CV the main CV: it replaces the master CV and its edits keep syncing everywhere', async ({ page, request }) => {
    const { token } = await signUpAndSignIn(page, request, 'Main Person');
    await openStudio(page, '/career/builder');
    // two resumes
    await newBlank(page);
    await openDetails(page);
    await page.getByTestId('rb-name').fill('Main Person');
    await page.getByTestId('rb-headline').fill('Data Analyst');
    await page.getByRole('button', { name: /Documents/ }).first().click();
    await newBlank(page);
    await openDetails(page);
    await page.getByTestId('rb-name').fill('Main Person');
    await page.getByTestId('rb-headline').fill('Product Manager');
    await page.getByRole('button', { name: /Documents/ }).first().click();
    await expect(page.getByTestId('rb-doc')).toHaveCount(2);
    await expect(page.getByTestId('rb-main-badge')).toHaveCount(0);

    // make the "Data Analyst" CV the main one → profile follows at once
    const analyst = page.getByTestId('rb-doc').filter({ has: page.getByText('Data Analyst') });
    await analyst.getByTestId('rb-make-main').click();
    await expect(analyst.getByTestId('rb-main-badge')).toBeVisible();
    await expect(page.getByText(/is now your main CV/)).toBeVisible();
    expect((await savedProfile(request, token)).headline).toBe('Data Analyst');
    await expect(page.getByTestId('rb-main-badge')).toHaveCount(1);

    // editing the main CV syncs on its own (no button) to the profile and the studio
    await analyst.locator('.rb-doc__name').click();
    await openDetails(page);
    await page.getByTestId('rb-headline').fill('Senior Data Analyst');
    await expect.poll(async () => (await savedProfile(request, token)).headline, { timeout: 15_000 }).toBe('Senior Data Analyst');
    expect(await cvPreviewText(page, null)).toContain('Senior Data Analyst');
    await openStudio(page, '/career/builder');

    // switching the main CV asks first, and moves the badge
    const pm = page.getByTestId('rb-doc').filter({ has: page.getByText('Product Manager') });
    await pm.getByTestId('rb-make-main').click();
    await page.getByTestId('confirm-ok').click();
    await expect(pm.getByTestId('rb-main-badge')).toBeVisible();
    await expect(page.getByTestId('rb-main-badge')).toHaveCount(1);
    expect((await savedProfile(request, token)).headline).toBe('Product Manager');
  });
});
