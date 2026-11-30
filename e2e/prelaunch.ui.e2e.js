// Pre-launch fixes, end to end: sign-up consent, legal pages, honest "coming soon"
// expert help with a waitlist, the Resume menu, empty-CV guidance, clear score names,
// public CV links by handle with hidden contact, New CV saved to the account,
// Account & Privacy (export / delete), recruiter pipeline alerts, Tailor my CV,
// recruiter-only "Post Role", the Home checklist and the Meet page.

const fs = require('node:fs');
const { test, expect } = require('@playwright/test');
const { freshMember, signUpAndSignIn, openStudio, textCv, loadDemo } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 120_000 });

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function admin(request) {
  const r = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  return { Authorization: `Bearer ${r.token}` };
}
const READY_PROFILE = {
  headline: 'Frontend Engineer', bio: 'Builds web apps used by thousands of people every day.', location: 'Bengaluru',
  skills: ['React', 'TypeScript', 'CSS'], experience: [{ title: 'Engineer', company: 'Acme', start: '2020', end: 'Present', description: 'Built things' }],
  education: [{ school: 'IIT Delhi', degree: 'B.Tech', year: '2019' }],
};

test.describe('Sign-up and legal pages', () => {
  test('plain account choice, CV first, consent required; Privacy and Terms are public', async ({ page }) => {
    // legal pages, signed out
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { name: 'Privacy Policy' })).toBeVisible();
    await expect(page.locator('.legal__doc')).toContainText('Sydney, Australia');
    await expect(page.locator('.legal__doc')).toContainText('Download my data');
    await expect(page.locator('.legal__doc')).not.toContainText('Huddlen');
    await page.getByRole('navigation', { name: 'Legal' }).getByRole('link', { name: 'Terms' }).click();
    await expect(page.getByRole('heading', { name: 'Terms of Service' })).toBeVisible();
    await expect(page.locator('.legal__doc')).toContainText('Huddle is free to use today');
    await expect(page.locator('.legal__doc')).not.toContainText('—');

    // sign-up wording
    await page.goto('/register');
    await expect(page.getByText('I’m looking for a job')).toBeVisible();
    await expect(page.getByText('Career Explorer')).toHaveCount(0);
    await page.getByText('I’m hiring').click();
    await expect(page.getByText('Our team reviews recruiter access')).toBeVisible();
    await page.getByText('I’m looking for a job').click();

    const m = freshMember('Consent Person');
    await page.getByLabel('Your name').fill(m.name);
    await page.getByLabel('Email').fill(m.email);
    await page.getByLabel('Password').fill(m.password);
    await page.getByRole('button', { name: 'Continue' }).click();

    // step 2: CV upload first, details folded away
    await expect(page.getByText('Upload your CV and we’ll fill in your profile')).toBeVisible();
    await expect(page.getByLabel('Job title or headline')).toBeHidden();
    // consent is required
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.locator('.auth__consent')).toContainText('18 or older');
    await page.getByTestId('register-consent').check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('Resume studio', () => {
  test('menu, empty-CV guidance, score names, honest expert help with a waitlist', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Studio Fresh');
    await page.route('**/api/career/cv-chat/status', (r) => r.fulfill({ json: { configured: false } }));
    await openStudio(page, '/career');

    // menu: AI builder hidden when AI is off; no My Profile & Sync / Mock / Directory
    const nav = page.locator('.aa-nav');
    for (const label of ['Job match', 'My CVs', 'Templates']) await expect(nav.getByText(label, { exact: true }).first()).toBeAttached();
    await expect(nav.getByRole('button', { name: /Expert help\s*Soon/ })).toBeAttached();
    for (const gone of ['AI CV Builder', 'My Profile & Sync', 'Mock Interview', 'Experts Directory', 'New CV']) await expect(nav.getByText(gone, { exact: true })).toHaveCount(0);

    // a brand-new member: no scores, a guide to add a CV
    await expect(page.getByTestId('cv-empty')).toContainText('Start with your CV');
    await expect(page.getByTestId('ats-analyzer')).toHaveCount(0);
    await expect(page.getByTestId('status-ats')).toContainText('CV strength');
    await expect(page.getByTestId('status-ready')).toContainText('Ready to apply');

    // Expert help: coming soon, no fake people, ratings or prices; join a waitlist
    await page.locator('.aa-nav__item', { hasText: 'Expert help' }).click();
    await page.mouse.move(800, 400);
    const help = page.getByTestId('expert-help');
    await expect(help).toContainText('Coming soon');
    await expect(help).not.toContainText('★');
    await expect(help).not.toContainText('₹');
    await page.getByTestId('join-mock-interview').click();
    await expect(page.getByTestId('soon-mock-interview')).toContainText('You’re on the waitlist');
    await page.reload();
    await expect(page.getByTestId('soon-mock-interview')).toContainText('You’re on the waitlist');

    // old links land on Expert help
    await page.goto('/career/mock');
    await expect(page).toHaveURL(/\/career\/expert$/);
    await expect(page.getByTestId('expert-help')).toBeVisible();

    // admins see the sign-up
    const entries = (await (await request.get('/api/admin/waitlist', { headers: await admin(request) })).json()).entries;
    expect(entries.some((e) => e.feature === 'mock-interview' && e.name.startsWith('Studio Fresh'))).toBe(true);
  });

  test('AI builder appears when AI is on; demo CV shows scores', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Studio AI');
    await page.route('**/api/career/cv-chat/status', (r) => r.fulfill({ json: { configured: true } }));
    await openStudio(page, '/career');
    await expect(page.locator('.aa-nav').getByText('AI CV Builder', { exact: true })).toBeAttached();
    await loadDemo(page, 'tech');
    await expect(page.getByTestId('ats-analyzer')).toBeVisible();
    await expect(page.getByTestId('readiness-card')).toContainText('Ready to apply');
  });
});

