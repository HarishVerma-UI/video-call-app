// Admin → Site settings: hiding the Resume section removes Resume and Tailor my CV for
// members, and nothing else: applying to jobs keeps working (with the CV you have, or one
// made from your profile). The switch is always turned back on at the end.
const { test, expect } = require('@playwright/test');
const { exampleCv, savedProfile, signUpAndSignIn, uploadExampleCv } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });
test.describe.configure({ timeout: 150_000 });

const tag = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
async function adminLogin(request) {
  return (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
}

test('admin hides the Resume section; members lose Resume and Tailor, but still apply to jobs', async ({ page, request, browser }) => {
  const login = await adminLogin(request);
  const H = { Authorization: `Bearer ${login.token}` };
  const title = `Support Lead ${tag()}`;
  const job = (await (await request.post('/api/recruiter/jobs', { headers: H, data: { title, company: 'Initech', skills: ['Angular', 'TypeScript'] } })).json()).job;

  // A member with a main CV (uploaded while Resume is still on).
  const withCv = await signUpAndSignIn(page, request, 'Hidden Resume Member');
  await uploadExampleCv(page, 'tech');
  await request.put('/api/profile', { headers: { Authorization: `Bearer ${withCv.token}` }, data: { bio: 'Front-end lead who ships design systems and fast web apps.' } });

  const actx = await browser.newContext();
  try {
    // Admin: Site settings → hide Resume (asks first).
    const ap = await actx.newPage();
    await ap.goto('/login');
    await ap.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: login.token, user: login.user, expiresAt: login.expiresAt });
    await ap.goto('/admin');
    await ap.locator('.aa-nav__item', { hasText: 'Site settings' }).click();
    await expect(ap.locator('.aa-topbar__title')).toHaveText('Site settings');
    await expect(ap.getByTestId('site-resume')).toHaveAttribute('aria-checked', 'true');
    await ap.getByTestId('site-resume').click();
    await expect(ap.getByTestId('confirm-dialog')).toContainText('Hide the Resume section for everyone?');
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.getByTestId('site-settings-msg')).toContainText('hidden');
    await expect(ap.getByTestId('site-resume-state')).toHaveText('Hidden');

    // Member: no Resume in the menu; /career lands on Jobs; no Tailor my CV.
    await page.goto('/feed');
    await expect(page.getByTestId('rail-jobs')).toBeVisible();
    await expect(page.getByTestId('rail-career')).toHaveCount(0);
    await page.goto('/career/builder');
    await expect(page).toHaveURL(/\/jobs$/);
    const card = page.getByTestId('job-card').filter({ hasText: title });
    await expect(card).toBeVisible();
    await expect(card.getByTestId('tailor-cv')).toHaveCount(0);

    // Apply still works with the profile CV: one CV, no editing or tailoring in the popup.
    await card.getByTestId('apply-job').click();
    const modal = page.getByTestId('apply-modal');
    await expect(modal.getByTestId('apply-active-cv')).toContainText('Default profile CV');
    await expect(modal.getByTestId('apply-edit')).toHaveCount(0);
    await modal.getByTestId('submit-application').click();
    await expect(page.getByTestId('apply-toast')).toBeVisible({ timeout: 30_000 });
    await expect(card.getByTestId('apply-job')).toBeDisabled();
    const apps = (await (await request.get(`/api/recruiter/jobs/${job.id}/applicants`, { headers: H })).json()).applicants;
    expect(apps.length).toBe(1);
    expect(apps[0].cvUrl).toBeTruthy();

    // A member who has no CV yet uploads one right on Jobs (no Resume section needed) and applies.
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    const fresh = await signUpAndSignIn(p2, request, 'No CV Member');
    await request.put('/api/profile', { headers: { Authorization: `Bearer ${fresh.token}` }, data: {
      headline: 'Frontend Developer', bio: 'I build accessible web apps with Angular.', location: 'Pune', skills: ['Angular', 'TypeScript', 'RxJS'],
      experience: [{ title: 'Developer', company: 'Acme', start: '2021' }], education: [{ school: 'Pune University', degree: 'B.E.' }],
    } });
    await p2.goto('/jobs');
    await expect(p2.getByTestId('rail-career')).toHaveCount(0);
    await p2.getByTestId('cv-file').first().setInputFiles({ name: 'tech-cv.txt', mimeType: 'text/plain', buffer: exampleCv('tech') });
    await expect.poll(async () => (await savedProfile(request, fresh.token))?.hasCv, { timeout: 20_000 }).toBe(true);
    const card2 = p2.getByTestId('job-card').filter({ hasText: title });
    await card2.getByTestId('apply-job').click();
    const m2 = p2.getByTestId('apply-modal');
    await expect(m2).toBeVisible();
    // The CV they just uploaded is the one CV the popup applies with.
    await expect(m2.getByTestId('apply-cv-name')).toHaveText('tech-cv.txt', { timeout: 15_000 });
    await m2.getByTestId('submit-application').click();
    await expect(p2.getByTestId('apply-toast')).toBeVisible({ timeout: 30_000 });
    await ctx2.close();

    // Admin turns it back on: Resume returns.
    await ap.getByTestId('site-resume').click();
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.getByTestId('site-resume-state')).toHaveText('Shown to members');
    await page.goto('/feed');
    await expect(page.getByTestId('rail-career')).toBeVisible();
  } finally {
    await request.put('/api/admin/site-settings', { headers: H, data: { resume: true } });
    await actx.close();
  }
});

