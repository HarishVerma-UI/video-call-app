// One CV everywhere, Edit my CV → Save, apply to a job with a chosen CV, and a top
// search bar that searches the page you're on.

const { test, expect } = require('@playwright/test');
const { signUpAndSignIn, openStudio, savedProfile, uploadExampleCv } = require('./career-helpers');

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

test.describe('Apply with a CV', () => {
  test('pick the main CV or make one for the job, add a keyword, apply; the recruiter gets the CV', async ({ page, request }) => {
    const H = await admin(request);
    const title = `Angular Lead ${tag()}`;
    const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: {
      title, company: 'Initech', description: 'Lead our Angular front end.', requirements: ['Angular, TypeScript, Storybook'], skills: ['Angular', 'TypeScript', 'Storybook'],
    } })).json()).job;

    const { token } = await signUpAndSignIn(page, request, 'Applying Member');
    await uploadExampleCv(page, 'tech');
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${token}` }, data: { bio: 'Front-end lead who ships design systems and fast web apps.' } });

    await page.goto('/jobs');
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await card.getByTestId('apply-job').click();

    // Step 1: the main CV is listed with a score for this job
    const list = page.getByTestId('apply-cv-list');
    await expect(list.getByTestId('apply-cv-option').first()).toContainText('Main CV');
    await expect(page.getByText('Missing from this CV:')).toBeVisible();

    // Create a CV for this job: a copy, edited here; the main CV is not touched
    await page.getByTestId('apply-create-cv').click();
    await expect(page.getByTestId('apply-edit')).toContainText(`CV for ${title}, Initech`);
    await page.getByRole('button', { name: '+ storybook', exact: true }).click();
    await page.getByTestId('apply-back').click();
    await expect(list.getByTestId('apply-cv-option').filter({ hasText: 'Made for this job' })).toBeVisible();
    await expect(page.locator('.apply-cv__row.is-on')).toContainText(`CV for ${title}`);

    await page.locator('#apply-note').fill('Happy to talk.');
    await page.getByTestId('submit-application').click();
    // the popup closes and the Jobs page confirms it
    await expect(page.getByTestId('apply-toast')).toContainText(`with “CV for ${title}, Initech”`, { timeout: 30_000 });
    await expect(page.getByTestId('apply-modal')).toHaveCount(0);
    await expect(card.getByTestId('apply-job')).toBeDisabled();

    // the recruiter sees the attached CV; the member sees which CV was sent
    const apps = (await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: H })).json()).applicants;
    expect(apps[0].cvName).toBe(`CV for ${title}, Initech`);
    expect(apps[0].cvUrl).toBeTruthy();
    const pdf = await request.get(apps[0].cvUrl);
    expect(pdf.ok()).toBeTruthy();
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
    await expect.poll(async () => (await workspace(request, token)).apps.some((a) => a.role === title && a.status === 'applied'), { timeout: 10_000 }).toBe(true);
    const store = await workspace(request, token);
    expect(mainCv(store).sections.find((s) => s.kind === 'skills').items.some((i) => /storybook/i.test(i.title))).toBe(false);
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