test.describe('Public CV link by handle', () => {
  test('publish with a handle; phone and email hidden until shown; page shows the My CVs design', async ({ page, request, browser }) => {
    const { token } = await signUpAndSignIn(page, request, 'Link Owner');
    await openStudio(page, '/career/builder');
    await page.getByTestId('rb-new').click();
    await page.getByTestId('rb-new-blank').click();
    await page.getByRole('button', { name: /Personal details/ }).click();
    await page.getByTestId('rb-name').fill('Asha Rao');
    await page.getByTestId('rb-email').fill('asha.public@example.com');
    await page.getByTestId('rb-phone').fill('+91 90000 55555');
    await page.getByTestId('rb-tab-design').click();
    await page.getByTestId('rb-tpl-banner').click();
    await page.getByTestId('rb-tab-export').click();

    const pub = page.getByTestId('rb-public');
    await pub.getByTestId('cv-public-link').click();
    const handle = `asha-${tag()}`;
    await pub.getByTestId('cv-handle').fill(handle);
    await expect(pub.getByTestId('cv-handle-check')).toHaveText('Available');
    await expect(pub.getByTestId('cv-show-contact')).not.toBeChecked();
    await pub.getByTestId('cv-publish').click();
    await expect(pub.getByTestId('cv-public-url')).toHaveText(new RegExp(`/cv/${handle}$`));

    // a stranger (no sign-in) sees the design, without phone or email
    const ctx = await browser.newContext();
    const stranger = await ctx.newPage();
    await stranger.goto(`/cv/${handle}`);
    await expect(stranger.getByTestId('pcv-paper').locator('.rb-page.rb-t-banner')).toBeVisible();
    await expect(stranger.getByTestId('pcv-paper')).toContainText('Asha Rao');
    await expect(stranger.getByTestId('pcv-paper')).not.toContainText('asha.public@example.com');
    await expect(stranger.getByTestId('pcv-paper')).not.toContainText('90000 55555');
    await expect(stranger.locator('.pcv__foot')).toContainText('Contact details are hidden');

    // show contact → visible
    await pub.getByTestId('cv-show-contact').check();
    await pub.getByTestId('cv-publish').click();
    await expect(page.getByText('Public CV updated.')).toBeVisible();
    await stranger.reload();
    await expect(stranger.getByTestId('pcv-paper')).toContainText('asha.public@example.com');

    // someone else can't take the handle
    const other = await (await request.post('/api/auth/register', { data: { consent: true, ...freshMember('Other') } })).json();
    const check = await (await request.get(`/api/career/public-cv/check?handle=${handle}`, { headers: { Authorization: `Bearer ${other.token}` } })).json();
    expect(check.available).toBe(false);
    await ctx.close();
    expect(token).toBeTruthy();
  });
});

test.describe('My CVs saved to the account', () => {
  test('a CV made in one browser opens in another; a fresh browser cache loses nothing', async ({ page, request, browser }) => {
    const { creds } = await signUpAndSignIn(page, request, 'Two Devices');
    await openStudio(page, '/career/builder');
    await page.getByTestId('rb-new').click();
    await page.getByTestId('rb-new-blank').click();
    await page.locator('.rb-editor__name').fill('Laptop CV');
    await expect(page.getByTestId('rb-saved')).toContainText('Saving…'); // never "saved" while a save is queued
    await expect(page.getByTestId('rb-saved')).toContainText(/Saved to your account \d/, { timeout: 15_000 });

    // "another device": a new browser profile, signed in with the real form
    const ctx = await browser.newContext();
    const phone = await ctx.newPage();
    await phone.goto('/login');
    await phone.getByLabel(/email/i).fill(creds.email);
    await phone.getByLabel(/password/i).fill(creds.password);
    await phone.getByTestId('password-submit').click();
    await expect(phone.getByTestId('rail-feed')).toBeVisible({ timeout: 15_000 });
    await phone.goto('/career/builder');
    await expect(phone.getByTestId('rb-doc').filter({ hasText: 'Laptop CV' })).toBeVisible({ timeout: 15_000 });
    await expect(phone.getByTestId('rb-sync')).toContainText('Saved to your account');
    await ctx.close();
  });
});

