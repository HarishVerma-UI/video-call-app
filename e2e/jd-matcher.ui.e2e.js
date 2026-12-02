// Career Dashboard (/career) = CV × Job Description matcher, step by step:
// demo CV → pick a live Huddle job → score → tap a missing skill → paste any JD
// (Spanish) → edit the CV text (re-read by the server parser) → experience check →
// save & sync → upload a CV file.

const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio, savedProfile, textCv, loadDemo, cvPreviewText } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 120_000 });

const TAG = Date.now().toString(36);

async function seedJobs(request) {
  const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  const auth = { Authorization: `Bearer ${login.token}` };
  const job = (data) => request.post('/api/recruiter/jobs', { headers: auth, data });
  const fe = await job({
    title: `Senior Angular Lead ${TAG}`, company: 'FinStack', category: 'tech', country: 'India', type: 'full-time', experience: 'senior',
    description: 'Lead our frontend platform. 7+ years of experience building enterprise SaaS.',
    requirements: ['Angular, TypeScript and RxJS', 'Micro Frontend and Module Federation', 'Storybook component libraries'],
    skills: ['Angular', 'TypeScript', 'RxJS', 'Docker', 'Storybook'],
  });
  expect(fe.status()).toBe(201);
  const hr = await job({ title: `HRBP Partner ${TAG}`, company: 'GrowthOps', category: 'hr', country: 'India', type: 'full-time', experience: 'mid', description: 'Own talent acquisition.', requirements: ['Tech hiring, HRBP partnering, OKRs'], skills: ['HRBP', 'OKRs', 'Onboarding'] });
  expect(hr.status()).toBe(201);
}

