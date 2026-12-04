// Mentors: the rail item, the directory for members, the Mentor Studio for mentors
// (guarded), booking with a unique meet link, accept, and the admin's view.
const { test, expect } = require('@playwright/test');
const { signInAsAdmin, signUpAndSignIn } = require('./career-helpers');

test.use({ launchOptions: { slowMo: 0 } });

async function saveProfile(request, token, patch) {
  const res = await request.put('/api/profile', {
    headers: { Authorization: `Bearer ${token}` },
    data: { headline: 'Frontend Engineer', bio: 'Builds web apps.', location: 'Bengaluru', skills: ['Angular', 'TypeScript'], experience: [{ title: 'Engineer', company: 'Acme' }], education: [{ school: 'IIT', degree: 'B.Tech' }], ...patch },
  });
  expect(res.status()).toBe(200);
}

test.describe('Mentors', () => {
  test('a member gets only the directory; /mentor/studio sends them back', async ({ page, request }) => {
    await signUpAndSignIn(page, request, 'Plain Member');
    const rail = page.getByRole('navigation', { name: 'Sections' });
    const labels = await rail.locator('.rail__item span').allTextContents();
    expect(labels.slice(0, 5)).toEqual(['Home', 'Jobs', 'Resume', 'Mentors', 'Meet']);
    await page.getByTestId('rail-mentors').click();
    await expect(page).toHaveURL(/\/mentors$/);
    await expect(page.getByTestId('mentor-directory')).toBeVisible();
    await expect(page.getByTestId('mentors-tab-studio')).toHaveCount(0);
    await page.goto('/mentor/studio');
    await expect(page).toHaveURL(/\/mentors$/);
    await expect(page.getByTestId('mentor-studio')).toHaveCount(0);
  });

  test('mentor opens slots → member books → mentor accepts → both see Join Meet → admin tracks it', async ({ page, request, browser }) => {
    // Mentor: the rail opens the Mentor Studio.
    const mentor = await signUpAndSignIn(page, request, 'Kavya Mentor');
    await saveProfile(request, mentor.token, { headline: 'Staff Frontend Architect', mentor: true });
    await page.reload();
    await page.getByTestId('rail-mentors').click();
    await expect(page).toHaveURL(/\/mentor\/studio$/);
    await expect(page.getByTestId('mentor-studio')).toBeVisible();
    await page.getByTestId('track-frontend').check();
    await expect(page.getByTestId('mn-toast')).toContainText('Added Frontend track');
    await page.getByTestId('slot-toggle').first().click(); // tomorrow 09:00
    await expect(page.getByTestId('open-slot-count')).toContainText('1 open slot');

    // Member: find the mentor in Frontend and book.
    const ctx = await browser.newContext();
    const mp = await ctx.newPage();
    const mentee = await signUpAndSignIn(mp, request, 'Priya Mentee');
    await saveProfile(request, mentee.token, { headline: 'Frontend Developer', skills: ['Angular', 'RxJS'] });
    await mp.reload();
    await mp.getByTestId('rail-mentors').click();
    await mp.getByTestId('mentor-cat-frontend').click();
    const card = mp.getByTestId('mentor-card').filter({ hasText: mentor.creds.name });
    await expect(card).toBeVisible();
    await card.getByTestId('mentor-book').click();
    const modal = mp.getByTestId('booking-modal');
    await expect(modal).toContainText('Smart CV (ATS');
    await modal.getByTestId('book-goal').fill('Mock interview for a senior Angular role');
    await modal.getByTestId('book-confirm').click();
    await expect(mp.getByTestId('mn-toast')).toContainText(`Request sent to ${mentor.creds.name}`);
    const mine = mp.getByTestId('my-session').first();
    await expect(mine).toContainText('Awaiting mentor');
    // The slot is taken now.
    await expect(card.getByTestId('mentor-book')).toHaveText('No open slots');

    // Mentor: the request arrives live; accept it.
    const reqRow = page.getByTestId('studio-request').filter({ hasText: mentee.creds.name });
    await expect(reqRow).toBeVisible({ timeout: 10_000 });
    await expect(reqRow).toContainText('Mock interview for a senior Angular role');
    await reqRow.getByTestId('studio-view-cv').click();
    await expect(page.getByTestId('cv-modal')).toContainText('RxJS');
    await page.getByTestId('cv-modal').getByRole('button', { name: 'Close', exact: true }).first().click();
    await reqRow.getByTestId('studio-accept').click();
    await expect(page.getByTestId('mn-toast')).toContainText('Accepted');
    await expect(page.getByTestId('studio-confirmed').filter({ hasText: mentee.creds.name }).getByTestId('studio-join')).toBeVisible();

    // Member: confirmed, with Join Meet wired to the session's own room.
    await expect(mp.getByTestId('my-session').first()).toContainText('Confirmed', { timeout: 10_000 });
    const join = mp.getByTestId('session-join').first();
    await expect(join).toHaveAttribute('title', /\/r\/session-[a-f0-9]{18}$/);
    await ctx.close();

    // Admin: the session is tracked.
    const actx = await browser.newContext();
    const ap = await actx.newPage();
    await signInAsAdmin(ap);
    await ap.goto('/admin');
    await ap.getByRole('button', { name: 'Mentor Sessions' }).click();
    const row = ap.getByTestId('admin-mentor-sessions').locator('tbody tr').filter({ hasText: mentee.creds.name });
    await expect(row).toContainText(mentor.creds.name);
    await expect(row).toContainText('Confirmed');
    await expect(ap.getByTestId('admin-mentor-summary')).toContainText('Total sessions');
    await actx.close();
  });
});
