// Shared helpers for the Resume studio / AI CV / public CV end-to-end tests.

const { expect } = require('@playwright/test');

let counter = 0;

/** A unique member (name, email, password). */
function freshMember(name = 'Studio Member') {
  counter++;
  return { name: `${name} ${counter}`, email: `career-${counter}-${Date.now()}@example.com`, password: 'test-pass-1234' };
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

/** Load an example CV into masterCV (from the Templates page's "Examples by industry" menu), then open `then`. */
const DEMO_LABEL = { tech: /Tech/, healthcare: /Healthcare/, civil: /Civil/, callcenter: /Call Center/, hr: /^HR/, finance: /Finance/ };
async function loadDemo(page, id, then = '/career') {
  await openStudio(page, '/career/cv');
  await page.getByTestId('demo-menu').click();
  await page.getByRole('menuitem', { name: DEMO_LABEL[id] }).click();
  await expect(page.locator('.aa-msg--ok')).toContainText('Example loaded');
  if (then) await openStudio(page, then);
}

/** The CV as the Templates page shows it (the same masterCV every studio page uses), then back to `back`. */
async function cvPreviewText(page, back = 'Job match') {
  await studioNav(page, 'Templates');
  const text = await page.locator('.tg__card.is-center').innerText();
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

module.exports = { freshMember, freshPhone, signInWithCode, signUpAndSignIn, signInAsAdmin, openStudio, studioNav, statusAts, savedProfile, textCv, loadDemo, cvPreviewText };
