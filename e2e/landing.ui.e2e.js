// Public website (/, /for-job-seekers, /for-recruiters, /public-cv-link):
// what search engines receive, page-to-page navigation, and the hand-off into
// sign-in and registration. Needs the web app built (npm run build).

const { test, expect } = require('@playwright/test');
const { signInWithCode } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });

const PAGES = [
  { path: '/', title: /The Professional Growth (&|&amp;) Hiring Ecosystem/, h1: 'Three people. One connected ecosystem. Better hiring.' },
  { path: '/for-job-seekers', title: /ATS CV Checker for Job Seekers/, h1: /Upload once\. Build a stronger CV/ },
  { path: '/for-recruiters', title: /Post Jobs Free/, h1: /Complete, ATS-scored candidates/ },
  { path: '/public-cv-link', title: /Online CV Link/, h1: 'One link for your CV. Share it anywhere.' },
  { path: '/cv-builder', title: /Free AI Resume (&|&amp;) CV Builder/, h1: 'Free AI resume & CV builder with ATS-ready templates' },
  { path: '/ats-checker', title: /Free ATS Resume Checker/, h1: 'Free ATS resume checker: score your CV against any job' },
  { path: '/experts', title: /1:1 CV Review (&|&amp;) Career Mentors \| huddlex/, h1: 'Expert CV reviews and 1:1 career mentors' },
  { path: '/mock-interviews', title: /Live Mock Interviews in Your Browser \| huddlex/, h1: 'Live mock interviews in your browser' },
  { path: '/jobs', title: /Tech Jobs (&|&amp;) Direct Recruiter Video Connect/, h1: 'Jobs where you can talk to the hiring team' },
  { path: '/community', title: /Career Community, CV Tips/, h1: 'A career community where people actually talk' },
];