test.describe('Account & Privacy', () => {
  test('download my data, then delete the account for good', async ({ page, request }) => {
    const { creds } = await signUpAndSignIn(page, request, 'Leaving Soon');
    await page.goto('/profile/privacy');
    const box = page.getByTestId('account-privacy');
    await expect(box).toBeVisible();
    const [dl] = await Promise.all([page.waitForEvent('download'), box.getByTestId('export-data').click()]);
    expect(dl.suggestedFilename()).toBe('huddle-my-data.json');
    const data = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    expect(data.account.email).toBe(creds.email);

    await expect(box.getByTestId('delete-account')).toBeDisabled();
    await box.getByLabel('Type DELETE to confirm').fill('DELETE');
    await box.getByLabel('Your password').fill(creds.password);
    await box.getByTestId('delete-account').click();
    await expect(page.getByText('Your account and data were deleted.')).toBeVisible({ timeout: 15_000 });
    const login = await request.post('/api/auth/login', { data: { email: creds.email, password: creds.password } });
    expect(login.status()).toBe(401);
  });
});

test.describe('Jobs, recruiters and alerts', () => {
  test('Tailor my CV, no fake scan %, recruiter moves the application, applicant is alerted', async ({ page, request }) => {
    const H = await admin(request);
    const title = `Pipeline Dev ${tag()}`;
    const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: { title, company: 'Globex', description: 'Build the web app.', requirements: ['React, TypeScript'], skills: ['React', 'TypeScript'] } })).json()).job;

    const { token } = await signUpAndSignIn(page, request, 'Applicant');
    const auth = { Authorization: `Bearer ${token}` };
    await request.put('/api/profile', { headers: auth, data: READY_PROFILE });
    await page.goto('/jobs');
    await expect(page.getByTestId('scan-pct')).toHaveCount(0); // no replaying progress number
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await expect(card.getByTestId('job-match')).toBeVisible();

    // Tailor my CV → a copy aimed at this job, opened on Checks with the posting
    await card.getByTestId('tailor-cv').click();
    await expect(page).toHaveURL(/\/career\/builder\/\w+\/?/);
    await expect(page.getByTestId('rb-posting')).toHaveValue(/Build the web app/);
    await expect(page.locator('.rb-editor__name')).toHaveValue(`CV · ${title} at Globex`);

    // apply via API, then the recruiter (admin) moves it to interview
    expect((await request.post(`/api/jobs/${job.id}/apply`, { headers: auth, data: {} })).status()).toBe(201);
    const apps = (await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: H })).json()).applicants;
    expect((await request.patch(`/api/recruiter/applications/${apps[0].id}`, { headers: H, data: { status: 'interview' } })).status()).toBe(200);

    // the applicant sees it in the bell and in My applications
    await page.goto('/');
    await page.getByRole('button', { name: /notifications/i }).first().click();
    await expect(page.getByText(`invited you to an interview for ${title} at Globex`)).toBeVisible({ timeout: 10_000 });
    const mine = (await (await request.get('/api/applications', { headers: auth })).json()).applications;
    expect(mine.find((a) => a.jobId === job.id).status).toBe('interview');
  });
});

test.describe('Home and Meet', () => {
  test('members don’t see Post Role; checklist shows next steps; Meet has one Start button', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Home Member');
    await expect(page.getByTestId('top-post-role')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Post a Role' })).toHaveCount(0);
    const list = page.getByTestId('ready-checklist');
    await expect(list).toContainText('Get ready to apply');
    await expect(list.getByRole('button', { name: /Add your CV/ })).toBeVisible();
    await expect(page.getByText('Expert CV review (30m)')).toHaveCount(0);

    await page.getByTestId('rail-meet').click();
    await expect(page.getByRole('button', { name: 'Start meeting' })).toBeVisible();
    await expect(page.getByRole('button', { name: /New meeting|Start a meeting now/ })).toHaveCount(0);
  });

  test('recruiters do see Post Role', async ({ page, request }) => {
    const H = await admin(request);
    const { user } = await signUpAndSignIn(page, request, 'Hiring Person');
    expect((await request.patch(`/api/admin/users/${user.id}`, { headers: H, data: { role: 'recruiter' } })).status()).toBe(200);
    await page.goto('/');
    await expect(page.getByTestId('top-post-role')).toBeVisible();
  });
});

test.describe('Upload during sign-up still works', () => {
  test('a text CV from step 2 is read after the account is created', async ({ page }, info) => {
    const m = freshMember('Upload At Signup');
    const file = info.outputPath('cv.txt');
    fs.mkdirSync(require('node:path').dirname(file), { recursive: true });
    fs.writeFileSync(file, textCv());
    await page.goto('/register');
    await page.getByLabel('Your name').fill(m.name);
    await page.getByLabel('Email').fill(m.email);
    await page.getByLabel('Password').fill(m.password);
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.locator('#registration-cv').setInputFiles(file);
    await page.getByTestId('register-consent').check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 20_000 });
  });
});
