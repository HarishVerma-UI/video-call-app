// Talent partner tools, end to end: an admin turns on extras for one partner; the partner
// searches with the query builder, saves the query, puts a candidate forward for a job,
// changes the status with the email preview and a note, edits a status email template,
// creates a candidate, and shows an extra column that survives a reload.

const { test, expect } = require('@playwright/test');
const { signInWithCode } = require('./career-helpers');
const { registerUser } = require('./helpers');

test.use({ launchOptions: { slowMo: 0 } });

const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
async function adminHeaders(request) {
  const r = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  return { Authorization: `Bearer ${r.token}` };
}
/** Open the app already signed in (keeps the run under the sign-in rate limit). */
async function useSession(page, body) {
  await page.goto('/login');
  await page.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: body.token, user: body.user, expiresAt: body.expiresAt });
}
async function partnerNav(page, label) {
  await page.locator('.aa-nav__item', { hasText: label }).click();
  await expect(page.locator('.aa-topbar__title')).toHaveText(label);
}

test.describe('UI: Talent partner tools', () => {
  test('admin grants permissions; the partner queries, puts forward, emails and edits templates', async ({ page, request }) => {
    test.setTimeout(150_000);
    const H = await adminHeaders(request);
    const t = tag();
    const skill = `Zigzag${t}`;

    // A talent partner (no extras yet), a job of theirs, and a job seeker with a rare skill
    const partner = await registerUser(request, `Megha Partner ${t}`);
    expect((await request.patch(`/api/admin/users/${partner.user.id}`, { headers: H, data: { role: 'recruiter' } })).ok()).toBe(true);
    const PH = { Authorization: `Bearer ${partner.token}` };
    const jobTitle = `Platform Lead ${t}`;
    expect((await request.post('/api/recruiter/jobs', { headers: PH, data: { title: jobTitle, company: 'Acme', skills: ['Go'] } })).status()).toBe(201);
    const seeker = await registerUser(request, `Priya Seeker ${t}`);
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${seeker.token}` }, data: { headline: 'Platform engineer', location: 'Pune', skills: [skill, 'Go'] } });

    // Step 1: without permissions the partner sees "ask an admin" notes, not the tools
    await useSession(page, partner);
    await page.goto('/recruiter');
    await expect(page.locator('.aa-topbar__title')).toHaveText('Dashboard');
    await expect(page.getByTestId('feature-locked')).toBeVisible();
    await expect(page.locator('.aa-nav__item', { hasText: 'Add candidate' })).toHaveCount(0);
    await partnerNav(page, 'Talent Pool');
    await expect(page.getByTestId('feature-locked')).toContainText('Query builder');
    await expect(page.getByTestId('query-builder')).toHaveCount(0);

    // Step 2: the admin turns on search, create and templates (not stats), with a confirmation
    const admin = await page.context().browser().newContext();
    const ap = await admin.newPage();
    await signInWithCode(ap, 'admin@example.test');
    await expect(ap.getByTestId('rail-admin')).toBeVisible({ timeout: 10_000 });
    await ap.goto('/admin');
    await ap.locator('.aa-nav__item', { hasText: 'Users' }).click();
    await ap.getByPlaceholder('Search candidates by name, email…').fill(partner.creds.email);
    const row = ap.locator('.aa-table-wrap tbody tr', { hasText: partner.creds.email });
    await expect(row).toHaveCount(1);
    await row.getByTitle('Edit user').click();
    const perms = ap.getByTestId('talent-permissions');
    await expect(perms).toBeVisible();
    for (const p of ['talent.search', 'talent.create', 'talent.templates']) await perms.getByTestId(`perm-${p}`).check();
    await ap.getByRole('button', { name: 'Save changes' }).click();
    await expect(ap.getByTestId('confirm-dialog')).toContainText('Query builder search');
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.locator('.aa-msg--ok', { hasText: 'Saved.' })).toBeVisible();
    await admin.close();

    // Step 3: after a reload the partner has the query builder; stats stay locked
    await page.reload();
    await expect(page.getByTestId('feature-locked')).toContainText('Stats');
    await partnerNav(page, 'Talent Pool');
    await expect(page.getByTestId('query-builder')).toBeVisible();
    await expect(page.locator('.aa-nav__item', { hasText: 'Add candidate' })).toBeVisible();
    await expect(page.locator('.aa-nav__item', { hasText: 'Email templates' })).toBeVisible();

    // Step 4: a query: skills has any of <rare skill> (the default experience rule removed)
    const qb = page.getByTestId('query-builder');
    await qb.getByTestId('qb-rule').nth(1).getByRole('button', { name: 'Remove rule' }).click();
    await expect(qb.getByTestId('qb-rule')).toHaveCount(1);
    await qb.getByTestId('qb-value').first().fill(skill);
    await qb.getByTestId('qb-run').click();
    await expect(page.getByTestId('qb-total')).toContainText('1 person matches');
    await expect(page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name })).toHaveCount(1);

    // ...saved, and listed under Saved queries
    await qb.getByTestId('qb-save').click();
    await qb.getByTestId('qb-name').fill(`Rare skill ${t}`);
    await qb.getByTestId('qb-save-ok').click();
    await expect(qb.getByTestId('qb-saved').locator('option', { hasText: `Rare skill ${t}` })).toHaveCount(1);

    // Step 5: put the person forward for the partner's job (with a confirmation)
    await page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name }).getByTestId('pool-forward').click();
    const modal = page.getByTestId('apply-jobs');
    await modal.getByTestId('apply-jobs-q').fill(jobTitle);
    await modal.locator('label', { hasText: jobTitle }).getByTestId('apply-job-option').check();
    await modal.getByTestId('apply-jobs-submit').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText(jobTitle);
    await page.getByTestId('confirm-ok').click();
    await expect(modal.getByTestId('apply-jobs-result')).toContainText('1 application made');
    await modal.getByRole('button', { name: 'Done' }).click();

    // Step 6: Candidates shows "added by" the partner; a status change previews the email
    await partnerNav(page, 'Candidates');
    const cand = page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name });
    await expect(cand.getByTestId('added-by')).toHaveText(partner.user.name);
    await cand.getByTestId('applicant-status').selectOption('interview');
    const dlg = page.getByTestId('confirm-dialog');
    await expect(dlg.getByTestId('status-email-subject')).toHaveText(`Interview for ${jobTitle} at Acme`);
    await dlg.getByTestId('status-note').fill('Tuesday 10:30 IST on Google Meet.');
    await expect(dlg.getByTestId('status-email')).toContainText('Tuesday 10:30 IST');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('status-flash')).toContainText('Interview');
    await expect(cand).toContainText('Interview');
    // cancelling a change leaves the status alone
    await cand.getByTestId('applicant-status').selectOption('rejected');
    await page.getByTestId('confirm-cancel').click();
    await expect(cand.getByTestId('applicant-status')).toHaveValue('interview');

    // Step 7: an extra column, kept after a reload
    await page.getByTestId('columns-btn').click();
    await page.getByTestId('columns-menu').getByTestId('col-skills').check();
    await page.keyboard.press('Escape');
    await expect(page.locator('.aa-table-wrap thead th', { hasText: 'Skills' })).toBeVisible();
    await page.reload();
    await partnerNav(page, 'Candidates');
    await expect(page.locator('.aa-table-wrap thead th', { hasText: 'Skills' })).toBeVisible();
    await expect(page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name })).toContainText(skill);

    // Step 8: the partner's own "Shortlisted" email
    await partnerNav(page, 'Email templates');
    await page.getByTestId('tpl-shortlisted').click();
    await page.getByTestId('tpl-subject').fill('{{first_name}}, you are on our shortlist for {{job_title}}');
    await page.getByTestId('tpl-save').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.locator('.aa-msg--ok', { hasText: 'Saved.' })).toBeVisible();
    await expect(page.getByTestId('tpl-shortlisted')).toContainText('Edited');
    // ...which the next status change uses
    await partnerNav(page, 'Candidates');
    await page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name }).getByTestId('applicant-status').selectOption('shortlisted');
    await expect(page.getByTestId('status-email-subject')).toHaveText(`Priya, you are on our shortlist for ${jobTitle}`);
    await page.getByTestId('confirm-cancel').click();

    // Step 9: add a candidate; the finished screen offers to put them forward
    await partnerNav(page, 'Add candidate');
    await page.getByTestId('cv-name').fill(`Ravi Added ${t}`);
    await page.getByTestId('cv-email').fill(`ravi-${t}@example.test`);
    await expect(page.getByLabel('Account type')).toHaveCount(0);
    await page.getByTestId('cv-create-submit').click();
    await expect(page.getByTestId('cv-create-done')).toContainText(`Ravi Added ${t}`);
    await page.getByTestId('cv-put-forward').click();
    await expect(page.getByTestId('apply-jobs')).toContainText(`Ravi Added ${t}`);
  });

  test('admin edits a status email for everyone and changes an application status with a note', async ({ page, request }) => {
    test.setTimeout(90_000);
    const H = await adminHeaders(request);
    const t = tag();
    const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: { title: `Data Analyst ${t}`, company: 'Globex' } })).json()).job;
    const seeker = await registerUser(request, `Sana Applicant ${t}`);
    // (a super admin can put anyone forward; members need a 70%-ready profile to apply themselves)
    const put = await request.post(`/api/recruiter/candidates/${seeker.user.id}/apply`, { headers: H, data: { jobIds: [job.id] } });
    expect((await put.json()).applied).toHaveLength(1);

    await signInWithCode(page, 'admin@example.test');
    await expect(page.getByTestId('rail-admin')).toBeVisible({ timeout: 10_000 });
    await page.goto('/admin');
    await page.locator('.aa-nav__item', { hasText: 'Status emails' }).click();
    await expect(page.locator('.aa-topbar__title')).toHaveText('Status emails');
    await page.getByTestId('tpl-on_hold').click();
    await page.getByTestId('tpl-subject').fill(`On hold for now: {{job_title}} ${t}`);
    await page.getByTestId('tpl-save').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('every talent partner');
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('tpl-on_hold')).toContainText('Edited');

    await page.locator('.aa-nav__item', { hasText: 'Applications' }).click();
    await page.getByPlaceholder('Search applications by candidate…').fill(seeker.user.name);
    const row = page.locator('.aa-table-wrap tbody tr', { hasText: seeker.user.name });
    await expect(row).toHaveCount(1);
    await row.getByTestId('admin-app-status').selectOption('on_hold');
    await expect(page.getByTestId('status-email-subject')).toHaveText(`On hold for now: Data Analyst ${t} ${t}`);
    await page.getByTestId('status-notify').uncheck();
    await page.getByTestId('confirm-ok').click();
    await expect(page.locator('.aa-msg--ok', { hasText: 'no email' })).toBeVisible();
    await expect(row).toContainText('On hold');

    // put the default back so other runs see the built-in text
    await page.locator('.aa-nav__item', { hasText: 'Status emails' }).click();
    await page.getByTestId('tpl-on_hold').click();
    await page.getByTestId('tpl-reset').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('tpl-on_hold')).not.toContainText('Edited');
  });
  test('the partner edits a job post, then adds and updates jobs from JSON', async ({ page, request }) => {
    test.setTimeout(90_000);
    const H = await adminHeaders(request);
    const t = tag();
    const partner = await registerUser(request, `Ravi Partner ${t}`);
    expect((await request.patch(`/api/admin/users/${partner.user.id}`, { headers: H, data: { role: 'recruiter' } })).ok()).toBe(true);
    const PH = { Authorization: `Bearer ${partner.token}` };
    const first = (await (await request.post('/api/recruiter/jobs', { headers: PH, data: { title: `Angular Dev ${t}`, company: 'Acme', country: 'Pune, IN', skills: ['Angular'] } })).json()).job;
    const second = (await (await request.post('/api/recruiter/jobs', { headers: PH, data: { title: `QA Lead ${t}`, company: 'Acme' } })).json()).job;

    await useSession(page, partner);
    await page.goto('/recruiter');
    await partnerNav(page, 'My Jobs');

    // Edit: the form opens filled in; saving asks first; the table shows the new title
    const row = page.locator('.aa-table-wrap tbody tr', { hasText: first.title });
    await row.getByTestId('job-edit').click();
    const drawer = page.getByTestId('job-edit-drawer');
    await expect(drawer.getByTestId('job-title')).toHaveValue(first.title);
    await expect(drawer.getByLabel('Location')).toHaveValue('Pune, IN');
    await drawer.getByTestId('job-title').fill(`Senior Angular Dev ${t}`);
    await drawer.getByLabel('Location').fill('');
    await drawer.getByTestId('job-save').click();
    await expect(page.getByTestId('confirm-dialog')).toContainText('Save changes to this job?');
    await page.getByTestId('confirm-ok').click();
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('job-flash')).toContainText(`Senior Angular Dev ${t}`);
    await expect(page.locator('.aa-table-wrap tbody tr', { hasText: `Senior Angular Dev ${t}` })).toHaveCount(1);
    const saved = (await (await request.get('/api/recruiter/jobs', { headers: PH })).json()).jobs.find((j) => j.id === first.id);
    expect(saved.country).toBe('');

    // Bulk JSON: the sample fills the box; then one new job + one update + one bad item
    await partnerNav(page, 'Post a Job');
    await page.getByTestId('job-mode-json').click();
    await page.getByTestId('job-import-sample').click();
    await expect(page.getByTestId('job-import-json')).toHaveValue(/Senior Angular Developer/);
    const json = [
      { title: `Data Analyst ${t}`, company: 'Globex', category: 'data', skills: ['SQL', 'Python'] },
      { id: second.id, active: false, salaryMax: 900000 },
      { id: 'not-mine', active: false },
    ];
    await page.getByTestId('job-import-json').fill(JSON.stringify(json, null, 2));
    await page.getByTestId('job-import-verify').click();
    const preview = page.getByTestId('job-import-preview');
    await expect(preview).toContainText('1 new');
    await expect(preview).toContainText('1 update');
    await expect(preview).toContainText('1 skipped');
    await expect(preview).toContainText('not one of your jobs');
    await expect(preview).toContainText('salaryMax, active');
    await page.getByTestId('job-import-run').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('job-import-result')).toContainText('Posted 1 new job and updated 1.');
    const jobs = (await (await request.get('/api/recruiter/jobs', { headers: PH })).json()).jobs;
    expect(jobs.find((j) => j.title === `Data Analyst ${t}`)?.category).toBe('data');
    const upd = jobs.find((j) => j.id === second.id);
    expect(upd.active).toBe(false);
    expect(upd.salaryMax).toBe(900000);
    expect(upd.title).toBe(second.title);
  });
  test('Write with AI: a corner chat box fills the job form; it minimises and the post goes out', async ({ page, request }) => {
    const H = await adminHeaders(request);
    const t = tag();
    const partner = await registerUser(request, `Neha Partner ${t}`);
    expect((await request.patch(`/api/admin/users/${partner.user.id}`, { headers: H, data: { role: 'recruiter' } })).ok()).toBe(true);
    // The AI itself is mocked: this test is about the chat box and the form.
    const draft = {
      title: `Senior Angular Developer ${t}`, company: 'Acme Software', category: 'tech', type: 'full-time', experience: 'senior',
      country: 'Bengaluru, IN', remote: false, salaryMin: 2500000, salaryMax: 4000000, salaryCurrency: '₹',
      description: 'Build and own customer-facing Angular apps with a small product team, from design to release.',
      requirements: ['5+ years with Angular', 'Strong TypeScript'], skills: ['Angular', 'TypeScript', 'RxJS'],
    };
    await page.route('**/api/recruiter/job-ai', (route) => (route.request().method() === 'GET'
      ? route.fulfill({ json: { configured: true } })
      : route.fulfill({ json: { reply: 'Done! I wrote the description, requirements and keywords. Anything to change?', suggestions: ['Make it shorter'], missing: [], ready: true, draft } })));

    await useSession(page, partner);
    await page.goto('/recruiter');
    await partnerNav(page, 'Post a Job');
    await page.getByTestId('job-mode-ai').click();
    const chat = page.getByTestId('job-ai');
    await expect(chat).toBeVisible();
    await expect(chat).toHaveCSS('position', 'fixed');
    await chat.getByRole('button', { name: 'Senior Angular Developer in Bengaluru, hybrid' }).click();
    await expect(chat.getByTestId('job-ai-user')).toHaveText('Senior Angular Developer in Bengaluru, hybrid');
    await expect(chat.getByTestId('job-ai-assistant').last()).toContainText('I wrote the description');
    await expect(chat.getByTestId('job-ai-ready')).toContainText('Draft ready');

    const form = page.getByTestId('job-form');
    await expect(form.getByTestId('job-title')).toHaveValue(draft.title);
    await expect(form.getByTestId('job-company')).toHaveValue('Acme Software');
    await expect(form.getByLabel('Description')).toHaveValue(draft.description);
    await expect(form.getByLabel('Skills (comma separated)')).toHaveValue('Angular, TypeScript, RxJS');

    await chat.getByTestId('job-ai-minimise').click();
    await expect(chat.getByTestId('job-ai-input')).toHaveCount(0);
    await chat.getByTestId('job-ai-restore').click();
    await expect(chat.getByTestId('job-ai-input')).toBeVisible();
    await chat.getByTestId('job-ai-minimise').click();

    await form.getByTestId('job-save').click();
    await expect(form).toContainText(`Posted “${draft.title}”`);
    await form.getByRole('button', { name: 'View my jobs' }).click();
    await expect(page.locator('.aa-topbar__title')).toHaveText('My Jobs');
    await expect(page.locator('.aa-table-wrap tbody tr', { hasText: draft.title })).toBeVisible();
  });
  test('admin menu groups fold away; Write with AI writes a status email into the editor', async ({ page, request }) => {
    const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
    await page.route('**/api/recruiter/job-ai', (route) => route.fulfill({ json: { configured: true } }));
    await page.route('**/api/recruiter/mail-ai', async (route) => {
      const body = route.request().postDataJSON();
      expect(body.status).toBe('Interview');
      await route.fulfill({ json: { reply: 'Here is a detailed interview invite.', suggestions: ['More formal'], missing: [], ready: true,
        draft: { subject: 'Interview for {{job_title}} at {{company}}', body: 'Hi {{first_name}},\n\nThank you for applying for {{job_title}} at {{company}}. We would like to invite you to an interview.\n\n{{note}}\n\nBest wishes,\n{{partner_name}}', button: 'View my application' } } });
    });
    await useSession(page, login);
    await page.goto('/admin');
    const nav = page.locator('.aa-nav');

    // Fold "People & social": its sections hide, the count shows, and it stays folded after a reload.
    const people = nav.getByTestId('nav-group').filter({ hasText: 'People & social' });
    await expect(people).toHaveAttribute('aria-expanded', 'true');
    await people.click();
    await expect(people).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.locator('.aa-nav__item', { hasText: 'Connections' })).toBeHidden();
    await expect(people).toContainText('5');
    await page.reload();
    await expect(nav.getByTestId('nav-group').filter({ hasText: 'People & social' })).toHaveAttribute('aria-expanded', 'false');
    await nav.getByTestId('nav-group').filter({ hasText: 'People & social' }).click();
    await expect(nav.locator('.aa-nav__item', { hasText: 'Connections' })).toBeVisible();

    // Status emails → Interview → Write with AI fills subject, message and button.
    await nav.locator('.aa-nav__item', { hasText: 'Status emails' }).click();
    await page.getByTestId('tpl-interview').click();
    await page.getByTestId('tpl-ai').click();
    const chat = page.getByTestId('mail-ai');
    await expect(chat).toHaveCSS('position', 'fixed');
    await expect(chat.getByTestId('mail-ai-assistant').first()).toContainText('“Interview” email');
    await chat.getByRole('button', { name: 'Write it warm and detailed' }).click();
    await expect(chat.getByTestId('mail-ai-assistant').last()).toContainText('detailed interview invite');
    await expect(page.getByTestId('tpl-subject')).toHaveValue('Interview for {{job_title}} at {{company}}');
    await expect(page.getByTestId('tpl-body')).toHaveValue(/We would like to invite you to an interview/);
    await expect(page.getByTestId('tpl-save')).toBeEnabled();
    await chat.getByTestId('mail-ai-close').click();
    await expect(chat).toHaveCount(0);
    await expect(page.getByTestId('tpl-ai')).toBeVisible();
  });
});