test.describe('Public website: SEO (no JavaScript)', () => {
  for (const p of PAGES) {
    test(`${p.path} is served as complete static HTML with its own SEO tags`, async ({ request, baseURL }) => {
      const res = await request.get(p.path);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('text/html');
      const html = await res.text();
      // Step 1: own title + description, one each
      expect(html.match(/<title>/g)).toHaveLength(1);
      expect(html).toMatch(new RegExp(`<title>[^<]*${p.title.source}`));
      expect(html.match(/<meta name="description"/g)).toHaveLength(1);
      // Step 2: canonical, robots, Open Graph, Twitter, structured data
      expect(html).toMatch(new RegExp(`<link rel="canonical" href="https?://[^"]+${p.path === '/' ? '/' : p.path}"`));
      expect(html).toContain('<meta name="robots" content="index, follow');
      expect(html).toContain('<meta property="og:title"');
      expect(html).toContain('<meta name="twitter:card"');
      expect(html).toContain('application/ld+json');
      // Step 3: the real content is in the HTML (exactly one h1)
      const h1s = html.match(/<h1[\s>]/g) ?? [];
      expect(h1s).toHaveLength(1);
      // Step 4: crawlable links to the other pages and to sign-in
      for (const other of PAGES) expect(html).toContain(`href="${other.path}"`);
      expect(html).toContain('href="/login"');
      void baseURL;
    });
  }

  test('home page carries FAQ structured data', async ({ request }) => {
    const html = await (await request.get('/')).text();
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));
    const types = blocks.flat().map((b) => b['@type']);
    expect(types).toEqual(expect.arrayContaining(['Organization', 'WebSite', 'WebPage', 'FAQPage']));
    const faq = blocks.flat().find((b) => b['@type'] === 'FAQPage');
    expect(faq.mainEntity.length).toBeGreaterThan(3);
    expect(faq.mainEntity[0]).toHaveProperty('acceptedAnswer.text');
  });

  test('robots.txt and sitemap.xml list the public pages and keep private areas out', async ({ request }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Disallow: /admin');
    expect(robots).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.headers()['content-type']).toContain('xml');
    const xml = await sitemap.text();
    for (const p of PAGES) expect(xml).toContain(`${p.path === '/' ? '/</loc>' : `${p.path}</loc>`}`);
  });

  test('share previews and keywords: large image card, keywords, app + breadcrumb data', async ({ request }) => {
    const html = await (await request.get('/for-job-seekers')).text();
    expect(html).toMatch(/<meta name="keywords" content="[^"]*ATS CV checker/);
    expect(html).toMatch(/<meta property="og:image" content="https?:\/\/[^"]+\/og-image\.png"/);
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].flatMap((m) => JSON.parse(m[1]));
    expect(blocks.map((b) => b['@type'])).toEqual(expect.arrayContaining(['WebApplication', 'BreadcrumbList']));
    expect(blocks.find((b) => b['@type'] === 'WebApplication').offers.price).toBe('0');
    const img = await request.get('/og-image.png');
    expect(img.headers()['content-type']).toContain('image/png');
  });

  test('public job postings are crawlable: allowed in robots.txt, in the sitemap, with JobPosting data', async ({ request, page }) => {
    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).not.toMatch(/^Disallow: \/jobs/m); // /jobs and /jobs/<id> are public
    const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
    const created = await request.post('/api/recruiter/jobs', {
      headers: { Authorization: `Bearer ${login.token}` },
      data: { title: `SEO Data Analyst ${Date.now().toString(36)}`, company: 'Acme Analytics', country: 'India', type: 'full-time', experience: 'mid', description: 'Analyse product data.', requirements: ['SQL'], skills: ['SQL', 'Excel'] },
    });
    expect(created.status()).toBe(201);
    const { job } = await created.json();
    expect(await (await request.get('/sitemap.xml')).text()).toContain(`/jobs/${job.id}</loc>`);
    await page.goto(`/jobs/${job.id}`);
    await expect(page).toHaveTitle(new RegExp(`${job.title} at Acme Analytics`));
    const ld = JSON.parse(await page.locator('script[data-testid="job-ld"]').textContent());
    expect(ld['@type']).toBe('JobPosting');
    expect(ld.hiringOrganization.name).toBe('Acme Analytics');
    expect(ld.employmentType).toBe('FULL_TIME');
    expect(ld.jobLocation.address.addressCountry).toBe('India');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/jobs/${job.id}$`));
  });

  test('shared job page: facts grid, structured description, apply card (desktop + phone)', async ({ request, page }, info) => {
    const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
    const description = [
      'Eurofins is hiring a Senior Data Engineer to build our lab data platform.',
      '',
      'Key responsibilities:',
      '- Design and run batch and streaming pipelines',
      '- Own data quality checks',
      '',
      'What we offer: hybrid work and a learning budget.',
    ].join('\n');
    const made = await request.post('/api/recruiter/jobs', {
      headers: { Authorization: `Bearer ${login.token}` },
      data: { title: 'Senior Data Engineer', company: 'Eurofins', country: 'India', type: 'full-time', experience: 'mid', category: 'tech',
        salaryMin: 1800000, salaryMax: 2600000, salaryCurrency: 'INR', description, requirements: ['5+ years with Python'], skills: ['Python', 'Spark', 'SQL'] },
    });
    expect(made.status()).toBe(201);
    const { job } = await made.json();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/jobs/${job.id}`);
    await expect(page.locator('.pubjob__title')).toHaveText('Senior Data Engineer');
    const facts = page.locator('.pubjob__fact');
    await expect(facts.filter({ hasText: 'Job type' })).toContainText('Full-time');
    await expect(facts.filter({ hasText: 'Experience' })).toContainText('Mid level');
    await expect(facts.filter({ hasText: 'Salary' })).toContainText('₹18 LPA – ₹26 LPA');
    await expect(page.locator('.pubjob__desc h3')).toHaveText(['Key responsibilities', 'What we offer']);
    await expect(page.locator('.pubjob__desc li')).toHaveCount(2);
    await expect(page.getByTestId('pubjob-apply')).toHaveAttribute('href', new RegExp(`/register\\?next=.*${job.id}`));
    await expect(page.locator('.pubjob__brand .wordmark__x')).toHaveText('x');
    await page.screenshot({ path: info.outputPath('pubjob-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('pubjob-phone.png'), fullPage: true });
  });

  test('every page title names huddlex; mentor pages are live and link to booking', async ({ request }) => {
    for (const p of PAGES) {
      const html = await (await request.get(p.path)).text();
      expect(html).toMatch(/<title>[^<]*huddlex[^<]*<\/title>/);
      expect(html).toContain('<meta property="og:site_name" content="huddlex"');
    }
    for (const path of ['/experts', '/mock-interviews']) {
      const html = await (await request.get(path)).text();
      expect(html.toLowerCase()).not.toContain('coming soon');
      expect(html).toContain('href="/mentors"'); // book a mentor
    }
  });

  test('app pages are not the landing page (the app shell is served)', async ({ request }) => {
    const html = await (await request.get('/career')).text();
    // The app shell: #root holds only the loading spinner, no pre-rendered landing page.
    expect(html).toMatch(/<div id="root"><!--boot-->[\s\S]*?<!--\/boot--><\/div>/);
  });
});