test('admin turns on direct apply for a category: those jobs apply in one click with the profile CV, no popup', async ({ page, request, browser }) => {
  const login = await adminLogin(request);
  const H = { Authorization: `Bearer ${login.token}` };
  const t = tag();
  const call = (await (await request.post('/api/recruiter/jobs', { headers: H, data: { title: `Telecaller ${t}`, company: 'CallCo', category: 'telecalling', skills: ['Hindi', 'CRM'] } })).json()).job;
  const tech = (await (await request.post('/api/recruiter/jobs', { headers: H, data: { title: `Angular Dev ${t}`, company: 'Initech', category: 'tech', skills: ['Angular'] } })).json()).job;

  const me = await signUpAndSignIn(page, request, 'Direct Member');
  await uploadExampleCv(page, 'tech');
  await request.put('/api/profile', { headers: { Authorization: `Bearer ${me.token}` }, data: { bio: 'Friendly communicator who ships fast web apps.' } });

  const actx = await browser.newContext();
  try {
    const ap = await actx.newPage();
    await ap.goto('/login');
    await ap.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: login.token, user: login.user, expiresAt: login.expiresAt });
    await ap.goto('/admin');
    await ap.locator('.aa-nav__item', { hasText: 'Site settings' }).click();
    await expect(ap.getByTestId('site-direct-state')).toContainText('Off');
    await expect(ap.getByTestId('site-direct-save')).toBeDisabled();
    await ap.getByTestId('site-direct-telecalling').check();
    await ap.getByTestId('site-direct-save').click();
    await expect(ap.getByTestId('confirm-dialog')).toContainText('Telecalling & BPO');
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.getByTestId('site-direct-state')).toContainText('On for 1 category');

    // Member: the telecalling job applies straight away, with no popup and no Tailor.
    await page.goto('/jobs');
    const card = page.getByTestId('job-card').filter({ hasText: call.title });
    await expect(card.getByTestId('tailor-cv')).toHaveCount(0);
    await expect(card.getByTestId('easy-apply')).toHaveCount(0);
    await expect(card.getByTestId('apply-job')).toHaveText('⚡ Apply');
    // no popup, so no ATS score either: not on the card, the drawer or the job page
    await expect(card.getByTestId('job-match')).toHaveCount(0);
    await card.locator('.jcard__title').click();
    await expect(page.getByTestId('job-drawer')).toBeVisible();
    await expect(page.getByTestId('job-drawer').locator('.rdrawer__score')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await card.getByTestId('view-job').click();
    await expect(page.locator('.jobd__match')).toHaveCount(0);
    await expect(page.locator('.jobd__fit')).toHaveCount(0);
    await page.goBack();
    await expect(card.getByTestId('job-match')).toHaveCount(0);
    await card.getByTestId('apply-job').click();
    await expect(page.getByTestId('apply-toast')).toContainText(`Applied to ${call.title} at CallCo with “tech-cv.txt”`, { timeout: 30_000 });
    await expect(page.getByTestId('apply-modal')).toHaveCount(0);
    await expect(card.getByTestId('apply-job')).toBeDisabled();
    const apps = (await (await request.get(`/api/recruiter/jobs/${call.id}/applicants`, { headers: H })).json()).applicants;
    expect(apps[0].cvName).toBe('tech-cv.txt');

    // Other categories keep the popup.
    const card2 = page.getByTestId('job-card').filter({ hasText: tech.title });
    await expect(card2.getByTestId('job-match')).toBeVisible();
    await card2.getByTestId('apply-job').click();
    await expect(page.getByTestId('apply-modal')).toBeVisible();
  } finally {
    await request.put('/api/admin/site-settings', { headers: H, data: { directApply: [] } });
    await actx.close();
  }
});
