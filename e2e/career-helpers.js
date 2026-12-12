// Shared helpers for the Resume studio / AI CV / public CV end-to-end tests.

const { expect } = require('@playwright/test');

let counter = 0;

/** A unique member (name, email, password). */
/** 1 → "A", 27 → "AA": sign-up names take letters only. */
function letters(n) {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

function freshMember(name = 'Studio Member') {
  counter++;
  return { name: `${name} ${letters(counter)}`, email: `career-${counter}-${Date.now()}@example.com`, password: 'test-pass-1234' };
}

/** A unique 10-digit mobile number (public CV links are keyed by it). */
function freshPhone() {
  return `9${String(Date.now()).slice(-6)}${String(++counter).padStart(3, '0')}`;
}

/**
 * Sign in the way a person does now: email → 6-digit code. The test server has no
 * mail provider, so the code is shown on screen (dev only) and typed in.
 * Works on `page` or any page-like object with getByTestId/getByLabel/keyboard.
 */
async function signInWithCode(page, email, { goto = true } = {}) {
  if (goto) await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  // Wait for the server's answers instead of racing the screen: on a slow CI runner the
  // code step can still be settling when the digits arrive.
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/auth/email-code') && r.request().method() === 'POST');
  await page.getByTestId('code-send').click();
  const sendRes = await sent;
  if (!sendRes.ok()) throw new Error(`Sending the sign-in code failed (${sendRes.status()}): ${await sendRes.text()}`);
  const { devCode } = await sendRes.json();
  const code = devCode ?? (await page.getByTestId('code-dev').locator('strong').textContent()).trim();
  const verified = page.waitForResponse((r) => r.url().endsWith('/api/auth/email-code/verify') && r.request().method() === 'POST');
  await expect(page.getByTestId('code-digit-0')).toBeEnabled();
  await page.getByTestId('code-digit-0').fill(code); // all 6 digits at once → verifies automatically
  const v = await verified;
  if (!v.ok()) throw new Error(`Code sign-in failed (${v.status()}): ${await v.text()}`);
}

/**
 * Register via the API, then sign in. Returns { token, user, creds }.
 * By default the session is stored the way the app stores it after a login (the
 * "huddle:session" key) — this keeps long runs under the server's login rate limit
 * (50 sign-ins per IP per 15 min). Pass { viaForm: true } to use the real login form.
 */
async function signUpAndSignIn(page, request, name, { viaForm = false } = {}) {
  const creds = freshMember(name);
  const res = await request.post('/api/auth/register', { data: { consent: true, ...creds } });
  expect(res.status()).toBe(201);
  const body = await res.json();
  if (viaForm) {
    await signInWithCode(page, creds.email);
  } else {
    await page.goto('/login');
    await page.evaluate((session) => localStorage.setItem('huddle:session', JSON.stringify(session)), { token: body.token, user: body.user, expiresAt: body.expiresAt });
    await page.reload();
  }
  await expect(page.getByTestId('rail-feed')).toBeVisible({ timeout: 10_000 });
  return { ...body, creds };
}

async function signInAsAdmin(page) {
  await signInWithCode(page, 'admin@example.test');
  await expect(page.getByTestId('rail-admin')).toBeVisible({ timeout: 10_000 });
}

/** Open the Resume studio and wait for the dashboard. */
async function openStudio(page, path = '/career') {
  await page.goto(path);
  await expect(page.getByTestId('studio-status')).toBeVisible({ timeout: 10_000 });
}

/** Click a Resume studio sidebar item by its label. */
async function studioNav(page, label) {
  await page.locator('.aa-nav__item', { hasText: label }).click();
  // The menu auto-hides on desktop and expands under the mouse; move away so it collapses.
  const vp = page.viewportSize();
  if (vp) await page.mouse.move(Math.round(vp.width * 0.6), Math.round(vp.height * 0.6));
}

/** Plain-text example CVs by industry (uploaded through the file picker like a member would). */
const EXAMPLE_CVS = {
  tech: [
    'Harish Kumar Verma', 'Senior UI / Front-End Developer, Angular & AI Technical Lead',
    'harish.verma@example.com | +91 90000 00001 | Bengaluru, Karnataka, India', '',
    'SUMMARY', 'Results-driven UI / Front-End Architect with 10+ years designing scalable web applications, Micro Frontend architectures (Module Federation, Nx Monorepo), and LLM / Agentic AI workflows.', '',
    'SKILLS', 'Angular, TypeScript, JavaScript, RxJS, NgRx, Node.js, Module Federation, Micro Frontends, Nx Monorepo, AWS, Docker, Tailwind CSS', '',
    'EXPERIENCE',
    'Senior UI / Front-End Lead - Eurofins (2025 - Present)', '- Architected enterprise web apps with Micro Frontends and Module Federation across 4 product squads.', '- Mentored 8+ front-end engineers.',
    'UI Developer & Component Lead - DevOn Software (2021 - 2025)', '- Built shared Angular Material component libraries across 5 products, boosting feature velocity by 28%.',
    'Full Stack / Front-End Developer - Snapcheck.com (2019 - 2021)', '- Built secure B2B payment portals with Angular, Node.js and MongoDB.', '',
    'EDUCATION', 'Master of Computer Applications (MCA) - Swami Vivekanand Subharti University - 2021', '',
  ],
  healthcare: [
    'Priya Nair', 'Clinical Operations & Hospital Quality Lead',
    'priya.nair@example.com | +91 90000 00002 | Mumbai, Maharashtra, India', '',
    'SUMMARY', 'Patient-first Clinical Operations & NABH Quality Specialist with 6+ years streamlining OPD/IPD workflows and EHR compliance.', '',
    'SKILLS', 'Clinical Operations, NABH Accreditation, EHR, Patient Safety, ICU Triage, HIPAA Audits', '',
    'EXPERIENCE',
    'Senior Clinical Operations Manager - Apollo Multispecialty Care (2022 - Present)', '- Reduced emergency triage and OPD wait times by 34% across 450+ daily patient visits.',
    'Resident Medical Officer - Fortis Healthcare (2020 - 2022)', '- Coordinated care plans for 40+ inpatient beds.', '',
    'EDUCATION', 'MBBS + Master in Hospital Administration - TISS Mumbai - 2020', '',
  ],
  finance: [
    'Rohan Malhotra', 'Finance Controller & FP&A Manager',
    'rohan.ca@example.com | +91 90000 00006 | Mumbai, India', '',
    'SUMMARY', 'Chartered Accountant and FP&A Manager with 6+ years owning P&L budgets, IFRS reporting and statutory audits.', '',
    'SKILLS', 'Financial Modeling, FP&A, Budgeting, IFRS, Ind-AS, SAP, NetSuite, Excel, Audit', '',
    'EXPERIENCE',
    'Finance Controller - PayBridge FinTech (2022 - Present)', '- Owned a 140 Cr annual P&L forecast, expanding gross margins by 640 bps.',
    'Senior Audit Associate - Deloitte (2019 - 2022)', '- Executed statutory audits for 15+ enterprise clients.', '',
    'EDUCATION', 'Chartered Accountant (CA) - ICAI - 2019', '',
  ],
  callcenter: [
    'Sneha Kulkarni', 'Customer Experience & BPO Team Leader',
    'sneha.kulkarni@example.com | +91 90000 00004 | Hyderabad, Telangana, India', '',
    'SUMMARY', 'Customer Support and BPO Operations Lead with 5+ years managing 35+ voice, chat and email specialists, lifting CSAT to 96%.', '',
    'SKILLS', 'Zendesk, Salesforce Service Cloud, CSAT, NPS, Escalation Handling, Quality Calibration, Team Leadership', '',
    'EXPERIENCE',
    'Customer Support Team Lead - GlobalServe CX Solutions (2022 - Present)', '- Led a 32-agent support pod, lifting CSAT from 84% to 96% in 2 quarters.',
    'Senior Customer Experience Associate - Concentrix (2020 - 2022)', '- Resolved 65+ daily Tier-2 billing escalations with 98% QA accuracy.', '',
    'EDUCATION', 'B.Com - Osmania University - 2020', '',
  ],
};
const exampleCv = (id) => Buffer.from(EXAMPLE_CVS[id].join('\n'), 'utf8');

/** Upload an example CV on Job match (saved to the profile and the main CV, like any upload), then open `then`. */
async function uploadExampleCv(page, id, then = '/career') {
  await openStudio(page, '/career');
  await page.getByTestId('cv-file-input').setInputFiles({ name: `${id}-cv.txt`, mimeType: 'text/plain', buffer: exampleCv(id) });
  await expect(page.getByTestId('cv-scan')).toHaveClass(/is-done/, { timeout: 20_000 });
  if (then && then !== '/career') await openStudio(page, then);
}

/** Open the master CV in New CV (the same masterCV every studio page uses). */
async function openMasterCv(page) {
  await openStudio(page, '/career/builder?from=master');
  await expect(page).toHaveURL(/\/career\/builder\/\w+$/);
  await expect(page.getByTestId('rb-preview')).toBeVisible({ timeout: 15_000 });
}

/** The CV as New CV renders it, then back to `back`. */
async function cvPreviewText(page, back = 'Job match') {
  await openMasterCv(page);
  const text = await page.getByTestId('rb-preview').innerText();
  if (back) await studioNav(page, back);
  return text;
}

/** Live ATS score from the status bar. */
async function statusAts(page) {
  return Number(await page.getByTestId('status-ats').locator('b').textContent());
}

/** The signed-in member's saved profile, straight from the API. */
async function savedProfile(request, token) {
  const res = await request.get('/api/profile/me', { headers: { Authorization: `Bearer ${token}` } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).profile;
}

/** A small plain-text CV the server can parse. */
function textCv({ name = 'Rahul Verma', phone = '+91 98111 22334' } = {}) {
  return Buffer.from([
    name, 'Customer Support Executive', `rahul.v@example.com | ${phone} | Jaipur`, '',
    'SUMMARY', 'Customer support executive with 2 years handling inbound voice and chat for an e-commerce brand.', '',
    'SKILLS', 'Customer Service, Zendesk, Active Listening, Hindi, English', '',
    'EXPERIENCE', 'Customer Support Executive - Concentrix (2023 - Present)', 'Handled 70 calls per day with 92% CSAT', '',
    'EDUCATION', 'B.A. - University of Rajasthan - 2022', '',
  ].join('\n'), 'utf8');
}

/** A small, valid one-page PDF with these lines of text (the server reads it like a real CV). */
function makePdf(lines) {
  const esc = (t) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = `BT /F1 11 Tf 50 780 Td 14 TL ${lines.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

module.exports = { makePdf, openMasterCv, freshMember, freshPhone, signInWithCode, signUpAndSignIn, signInAsAdmin, openStudio, studioNav, statusAts, savedProfile, textCv, uploadExampleCv, exampleCv, cvPreviewText };
