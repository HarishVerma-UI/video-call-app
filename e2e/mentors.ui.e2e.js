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
    // Add to calendar: one-click Google / Outlook links and an .ics download.
    const cal = mp.getByTestId('my-session').first().getByTestId('add-to-calendar');
    await cal.locator('summary').click();
    await expect(cal.getByTestId('cal-google')).toHaveAttribute('href', /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&.*dates=\d{8}T\d{6}Z%2F\d{8}T\d{6}Z/);
    await expect(cal.getByTestId('cal-outlook')).toHaveAttribute('href', /^https:\/\/outlook\.live\.com\/calendar\/0\/deeplink\/compose\?/);
    const [ics] = await Promise.all([mp.waitForEvent('download'), cal.getByTestId('cal-ics').click()]);
    expect(ics.suggestedFilename()).toBe('huddlex-session.ics');
    // The mentor has the same menu in Mentor Studio.
    await expect(page.getByTestId('studio-confirmed').filter({ hasText: mentee.creds.name }).getByTestId('add-to-calendar').first()).toBeVisible();
    await ctx.close();

    // Admin: the session is tracked.
    const actx = await browser.newContext();
    const ap = await actx.newPage();
    await signInAsAdmin(ap);
    await ap.goto('/admin');
    await ap.locator('.aa-nav').getByRole('button', { name: 'Mentor Sessions' }).click();
    const row = ap.getByTestId('admin-mentor-sessions').locator('tbody tr').filter({ hasText: mentee.creds.name });
    await expect(row).toContainText(mentor.creds.name);
    await expect(row).toContainText('Confirmed');
    await expect(ap.getByTestId('admin-mentor-summary')).toContainText('Total sessions');
    await actx.close();
  });
  test('admin sets a mentor price; members see it on the premium profile and book a slot from there', async ({ page, request, browser }) => {
    const mentor = await signUpAndSignIn(page, request, 'Rohan Premium');
    await saveProfile(request, mentor.token, { headline: 'Principal Engineer', bio: 'I help engineers grow into senior roles.', mentor: true });
    await page.reload();
    await page.getByTestId('rail-mentors').click();
    await page.getByTestId('track-frontend').check();
    await page.getByTestId('slot-toggle').first().click();
    await expect(page.getByTestId('open-slot-count')).toContainText('1 open slot');

    // Admin: set the price (asks first).
    const actx = await browser.newContext();
    const ap = await actx.newPage();
    await signInAsAdmin(ap);
    await ap.goto('/admin');
    await ap.locator('.aa-nav').getByRole('button', { name: 'Mentors & prices' }).click();
    const row = ap.getByTestId('admin-mentors').locator('tbody tr').filter({ hasText: mentor.creds.name });
    await row.getByTestId('mentor-price-input').fill('1499');
    await row.getByTestId('mentor-price-save').click();
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.getByTestId('mentor-price-msg')).toContainText(`${mentor.creds.name}: ₹1,499`);
    // Verify them (blue tick), asks first.
    await row.getByTestId('mentor-verify').click();
    await expect(ap.getByTestId('confirm-dialog')).toContainText(`Verify ${mentor.creds.name}?`);
    await ap.getByTestId('confirm-ok').click();
    await expect(ap.getByTestId('mentor-price-msg')).toContainText('verified ✔');
    await expect(row.getByTestId('mentor-verify')).toHaveAttribute('aria-checked', 'true');
    // Open one more slot on their behalf (saved together, asks first).
    await row.getByTestId('mentor-slots').click();
    const drawer = ap.getByTestId('mentor-slots-drawer');
    await expect(drawer.getByTestId('mentor-slots-summary')).toContainText('1 open slot');
    await drawer.getByTestId('admin-slot-toggle').nth(1).click();
    await expect(drawer.getByTestId('mentor-slots-summary')).toContainText('+1 new');
    await drawer.getByTestId('mentor-slots-save').click();
    await expect(ap.getByTestId('confirm-dialog')).toContainText('open 1 slot');
    await ap.getByTestId('confirm-ok').click();
    await expect(drawer).toHaveCount(0);
    await expect(ap.getByTestId('mentor-price-msg')).toContainText('2 open slots');
    await actx.close();

    // Member: the card shows the price; the profile shows it with the slots; a slot opens booking.
    const ctx = await browser.newContext();
    const mp = await ctx.newPage();
    await signUpAndSignIn(mp, request, 'Asha Learner');
    await mp.getByTestId('rail-mentors').click();
    await mp.getByTestId('mentor-cat-frontend').click();
    const card = mp.getByTestId('mentor-card').filter({ hasText: mentor.creds.name });
    await expect(card.getByTestId('mentor-card-price')).toContainText('₹1,499');
    await expect(card.getByTestId('mentor-verified')).toBeVisible();
    await card.getByTestId('mentor-open-profile').click();
    const prof = mp.getByTestId('mentor-profile');
    await expect(prof.getByTestId('mentor-profile-name')).toHaveText(mentor.creds.name);
    await expect(prof.getByTestId('mentor-price')).toContainText('₹1,499');
    await expect(prof).toContainText('I help engineers grow into senior roles.');
    await expect(prof.getByTestId('mentor-verified')).toBeVisible();
    await expect(prof.getByTestId('profile-slot')).toHaveCount(2);
    // The close button stays pinned while the profile scrolls.
    await prof.locator('..').evaluate((el) => el.scrollTo(0, 600));
    await expect(prof.getByTestId('mentor-profile-close')).toBeInViewport();
    await expect(mp).toHaveURL(/\/mentors\?mentor=/);
    await prof.getByTestId('profile-slot').first().click();
    const modal = mp.getByTestId('booking-modal');
    await expect(modal.getByTestId('booking-price')).toContainText('₹1,499');
    await modal.getByTestId('book-goal').fill('Career plan for a staff role');
    await modal.getByTestId('book-confirm').click();
    await expect(mp.getByTestId('mn-toast')).toContainText(`Request sent to ${mentor.creds.name}`);
    await ctx.close();
  });
});