test.describe('Public website: in the browser', () => {
  test('/jobs: visitors see open jobs (searchable, linked); signed-in members get the app Jobs page', async ({ page, request }) => {
    const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
    const title = `Public List Role ${Date.now().toString(36)}`;
    const made = await request.post('/api/recruiter/jobs', { headers: { Authorization: `Bearer ${login.token}` }, data: { title, company: 'ListCo', country: 'India', skills: ['Go'] } });
    expect(made.status()).toBe(201);
    const { job } = await made.json();
    // the public API hides who posted it
    const pub = await (await request.get('/api/public/jobs')).json();
    const row = pub.jobs.find((j) => j.id === job.id);
    expect(row.title).toBe(title);
    expect(row).not.toHaveProperty('postedBy');
    // visitor
    await page.goto('/jobs');
    await expect(page.locator('.hl h1')).toHaveText('Jobs where you can talk to the hiring team');
    const list = page.getByTestId('live-jobs');
    await list.getByTestId('jobs-search').fill(title);
    await list.getByRole('button', { name: title }).click();
    await expect(page.getByTestId('job-drawer').getByRole('link', { name: 'Open full job page' })).toHaveAttribute('href', `/jobs/${job.id}`);
    await page.getByTestId('drawer-close').click();
    // signed-in member at /jobs → the app's Jobs page, not the public page
    const { signUpAndSignIn } = require('./career-helpers');
    await signUpAndSignIn(page, request, 'Jobs Member');
    await page.goto('/jobs');
    await expect(page.getByTestId('rail-jobs')).toBeVisible();
    await expect(page.locator('.hl')).toHaveCount(0);
  });

  test('navigation between pages updates the URL, title and canonical; Back works', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Step 1: home
    await page.goto('/');
    await expect(page.locator('.hl h1')).toHaveText(PAGES[0].h1);
    await expect(page).toHaveTitle(PAGES[0].title);
    // Step 2: page links (footer)
    const nav = page.getByRole('navigation', { name: 'Primary navigation' });
    const footer = page.locator('footer');
    await footer.getByRole('link', { name: 'Talent Partner Console' }).click();
    await expect(page).toHaveURL(/\/for-recruiters$/);
    await expect(page).toHaveTitle(PAGES[2].title);
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', /\/for-recruiters$/);
    await expect(page.locator('.hl h1')).toHaveText(PAGES[2].h1);
    await footer.getByRole('link', { name: 'Public CV link' }).click();
    await expect(page).toHaveURL(/\/public-cv-link$/);
    // Step 3: browser Back / Forward
    await page.goBack();
    await expect(page).toHaveURL(/\/for-recruiters$/);
    await expect(page.locator('.hl h1')).toHaveText(PAGES[2].h1);
    await page.goForward();
    await expect(page.locator('.hl h1')).toHaveText(PAGES[3].h1);
    // Step 4: anchor links land on the home section
    await nav.getByRole('link', { name: 'FAQ' }).click();
    await expect(page).toHaveURL(/\/#faq$/);
    await expect(page.locator('#faq')).toBeInViewport();
    // Step 5: a deep link opens that page directly
    await page.goto('/for-job-seekers');
    await expect(page.locator('.hl h1')).toHaveText(PAGES[1].h1);
    expect(errors).toEqual([]);
  });

  test('Sign in goes to /login, the logo and "Back to home" return to the website', async ({ page }) => {
    await page.goto('/');
    await page.locator('header').getByRole('link', { name: 'Sign In' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByTestId('tab-login')).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveTitle('Sign in | huddlex');
    // switching tabs updates the URL and title
    await page.getByTestId('tab-register').click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page).toHaveTitle(/Create your free account/);
    await page.getByTestId('back-home').click();
    await expect(page.locator('.hl h1')).toBeVisible();
    await page.goto('/login');
    await page.getByRole('link', { name: 'huddlex home page' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('Get started and Start hiring buttons open registration (recruiter preselected for hiring)', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Build my CV free' }).first().click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByTestId('email-code')).toBeVisible(); // email code first
    await expect(page.getByRole('list', { name: '4-step onboarding' })).toBeVisible();
    await page.goto('/for-recruiters');
    await page.getByRole('link', { name: 'Start hiring' }).first().click();
    await expect(page).toHaveURL(/\/register\?role=recruiter$/);
    // after the email check, the Recruiter card is already chosen
    await signInWithCode(page, `hire-${Date.now().toString(36)}@example.com`, { goto: false });
    await expect(page.getByTestId('role-recruiter')).toHaveAttribute('aria-checked', 'true');
  });

  test('no "beta" wording or long dashes anywhere on the website, and the old /beta link redirects to registration', async ({ page, request }) => {
    for (const path of ['/', '/for-job-seekers', '/for-recruiters', '/public-cv-link']) {
      await page.goto(path);
      expect(await page.locator('.hl').innerText()).not.toMatch(/beta/i);
      const html = await (await request.get(path)).text();
      expect(html).not.toMatch(/beta/i);
      // house style: no long dash (U+2014) in anything visitors read
      expect(await page.locator('.hl').innerText()).not.toContain('\u2014');
      expect(html).not.toContain('\u2014');
    }
    const old = await request.get('/beta', { maxRedirects: 0 });
    expect(old.status()).toBe(301);
    expect(old.headers().location).toBe('/register');
    await page.goto('/beta');
    await expect(page).toHaveURL(/\/register$/);
  });

  test('recruiter console link opens sign-in in recruiter mode', async ({ page }) => {
    await page.goto('/for-recruiters');
    await page.getByRole('link', { name: /Open Talent Partner Console/ }).click();
    await expect(page).toHaveURL(/\/login\?as=recruiter$/);
  });

  test('signed-in members get the app at "/", still see marketing pages, and sign out to /login', async ({ page, request }) => {
    const creds = { name: 'Landing Member', email: `landing-${Date.now()}@example.com`, password: 'test-pass-1234' };
    const body = await (await request.post('/api/auth/register', { data: { consent: true, ...creds } })).json();
    await page.goto('/login');
    await page.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: body.token, user: body.user, expiresAt: body.expiresAt });
    // Step 1: "/" is the member feed, not the website
    await page.goto('/');
    await expect(page.getByTestId('rail-feed')).toBeVisible();
    await expect(page.locator('.hl')).toHaveCount(0);
    // Step 2: marketing pages still open for members
    await page.goto('/for-job-seekers');
    await expect(page.locator('.hl h1')).toHaveText(PAGES[1].h1);
    // Step 3: signing out shows the sign-in form, not the website
    await page.goto('/');
    await page.getByTestId('rail-profile').click();
    await page.getByTestId('sign-out').click();
    await expect(page.getByTestId('tab-login')).toBeVisible();
  });

  test('phone: no sideways scroll; the menu opens and links work', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'FAQ' }).click();
    await expect(page).toHaveURL(/\/#faq$/);
    await expect(page.locator('#faq')).toBeInViewport();
    await page.locator('footer').getByRole('link', { name: 'AI CV Builder & ATS' }).click();
    await expect(page).toHaveURL(/\/for-job-seekers$/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
