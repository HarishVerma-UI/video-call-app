// One CV everywhere, Edit my CV → Save, apply to a job with a chosen CV, and a top
// search bar that searches the page you're on.

const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio, savedProfile, uploadExampleCv, makePdf } = require('./career-helpers');
const { registerUser } = require('./helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 120_000 });

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function admin(request) {
  const r = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  return { Authorization: `Bearer ${r.token}` };
}
const workspace = async (request, token) =>
  (await (await request.get('/api/career/workspace', { headers: { Authorization: `Bearer ${token}` } })).json()).store;
const mainCv = (store) => (store?.docs ?? []).find((d) => d.kind === 'resume' && !d.deletedAt && d.tags.includes('master-cv'));

test.describe('One CV everywhere', () => {
  test('an upload becomes the main CV in My CVs, keeps its design on the next upload, and can be undone', async ({ page, request }) => {
    const { token } = await signUpAndSignIn(page, request, 'Everywhere Member');
    await uploadExampleCv(page, 'tech');
    await expect(page.getByTestId('cv-undo')).toBeVisible();

    // the same CV is the main CV in My CVs (saved to the account)
    await expect.poll(async () => mainCv(await workspace(request, token))?.basics.headline, { timeout: 15_000 }).toContain('Front-End');
    const first = mainCv(await workspace(request, token));

    // pick a different design in My CVs, then upload another CV: content changes, design stays
    await openStudio(page, `/career/builder/${first.id}`);
    await page.getByTestId('rb-tab-design').click();
    await page.getByTestId('rb-tpl-banner').click();
    await page.getByTestId('rb-save').click();
    await expect(page.locator('.rb-flash')).toContainText('Saved');

    await uploadExampleCv(page, 'healthcare');
    await expect.poll(async () => mainCv(await workspace(request, token))?.basics.headline, { timeout: 15_000 }).toContain('Clinical');
    const second = mainCv(await workspace(request, token));
    expect(second.id).toBe(first.id);
    expect(second.design.template).toBe('banner');
    expect((await savedProfile(request, token)).headline).toContain('Clinical');

    // Undo brings the previous CV back everywhere
    await page.getByTestId('cv-undo-btn').click();
    await expect(page.getByTestId('cv-undo')).toHaveCount(0);
    await expect.poll(async () => (await savedProfile(request, token)).headline, { timeout: 15_000 }).toContain('Front-End');
    await expect.poll(async () => mainCv(await workspace(request, token))?.basics.headline, { timeout: 15_000 }).toContain('Front-End');
  });

  test('Edit my CV from the profile opens the main CV; Save updates the profile too', async ({ page, request }) => {
    const { token } = await signUpAndSignIn(page, request, 'Edit Member');
    await uploadExampleCv(page, 'finance');
    await page.goto('/profile/basics');
    await page.getByTestId('profile-edit-cv').click();
    await expect(page).toHaveURL(/\/career\/builder\/\w+/);
    await expect(page.getByTestId('rb-preview')).toContainText('Finance Controller & FP&A Manager');
    await page.getByRole('button', { name: /Personal details/ }).click();
    await page.getByTestId('rb-headline').fill('Head of FP&A');
    await page.getByTestId('rb-save').click();
    await expect(page.locator('.rb-flash')).toHaveText('Saved everywhere ✓');
    expect((await savedProfile(request, token)).headline).toBe('Head of FP&A');
  });
});

test.describe('Apply with one CV', () => {
  test('a strong ATS match applies in one click with the profile CV (⚡ Easy Apply)', async ({ page, request }) => {
    const H = await admin(request);
    const title = `Angular Lead ${tag()}`;
    const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: {
      title, company: 'Initech', description: 'Lead our Angular front end.', skills: ['Angular', 'TypeScript', 'RxJS'],
    } })).json()).job;
    const { token } = await signUpAndSignIn(page, request, 'Easy Member');
    await uploadExampleCv(page, 'tech');
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${token}` }, data: { bio: 'Front-end lead who ships design systems and fast web apps.' } });

    await page.goto('/jobs');
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await expect(card.getByTestId('job-match')).toContainText('ATS match');
    await expect(card.getByTestId('job-match')).toHaveClass(/jmatch--ats-good/);
    await expect(card.getByTestId('apply-job')).toHaveText('Customize CV / cover note');
    await card.getByTestId('easy-apply').click();
    await expect(page.getByTestId('apply-toast')).toContainText(`Applied to ${title} at Initech with “tech-cv.txt”`, { timeout: 30_000 });
    await expect(card.locator('.jcard__applied')).toBeVisible();
    await expect(card.getByTestId('easy-apply')).toHaveCount(0);
    await expect(card.getByTestId('apply-job')).toBeDisabled();

    const apps = (await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: H })).json()).applicants;
    expect(apps).toHaveLength(1);
    expect(apps[0].cvName).toBe('tech-cv.txt');
    expect(apps[0].atsScore).toBeGreaterThanOrEqual(70);
  });

  test('a low match opens the review popup: CV prep mentor, upload a CV for this job, keep or replace the default', async ({ page, request }) => {
    const H = await admin(request);
    const t = tag();
    const mk = async (n) => (await (await request.post('/api/recruiter/jobs', { headers: H, data: {
      title: `Platform Engineer ${n} ${t}`, company: 'Hooli', description: 'Run our Kubernetes platform.', skills: ['Kubernetes', 'Terraform', 'Go', 'India'],
    } })).json()).job;
    const job1 = await mk('One');
    const job2 = await mk('Two');
    // A CV mentor, picked by the admin for CV prep.
    const mentor = await registerUser(request, 'Meera CV Mentor');
    const MH = { Authorization: `Bearer ${mentor.token}` };
    await request.put('/api/profile', { headers: MH, data: { headline: 'CV coach for platform roles', mentor: true, skills: ['Kubernetes', 'ATS'] } });
    const slot = new Date(Date.now() + 30 * 3600_000); slot.setMinutes(0, 0, 0);
    expect((await request.put('/api/mentor/studio/settings', { headers: MH, data: { tracks: ['cv'], accepting: true, slots: [slot.toISOString()], tz: 'UTC' } })).ok()).toBeTruthy();
    expect((await request.put('/api/admin/mentors/cv-prep', { headers: H, data: { mode: 'pick', mentorId: mentor.user.id } })).ok()).toBeTruthy();
    try {
      const { token } = await signUpAndSignIn(page, request, 'Review Member');
      await uploadExampleCv(page, 'tech');
      await request.put('/api/profile', { headers: { Authorization: `Bearer ${token}` }, data: { bio: 'Front-end lead who ships design systems and fast web apps.' } });

      await page.goto('/jobs');
      const card = page.getByTestId('job-card').filter({ hasText: job1.title });
      await expect(card.getByTestId('job-match')).toHaveClass(/jmatch--ats-low/);
      await expect(card.getByTestId('easy-apply')).toHaveCount(0);
      await expect(card.getByTestId('apply-job')).toHaveText(/Review & Apply \(\d+% match\)/);
      await card.getByTestId('apply-job').click();

      const modal = page.getByTestId('apply-modal');
      await expect(modal.getByTestId('apply-cv-name')).toHaveText('tech-cv.txt');
      await expect(modal.getByTestId('apply-active-cv')).toContainText('Default profile CV');
      // a .txt CV can't be shown, so there is no preview column
      await expect(modal.getByTestId('apply-preview')).toHaveCount(0);
      // only real skills are listed as missing (not "India" or the company)
      await expect(modal.getByTestId('apply-missing')).toHaveCount(3);
      await expect(modal.getByTestId('apply-skills')).not.toContainText('India');
      await modal.getByTestId('apply-missing').first().click();
      await expect(modal.getByTestId('apply-tip')).toContainText('Only add it if you really have it');
      // low match → the CV mentor the admin picked
      await expect(modal.getByTestId('apply-mentor')).toHaveCount(1);
      await expect(modal.getByTestId('apply-mentor')).toContainText('Meera CV Mentor');
      await expect(modal.getByTestId('apply-book-mentor')).toHaveAttribute('href', `/mentors?mentor=${mentor.user.id}`);
      await expect(modal.locator('#apply-note')).toHaveCount(0);

      // upload a CV for this job: it is read and re-scored
      await modal.getByTestId('apply-replace-cv').click();
      const pdf = makePdf(['Ravi Kumar', 'Platform Engineer', 'Summary', 'Platform engineer running Kubernetes on AWS with Terraform.', 'Skills', 'Kubernetes, Terraform, Go, Docker', 'Experience', 'Platform Engineer at Hooli 2020 - Present', 'Ran Kubernetes for 40 services.']);
      await modal.getByTestId('apply-cv-file').setInputFiles({ name: 'platform-cv.pdf', mimeType: 'application/pdf', buffer: pdf });
      await expect(modal.getByTestId('apply-cv-name')).toHaveText('platform-cv.pdf', { timeout: 20_000 });
      await expect(modal.getByTestId('apply-score')).toHaveClass(/is-good/);
      await expect(modal.getByTestId('apply-strong')).toBeVisible();
      await expect(modal.getByTestId('apply-preview')).toBeVisible();
      await expect(modal.getByTestId('apply-mentors')).toHaveCount(0);
      await expect(modal.getByTestId('apply-set-default')).not.toBeChecked();

      // revert, then use it again
      await modal.getByTestId('apply-revert').click();
      await expect(modal.getByTestId('apply-cv-name')).toHaveText('tech-cv.txt');
      await expect(modal.getByTestId('apply-preview')).toHaveCount(0);
      await modal.getByTestId('apply-replace-cv').click();
      await modal.getByTestId('apply-cv-file').setInputFiles({ name: 'platform-cv.pdf', mimeType: 'application/pdf', buffer: pdf });
      await expect(modal.getByTestId('apply-cv-name')).toHaveText('platform-cv.pdf', { timeout: 20_000 });

      await modal.getByTestId('apply-add-note').click();
      await modal.locator('#apply-note').fill('Happy to talk.');
      await expect(modal.getByTestId('submit-application')).toHaveText('Apply with platform-cv.pdf');
      await modal.getByTestId('submit-application').click();
      await expect(page.getByTestId('apply-toast')).toContainText('with “platform-cv.pdf”', { timeout: 30_000 });
      await expect(page.getByTestId('apply-modal')).toHaveCount(0);
      let apps = (await (await request.get(`/api/recruiter/jobs/${job1.id}/applicants`, { headers: H })).json()).applicants;
      expect(apps[0].cvName).toBe('platform-cv.pdf');
      expect(apps[0].note).toBe('Happy to talk.');
      expect(apps[0].atsScore).toBeGreaterThanOrEqual(70);
      // the profile CV is unchanged
      expect((await savedProfile(request, token)).cvName).toBe('tech-cv.txt');

      // second job: this time make it the default profile CV
      const card2 = page.getByTestId('job-card').filter({ hasText: job2.title });
      await card2.getByTestId('apply-job').click();
      await modal.getByTestId('apply-replace-cv').click();
      await modal.getByTestId('apply-cv-file').setInputFiles({ name: 'platform-cv.pdf', mimeType: 'application/pdf', buffer: pdf });
      await expect(modal.getByTestId('apply-cv-name')).toHaveText('platform-cv.pdf', { timeout: 20_000 });
      await modal.getByTestId('apply-set-default').check();
      await modal.getByTestId('submit-application').click();
      await expect(page.getByTestId('apply-toast')).toContainText(job2.title, { timeout: 30_000 });
      await expect.poll(async () => (await savedProfile(request, token)).cvName, { timeout: 15_000 }).toBe('platform-cv.pdf');
      await expect.poll(async () => (await savedProfile(request, token)).headline, { timeout: 15_000 }).toBe('Platform Engineer');
      apps = (await (await request.get(`/api/recruiter/jobs/${job2.id}/applicants`, { headers: H })).json()).applicants;
      expect(apps[0].cvName).toBe('platform-cv.pdf');
    } finally {
      await request.put('/api/admin/mentors/cv-prep', { headers: H, data: { mode: 'rotate' } });
      await request.put('/api/mentor/studio/settings', { headers: MH, data: { tracks: ['cv'], accepting: false, slots: [], tz: 'UTC' } });
    }
  });
});

test.describe('Tailor my CV on the Jobs page', () => {
  test('opens a popup with what is missing; fix it there and apply without leaving Jobs', async ({ page, request }) => {
    const H = await admin(request);
    const title = `Platform Engineer ${tag()}`;
    const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: {
      title, company: 'Hooli', description: 'Run our Kubernetes platform.', requirements: ['Kubernetes, Terraform, AWS'], skills: ['Kubernetes', 'Terraform', 'AWS'],
    } })).json()).job;
    const { token } = await signUpAndSignIn(page, request, 'Tailor Member');
    await uploadExampleCv(page, 'tech');
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${token}` }, data: { bio: 'Engineer who ships reliable platforms and web apps.' } });

    await page.goto('/jobs');
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await card.getByTestId('tailor-cv').click();

    // straight to a copy for this job, with a list of what's missing
    await expect(page).toHaveURL(/\/jobs/);
    await expect(page.locator('#apply-cv-name')).toHaveValue(`CV for ${title}, Hooli`);
    const checks = page.getByTestId('apply-checks');
    await expect(checks).toContainText('Headline doesn’t mention the role');
    const todoBefore = await page.getByTestId('apply-todo').textContent();
    await page.getByTestId('apply-fix-headline').click();
    await expect(page.getByTestId('apply-cv-headline')).toHaveValue(title);
    await expect(checks).toContainText('Headline matches the role.');
    await page.getByRole('button', { name: '+ kubernetes', exact: true }).click();
    await expect(page.getByTestId('apply-todo')).not.toHaveText(todoBefore);

    // apply from the same popup → it closes, Jobs confirms, the recruiter has the tailored CV
    await page.getByTestId('submit-application').click();
    await expect(page.getByTestId('apply-toast')).toContainText(`Applied to ${title} at Hooli`, { timeout: 30_000 });
    await expect(page.getByTestId('apply-modal')).toHaveCount(0);
    await expect(page).toHaveURL(/\/jobs/);
    const apps = (await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: H })).json()).applicants;
    expect(apps[0].cvName).toBe(`CV for ${title}, Hooli`);

    // Tailor again later reuses the same copy (no duplicates)
    const store = await workspace(request, token);
    expect(store.docs.filter((d) => d.tags.includes(`job:${job.id}`)).length).toBe(1);
  });
});

