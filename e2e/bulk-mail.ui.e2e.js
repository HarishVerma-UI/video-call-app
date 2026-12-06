// Admin → Bulk Email: segments of platform users, CSV upload / paste with names
// filled from the email, templates and {{tags}}, live "preview as", and the guard
// when the server has no mail set up (the e2e server doesn't; sending itself is
// covered by server/test/bulkMail.test.js). Needs the web app built.
const { test, expect } = require('@playwright/test');

test.use({ launchOptions: { slowMo: 0 } });

async function openBulkMail(page, request) {
  const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  await page.goto('/login');
  await page.evaluate((s) => localStorage.setItem('huddle:session', JSON.stringify(s)), { token: login.token, user: login.user, expiresAt: login.expiresAt });
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Bulk Email' }).click();
  await expect(page).toHaveURL(/\/admin\/bulk-mail$/);
}

test('compose: pick users, upload + paste a list, template, tags and preview', async ({ page, request }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const id = Date.now().toString(36);
  const r = await request.post('/api/auth/register', { data: { name: `Bulk Target ${id}`, email: `bulk.target.${id}@example.test`, password: 'target-pass-1234', consent: true } });
  expect([200, 201]).toContain(r.status());

  await openBulkMail(page, request);
  await expect(page.getByTestId('bm-recipient-count')).toHaveText('0 selected');

  // platform users: segment + search + pick
  await page.getByTestId('bm-segment').selectOption('seekers');
  await page.getByTestId('bm-user-search').fill(`bulk.target.${id}`);
  const list = page.getByTestId('bm-user-list');
  await expect(list.getByRole('checkbox')).toHaveCount(1);
  await page.getByTestId('bm-select-all').check();
  await expect(page.getByTestId('bm-recipient-count')).toHaveText('1 selected');

  // upload a CSV (with a header and a duplicate) and paste more
  await page.getByTestId('bm-source-upload').click();
  await page.getByTestId('bm-file').setInputFiles({
    name: 'list.csv', mimeType: 'text/csv',
    buffer: Buffer.from('name,email\nPriya Shah,priya.shah@example.test\n,ravi.kumar_92@example.test\nPriya again,PRIYA.SHAH@example.test\n'),
  });
  await expect(page.getByTestId('bm-file-note')).toContainText('list.csv: 2 added, 1 duplicates ignored');
  const up = page.getByTestId('bm-upload-list');
  await expect(up.getByLabel('Name for ravi.kumar_92@example.test')).toHaveValue('Ravi Kumar');
  await page.getByTestId('bm-paste').fill('meera.n@example.test  sam@example.test\nnot an email');
  await page.getByTestId('bm-paste-add').click();
  await expect(page.getByTestId('bm-recipient-count')).toHaveText('5 selected');
  await up.getByRole('button', { name: 'Remove sam@example.test' }).click();
  await expect(page.getByTestId('bm-recipient-count')).toHaveText('4 selected');

  // template, tags, preview as a chosen recipient
  await page.getByTestId('bm-tpl-mock').click();
  await expect(page.getByTestId('bm-subject')).toHaveValue('{{first_name}}, practise with a 1:1 mock interview');
  await expect(page.getByTestId('bm-cta-label')).toHaveValue('Book a mock interview');
  await page.getByTestId('bm-preview-as').selectOption('ravi.kumar_92@example.test');
  await expect(page.getByTestId('bm-preview-subject')).toHaveText('Ravi, practise with a 1:1 mock interview');
  await page.getByTestId('bm-tpl-blank').click();
  await page.getByTestId('bm-subject').fill('Hello ');
  await page.getByRole('button', { name: '+ {{name}}' }).first().click();
  await expect(page.getByTestId('bm-preview-subject')).toHaveText('Hello Ravi Kumar');
  await expect(page.getByTestId('bm-from')).toContainText('no-reply@huddlex.io');

  // no mail server configured here: sending is blocked with a clear message
  await expect(page.getByText('Email isn\'t set up on this server')).toBeVisible();
  await expect(page.getByTestId('bm-send')).toBeDisabled();
  await expect(page.getByTestId('bm-send-test')).toBeDisabled();

  await page.getByTestId('bm-tab-campaigns').click();
  await expect(page.getByTestId('bm-campaigns')).toContainText('No campaigns yet');
  expect(errors).toEqual([]);
});

test('bulk email API is admin-only and refuses to send without a mail server', async ({ request }) => {
  const anon = await request.get('/api/admin/bulk-mail/audience');
  expect(anon.status()).toBe(401);
  const login = await (await request.post('/api/auth/login', { data: { email: 'admin@example.test', password: 'admin-test-1234' } })).json();
  const res = await request.post('/api/admin/bulk-mail/campaigns', {
    headers: { Authorization: `Bearer ${login.token}` },
    data: { subject: 'Hi', body: 'Hello there', recipients: [{ email: 'a@example.test' }] },
  });
  expect(res.status()).toBe(503);
});
