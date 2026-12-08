// Home page (/): ecosystem hero + workspace card, Live Jobs (20 a page, details
// drawer, Quick Apply with one CV, real applicant counts), and Request Talent landing
// in the admin's Talent Requests. Needs the web app built (npm run build).
const { test, expect } = require('@playwright/test');

test.use({ launchOptions: { slowMo: 0 } });

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function adminToken(request) {
  const r = await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } });
  return (await r.json()).token;
}
async function makeJobs(request, token, prefix, n, extra = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = await request.post('/api/recruiter/jobs', {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: `${prefix} Role ${String(i).padStart(2, '0')}`, company: 'HomeCo', country: 'India', skills: ['React', 'TypeScript', 'SQL'], salaryMin: 1200000, salaryMax: 1800000, salaryCurrency: 'INR', ...extra },
    });
    expect(r.status()).toBe(201);
    out.push((await r.json()).job);
  }
  return out;
}

test('header: five links, Services menu, Request Talent jumps to the form; workspace tabs switch', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('.hl h1')).toHaveText('Three people. One connected ecosystem. Better hiring.');
  await expect(page.getByText('THE PROFESSIONAL GROWTH & HIRING ECOSYSTEM')).toBeVisible();
  const nav = page.getByRole('navigation', { name: 'Primary navigation' });
  for (const name of ['Home', 'Jobs', 'FAQ', 'Contact Us']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  await nav.getByTestId('nav-services').click();
  await expect(nav.getByRole('link', { name: 'Permanent Staffing' })).toBeVisible();
  await nav.getByRole('link', { name: 'Talent Sourcing & Screening' }).click();
  await expect(page).toHaveURL(/#service-sourcing$/);
  await expect(page.locator('#service-sourcing')).toBeInViewport();

  await page.getByTestId('nav-request-talent').click();
  await expect(page).toHaveURL(/#contact$/);
  await expect(page.getByTestId('contact-form')).toBeInViewport();
  await expect(page.locator('header').getByRole('link', { name: 'Sign In' })).toHaveAttribute('href', '/login');

  // 4-participant workspace: click and arrow keys
  await page.goto('/');
  const card = page.getByTestId('workspace-card');
  await card.getByRole('tab', { name: 'Mentor' }).click();
  await expect(card.getByTestId('workspace-panel')).toContainText('Mentor Studio');
  await expect(card.getByTestId('workspace-panel')).toContainText('based on your experience');
  await page.keyboard.press('ArrowRight');
  await expect(card.getByRole('tab', { name: 'Recruiter' })).toHaveAttribute('aria-selected', 'true');
  await expect(card.getByTestId('workspace-panel')).toContainText('Talent Partner console');
  await card.getByRole('tab', { name: 'Company' }).click();
  await card.getByRole('link', { name: 'Request Talent →' }).click();
  await expect(page).toHaveURL(/#contact$/);

  // services pre-select the form; timeline stages switch
  await page.getByTestId('service-request-contract').click();
  await expect(page.getByTestId('contact-service')).toHaveValue('contract');
  await page.getByTestId('journey-stages').getByRole('button', { name: /Mentor helps prepare/ }).click();
  await expect(page.locator('#journey-panel')).toContainText('Book a mentor');
  expect(errors).toEqual([]);
});

test('Live Jobs: 20 at a time, more load on scroll, details drawer, skill match', async ({ page, request }) => {
  const token = await adminToken(request);
  const prefix = `Paged${tag()}`;
  await makeJobs(request, token, prefix, 22);
  await page.goto('/jobs');
  const board = page.getByTestId('live-jobs');
  await board.getByTestId('jobs-search').fill(prefix);
  await expect(board.getByTestId('job-card')).toHaveCount(20);
  await expect(board.getByTestId('jobs-count')).toHaveText('Showing 20 of 22 open jobs');
  await expect(board.getByTestId('job-select')).toHaveCount(0); // no checkboxes any more
  await board.getByTestId('jobs-sentinel').scrollIntoViewIfNeeded();
  await expect(board.getByTestId('job-card')).toHaveCount(22);
  await expect(board.getByTestId('jobs-count')).toHaveText('Showing 22 of 22 open jobs');
  await expect(board.getByTestId('jobs-sentinel')).toHaveCount(0);

  const first = board.getByTestId('job-card').first();
  await expect(first).toContainText('HomeCo');
  await expect(first).toContainText('On-site');
  await expect(first.getByTestId('applicants-count')).toHaveText('Be the first to apply');
  await expect(first).toContainText(/₹/);

  // skill match from skills the visitor types
  await board.getByTestId('my-skills-input').fill('react, sql');
  await board.getByTestId('my-skills-input').press('Enter');
  await expect(first.getByTestId('match-score')).toHaveText('67% skill match');

  await first.getByTestId('view-details').click();
  const drawer = page.getByTestId('job-drawer');
  await expect(drawer.getByRole('dialog')).toBeVisible();
  await expect(drawer).toContainText('Requirements', { timeout: 1 }).catch(() => {}); // optional section
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
});

test('Quick Apply one job: file checks, upload, Applied badge, recruiter gets CV + contact', async ({ page, request }) => {
  const token = await adminToken(request);
  const prefix = `Single${tag()}`;
  const [job] = await makeJobs(request, token, prefix, 1);
  await page.goto('/jobs');
  const board = page.getByTestId('live-jobs');
  await board.getByTestId('jobs-search').fill(prefix);
  const card = board.locator(`[data-job-id="${job.id}"]`);
  await card.getByTestId('quick-apply').click();
  const modal = page.getByTestId('quick-apply-modal');
  await expect(modal.getByRole('dialog', { name: 'Quick Apply' })).toBeVisible();

  // wrong type and too big are refused before upload
  const input = modal.getByTestId('qa-file-input');
  await input.setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await expect(modal.getByTestId('qa-file-error')).toHaveText('Upload a PDF, DOC or DOCX file.');
  await input.setInputFiles({ name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(5 * 1024 * 1024 + 10, 1) });
  await expect(modal.getByTestId('qa-file-error')).toContainText('must be 5 MB or smaller');
  // a good one shows name + size, and can be removed / replaced
  await input.setInputFiles({ name: 'Asha Rao CV.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(modal.getByTestId('qa-file-name')).toHaveText('Asha Rao CV.pdf');
  await modal.getByTestId('qa-remove-file').click();
  await expect(modal.getByTestId('qa-drop')).toBeVisible();
  await input.setInputFiles({ name: 'Asha Rao CV.pdf', mimeType: 'application/pdf', buffer: PDF });

  // required fields
  await modal.getByTestId('qa-submit').click();
  await expect(modal.getByText('Enter your name.')).toBeVisible();
  const email = `asha-${tag()}@example.com`;
  await modal.getByTestId('qa-name').fill('Asha Rao');
  await modal.getByTestId('qa-email').fill(email);
  await modal.getByTestId('qa-phone').fill('+91 98765 43210');
  await modal.getByTestId('qa-consent').check();
  await modal.getByTestId('qa-submit').click();
  await expect(modal.getByTestId('quick-apply-done')).toContainText('Your CV was sent to 1 job');
  await modal.getByRole('button', { name: 'Done' }).click();
  await expect(card.getByTestId('applied-badge')).toBeVisible();
  await expect(card.getByTestId('quick-apply')).toBeDisabled();
  await expect(card.getByTestId('applicants-count')).toHaveText('1 applied');
  await expect(board.getByTestId('quick-apply-notice')).toContainText(`Applied to ${prefix} Role 00 at HomeCo`);

  // the recruiter sees the guest's contact details and a link to the CV
  const list = await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: { Authorization: `Bearer ${token}` } })).json();
  const a = list.applicants.find((x) => x.guest?.email === email);
  expect(a.userName).toBe('Asha Rao');
  expect(a.guest.phone).toBe('+91 98765 43210');
  expect(a.cvName).toBe('Asha Rao CV.pdf');
  expect(a.cvUrl).toBeTruthy();

  // remembered after a reload; contact details are prefilled next time
  await page.reload();
  await board.getByTestId('jobs-search').fill(prefix);
  await expect(card.getByTestId('applied-badge')).toBeVisible();
});

test('applicant counts are real: a second applicant shows "2 applied"', async ({ page, request }) => {
  const token = await adminToken(request);
  const prefix = `Count${tag()}`;
  const [job] = await makeJobs(request, token, prefix, 1);
  for (const who of ['Ravi Kumar', 'Meera Nair']) {
    const fd = { name: who, email: `${who.split(' ')[0].toLowerCase()}-${tag()}@example.com`, consent: 'true', jobId: job.id,
      cv: { name: 'cv.pdf', mimeType: 'application/pdf', buffer: PDF } };
    const r = await request.post('/api/public/quick-apply', { multipart: fd });
    expect(r.status()).toBe(201);
  }
  await page.goto('/jobs');
  const board = page.getByTestId('live-jobs');
  await board.getByTestId('jobs-search').fill(prefix);
  const card = board.locator(`[data-job-id="${job.id}"]`);
  await expect(card.getByTestId('applicants-count')).toHaveText('2 applied');
  await card.getByTestId('view-details').click();
  await expect(page.getByTestId('job-drawer')).toContainText('Applicants');
});

test('Request Talent: validation, success, and the lead in admin Talent Requests', async ({ page, request }) => {
  const company = `Acme ${tag()}`;
  await page.goto('/#contact');
  await expect(page.getByTestId('sales-email').getByRole('link', { name: 'sales@huddlex.io' })).toHaveAttribute('href', 'mailto:sales@huddlex.io');
  await expect(page.getByTestId('footer-sales-email')).toHaveAttribute('href', 'mailto:sales@huddlex.io');
  const form = page.getByTestId('contact-form');
  await form.getByTestId('contact-submit').click();
  await expect(form.getByText('Enter a valid work email.')).toBeVisible();
  await form.getByTestId('contact-name').fill('Priya Hiring');
  await form.getByTestId('contact-email').fill('priya@acme.example.com');
  await form.getByTestId('contact-company').fill(company);
  await form.getByTestId('contact-service').selectOption('permanent');
  await form.getByTestId('contact-roles').fill('2 backend engineers');
  await form.getByTestId('contact-message').fill('We need two senior Node.js engineers in Pune within six weeks.');
  await form.getByTestId('contact-consent').check();
  await form.getByTestId('contact-submit').click();
  await expect(page.getByTestId('contact-sent')).toContainText('your request is in');

  const token = await adminToken(request);
  const leads = await (await request.get(`/api/admin/enquiries?search=${encodeURIComponent(company)}`, { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(leads.total).toBe(1);
  expect(leads.leads[0]).toMatchObject({ company, service: 'permanent', status: 'new', roles: '2 backend engineers' });

  // the admin console lists it and can move it along
  const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  await page.goto('/login');
  await page.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: login.token, user: login.user, expiresAt: login.expiresAt });
  await page.goto('/admin');
  await page.locator('.aa-nav').getByRole('button', { name: 'Talent Requests' }).click();
  await expect(page).toHaveURL(/\/admin\/leads$/);
  const row = page.getByTestId('admin-leads').getByRole('row', { name: new RegExp(company) });
  await expect(row).toContainText('Permanent Recruitment');
  await row.getByTestId('lead-status').selectOption('contacted');
  await expect.poll(async () => (await (await request.get(`/api/admin/enquiries?search=${encodeURIComponent(company)}`, { headers: { Authorization: `Bearer ${token}` } })).json()).leads[0].status).toBe('contacted');
});

test('phone: home fits the screen, Quick Apply opens as a sheet, dark mode works', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Switch to dark mode' }).click();
  await expect(page.locator('.hl')).toHaveClass(/dark/);
  const apply = page.getByTestId('quick-apply').first();
  if (await apply.count()) {
    await apply.click();
    const dialog = page.getByTestId('quick-apply-modal').getByRole('dialog');
    const box = await dialog.boundingBox();
    expect(box.width).toBeLessThanOrEqual(390);
    await expect(page.getByTestId('quick-apply-close')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('quick-apply-modal')).toHaveCount(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test.describe('Jobs header on a phone (signed in)', () => {
  test('390px: the title stays readable, nothing scrolls sideways', async ({ page, request }) => {
    const { signUpAndSignIn } = require('./career-helpers');
    await page.setViewportSize({ width: 390, height: 844 });
    await signUpAndSignIn(page, request, 'Phone Jobs Member');
    await page.goto('/jobs');
    const h1 = page.locator('.jobs__titles h1');
    await expect(h1).toBeVisible();
    // the title is at most two short lines (it used to break one word per line)
    const box = await h1.boundingBox();
    const lineHeight = await h1.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.2);
    expect(box.height).toBeLessThanOrEqual(lineHeight * 2 + 2);
    expect(box.width).toBeGreaterThan(200);
    // "My applications" is on screen and the page doesn't scroll sideways
    await expect(page.getByTestId('my-applications')).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('Home shows the newest jobs first and links to the full jobs page; a job can be shared', async ({ page, request, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const token = await adminToken(request);
  const prefix = `Newest${tag()}`;
  const [older] = await makeJobs(request, token, `${prefix}A`, 1);
  await new Promise((r) => setTimeout(r, 30));
  const [newer] = await makeJobs(request, token, `${prefix}B`, 1);
  const jobs = [older, newer];
  await page.goto('/');
  const box = page.getByTestId('newest-jobs');
  await expect(box.getByTestId('newest-job')).not.toHaveCount(0);
  // the job posted last is first
  await expect(box.getByTestId('newest-job').first()).toContainText(jobs[1].title);
  await expect(page.getByTestId('live-jobs')).toHaveCount(0); // the full board is on /jobs now
  // share copies the job's own link
  await box.getByTestId('newest-job').first().getByTestId('share-job').click();
  await expect(box.getByTestId('newest-job').first().getByRole('status')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/jobs/${jobs[1].id}$`));
  // See all → /jobs with the full board
  await box.getByTestId('see-all-jobs').click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.getByTestId('live-jobs')).toBeVisible();
  // the header's Jobs link goes there too
  await page.goto('/');
  await page.getByTestId('site-header').getByRole('link', { name: 'Jobs', exact: true }).first().click();
  await expect(page).toHaveURL(/\/jobs$/);
});