test.describe('Jobs on other sites', () => {
  test('Tailor and Apply open the popup too; the CV downloads and the company page opens', async ({ page, request, context }) => {
    const H = await admin(request);
    const title = `Frontend Engineer ${tag()}`;
    await request.post('/api/recruiter/jobs', { headers: H, data: {
      title, company: 'Infisical', description: 'Build our React dashboard.', skills: ['React', 'TypeScript'], applyUrl: 'https://jobs.example.test/apply/123', source: 'Y Combinator',
    } });
    const { token } = await signUpAndSignIn(page, request, 'External Member');
    await uploadExampleCv(page, 'tech');
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${token}` }, data: { bio: 'Front-end lead who ships design systems and fast web apps.' } });
    await context.route('https://jobs.example.test/**', (r) => r.fulfill({ body: '<h1>Apply</h1>', contentType: 'text/html' }));

    await page.goto('/jobs');
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await card.getByTestId('tailor-cv').click();
    await expect(page).toHaveURL(/\/jobs/);
    await expect(page.locator('#apply-cv-name')).toHaveValue(`CV for ${title}, Infisical`);
    await expect(page.getByTestId('apply-external-note')).toContainText('jobs.example.test');
    await page.getByRole('button', { name: '+ react', exact: true }).click();

    const download = page.waitForEvent('download');
    const site = context.waitForEvent('page');
    await page.getByTestId('submit-application').click();
    expect((await download).suggestedFilename()).toMatch(/^CV-for-Frontend-Engineer.*\.pdf$/);
    expect((await site).url()).toBe('https://jobs.example.test/apply/123');
    await expect(page.getByTestId('apply-toast')).toContainText('apply page is open in a new tab');
    await expect(page.getByTestId('apply-modal')).toHaveCount(0);
    await expect(card.locator('.jcard__applied')).toBeVisible();
    await expect.poll(async () => (await workspace(request, token)).apps.some((a) => a.role === title && a.status === 'applied'), { timeout: 10_000 }).toBe(true);
  });
});

test.describe('Search on every page', () => {
  test('the top search bar searches the page you are on and stays there', async ({ page, request }) => {
    const H = await admin(request);
    const word = `Zebra${tag()}`;
    await request.post('/api/recruiter/jobs', { headers: H, data: { title: `${word} Engineer`, company: 'Acme' } });
    await signUpAndSignIn(page, request, 'Searcher');

    await page.goto('/jobs');
    const top = page.getByTestId('global-search');
    await expect(top).toHaveAttribute('placeholder', /Search jobs/);
    await top.fill(word);
    await expect(page).toHaveURL(/\/jobs$/);
    await expect(page.getByTestId('jobs-search')).toHaveValue(word);
    await expect(page.getByTestId('job-card')).toHaveCount(1);
    await expect(page.getByTestId('job-card')).toContainText(`${word} Engineer`);

    // each page keeps its own text
    await page.getByTestId('top-requests').click();
    await expect(top).toHaveAttribute('placeholder', 'Search your connections');
    await expect(top).toHaveValue('');
    await page.getByTestId('rail-jobs').click();
    await expect(top).toHaveValue(word);

    // the page's own box drives the top bar too
    await page.getByTestId('jobs-search').fill('');
    await expect(top).toHaveValue('');

    await page.getByTestId('top-messages').click();
    await expect(top).toHaveAttribute('placeholder', 'Search conversations');
    await top.fill('nobody-here');
    await expect(page.getByTestId('messages-search')).toHaveValue('nobody-here');
    await expect(page).toHaveURL(/\/messages/);

    // pages without a list to search have no search bar
    await page.goto('/profile');
    await expect(top).toHaveCount(0);
  });
});