test.describe('Career Dashboard: CV × job description matcher', () => {
  test('demo → live job → score → add skill → any-language JD → edit text → save → upload', async ({ page, request }) => {
    await seedJobs(request);
    const { token } = await signUpAndSignIn(page, request, 'Matcher Member');
    await openStudio(page, '/career');
    await expect(page.getByTestId('jd-matcher')).toBeVisible();
    await expect(page.getByTestId('jd-text')).toHaveValue(''); // nothing picked for you
    await expect(page.getByTestId('jd-text')).toHaveAttribute('placeholder', 'Add your job description');

    // Step 1: an example CV (from Templates) → used as the CV file; the text box stays empty
    await loadDemo(page, 'tech');
    await expect(page.getByTestId('cv-drop')).toContainText('Example · Tech');
    await expect(page.getByTestId('cv-text')).toBeDisabled();
    await expect(page.getByTestId('cv-text')).toHaveValue('');

    // Step 2: search the live Huddle roles and pick one → its job description fills in
    await page.getByTestId('jd-search').fill(`Angular Lead ${TAG}`);
    const pill = page.getByTestId('jd-roles').getByRole('button', { name: new RegExp(`Senior Angular Lead ${TAG}`) });
    await pill.click();
    await expect(pill).toHaveClass(/is-on/);
    await expect(page.getByTestId('jd-text')).toHaveValue(/Module Federation/);
    await expect(page.getByTestId('jd-target')).toHaveText(`Senior Angular Lead ${TAG}`);

    // Step 3: scored against THAT job: matched + missing keywords, a strong match
    const results = page.getByTestId('ats-analyzer');
    await expect(results.locator('.cd-chip.is-hit', { hasText: 'Angular' }).first()).toBeVisible();
    await expect(results.locator('.cd-chip.is-hit', { hasText: 'Module Federation' })).toBeVisible();
    const missing = page.getByTestId('ats-missing');
    await expect(missing.getByRole('button', { name: /Storybook/ })).toBeVisible();

    // Step 4: tapping a missing skill adds it to the CV and re-scores instantly
    const before = await page.getByTestId('ats-score').textContent();
    await missing.getByRole('button', { name: /Storybook/ }).click();
    await expect(missing.getByRole('button', { name: /Storybook/ })).toHaveCount(0);
    await expect(results.locator('.cd-chip.is-hit', { hasText: 'Storybook' })).toBeVisible();
    expect(await cvPreviewText(page)).toContain('Storybook');
    expect(Number(await page.getByTestId('ats-score').textContent())).toBeGreaterThanOrEqual(Number(before));

    // Step 5: paste any job description (Spanish) → Analyze → accented skills are matched/missing
    await page.getByTestId('jd-text').fill('Desarrollador Frontend Senior. Requisitos: Angular, TypeScript, gestión de equipos y pruebas unitarias. Deseable: inglés fluido. 12+ años de experiencia.');
    await expect(page.getByTestId('jd-target')).toHaveText('Pasted job description');
    await page.getByTestId('jd-analyze').click();
    await expect(missing.getByRole('button', { name: /gestión de equipos/ })).toBeVisible();
    await expect(missing.getByRole('button', { name: /inglés fluido/ })).toContainText('nice to have');
    await expect(results.locator('.cd-chip.is-hit', { hasText: 'TypeScript' })).toBeVisible();

    // Step 6: the experience check reads "12+ años" from the job description
    await expect(page.getByTestId('jd-checks')).toContainText('the job asks for 12+');

    // Step 7: switch to Paste text, edit the CV → Analyze re-reads it via the server CV parser
    await page.getByTestId('jd-text').fill('Requirements: Kubernetes, Angular');
    const cvText = page.getByTestId('cv-text');
    await page.getByTestId('cv-mode-text').click();
    await expect(page.getByTestId('cv-drop')).toHaveCount(0);
    await expect(cvText).toBeEditable();
    await expect(cvText).toHaveValue(''); // Paste text starts empty
    await cvText.fill([
      'Harish Kumar Verma', 'Principal Front-End Engineer', 'harish.verma@example.com | +91 90000 00001 | Bengaluru', '',
      'SUMMARY', 'Front-end architect with 10+ years building Angular platforms, micro frontends and design systems.', '',
      'SKILLS', 'Kubernetes, Angular, TypeScript, Storybook, Module Federation, RxJS, NgRx', '',
      'EXPERIENCE', 'Senior UI Developer - Acme Tech (2015 - Present)', 'Led a 12-person UI team and cut bundle size by 40%', '',
      'EDUCATION', 'B.Tech - Computer Science - 2014', '',
    ].join('\n'));
    await expect(page.locator('.cd-edited')).toBeVisible();
    await page.getByTestId('jd-analyze').click();
    await expect(page.locator('.cd-edited')).toHaveCount(0);
    await expect(results.locator('.cd-chip.is-hit', { hasText: 'Kubernetes' })).toBeVisible();
    await expect(page.getByTestId('readiness-card')).toContainText('Principal Front-End Engineer');

    // Step 8: Save & sync → the server profile has the matched CV
    await page.getByTestId('dash-save').click();
    await expect(page.getByTestId('dash-save')).toHaveText('Synced ✓');
    const prof = await savedProfile(request, token);
    expect(prof.headline).toContain('Principal Front-End Engineer');
    expect(prof.skills).toEqual(expect.arrayContaining(['Kubernetes', 'Storybook']));

    // Step 9: Clear empties the job description; Reset clears the target too
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByTestId('jd-text')).toHaveValue('');
    await page.getByTestId('jd-text').fill('Requirements: Docker');
    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByTestId('jd-text')).toHaveValue('');

    // Step 10: upload a CV file → switches back to Upload file → scan → the new CV shows read-only
    await page.getByTestId('cv-file-input').setInputFiles({ name: 'rahul.txt', mimeType: 'text/plain', buffer: textCv() });
    await expect(page.getByTestId('cv-scan')).toContainText('Scan complete', { timeout: 20_000 });
    await expect(page.getByTestId('cv-mode-file')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('cv-text')).toHaveValue('');
    expect(await cvPreviewText(page)).toMatch(/Rahul Verma|Customer Support Executive/);
  });

  test('a LaTeX (CID-font) PDF CV is read as real text, never as font garbage', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Latex Upload');
    await openStudio(page, '/career');
    const pdf = require('node:path').join(__dirname, '../server/test/fixtures/java-cv-latex.pdf');
    await page.getByTestId('cv-file-input').setInputFiles(pdf);
    await expect(page.getByTestId('cv-scan')).toContainText('Scan complete', { timeout: 30_000 });
    await page.getByRole('button', { name: 'Done' }).click();
    // (the name stays the account's; upload fills the empty profile fields from the PDF)
    const text = await cvPreviewText(page);
    expect(text).toMatch(/Java/);
    expect(text).toMatch(/Spring Boot/);
    expect(text).toMatch(/Kubernetes/);
    expect(text).not.toMatch(/CIDInit|LMSans|LMRoman|FontAwesome|TeX users/);
  });

  test('state survives a reload; no open roles still works with a pasted JD', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Matcher Reload');
    await page.route('**/api/jobs**', (r) => r.fulfill({ json: { jobs: [], total: 0 } }));
    await openStudio(page, '/career');
    await expect(page.getByTestId('jd-search')).toHaveAttribute('placeholder', 'No open roles yet');
    await expect(page.getByTestId('jd-roles')).toHaveCount(0);
    // no CV yet: a guide to add one, no scores
    await expect(page.getByTestId('cv-empty')).toContainText('Start with your CV');
    await loadDemo(page, 'finance');
    await page.getByTestId('jd-text').fill('Requirements: Excel, Tally, GST filing');
    await page.getByTestId('jd-analyze').click();
    await expect(page.getByTestId('ats-missing').getByRole('button', { name: /Tally/ })).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('jd-text')).toHaveValue('Requirements: Excel, Tally, GST filing');
    await expect(page.getByTestId('ats-missing').getByRole('button', { name: /GST filing/ })).toBeVisible();
  });
});
