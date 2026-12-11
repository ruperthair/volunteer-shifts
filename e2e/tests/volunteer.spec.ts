import { expect, test, type Page } from '@playwright/test';
import { at, createShift, daysAhead, olive, signIn, tokenFor } from './fixtures.ts';

async function inviteLink(page: Page) {
  await page.getByRole('link', { name: 'Invite links' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  return page.locator('code').innerText();
}

test('a volunteer joins by link, signs up, is remembered, and cancels', async ({ browser, page, context, request }) => {
  const day = daysAhead(10);
  await createShift(request, {
    title: 'Volunteer test quiz', start: at(day, '18:00'), end: at(day, '22:00'),
    subs: [{ name: 'Bar', capacity: 2 }, { name: 'Quizmaster', capacity: 1 }],
  });
  await signIn(context, request, olive);
  await page.goto('/');
  const link = await inviteLink(page);

  const vol = await browser.newContext({ timezoneId: 'Europe/London' });
  const v = await vol.newPage();
  await v.goto(link);
  await expect(v.getByRole('heading', { name: 'Join the volunteer rota' })).toBeVisible();
  await v.getByLabel('Your name, as organisers will see it').fill('Vera Volunteer');
  await v.getByRole('button', { name: 'Join' }).click();

  const card = v.locator('article', { hasText: 'Volunteer test quiz' });
  await expect(card).toBeVisible();
  // Untimed sub-options never clash, so both can be picked.
  await card.getByLabel('Bar').check();
  await card.getByLabel('Quizmaster').check();
  await card.getByRole('button', { name: 'Sign up' }).click();
  await expect(card.getByText('You’re signed up')).toBeVisible();
  await expect(card.locator('li', { hasText: 'Quizmaster' })).toContainText('Full');

  // The cookie remembers the volunteer.
  await v.reload();
  await expect(v.getByRole('link', { name: 'Vera Volunteer' })).toBeVisible();
  await expect(card.getByText('You’re signed up')).toBeVisible();
  await expect(card.getByLabel('Bar')).toBeChecked();

  // Organisers see who joined, and how.
  await page.getByRole('link', { name: 'People' }).click();
  const row = page.getByRole('row', { name: /Vera Volunteer/ });
  await expect(row).toContainText('Invite link from');
  await expect(row).toContainText('1'); // upcoming sign-ups

  v.on('dialog', (d) => d.accept());
  await card.getByRole('button', { name: 'Cancel my sign-up' }).click();
  await expect(card.getByText('You’re signed up')).toHaveCount(0);
  await expect(card.getByText('3 places free')).toBeVisible();
  await vol.close();

  // A join link opened while signed in explains it isn't needed.
  await page.goto(link);
  await expect(page.getByText('so you don’t need this invite link')).toBeVisible();
  expect(await tokenFor(request, olive)).toBeTruthy();
});

test('overlapping timed picks are refused with a message; a full shift cannot be joined', async ({ page, context, request }) => {
  const day = daysAhead(11);
  await createShift(request, {
    title: 'Overlap test', start: at(day, '09:00'), end: at(day, '13:00'),
    subs: [{ name: 'Early', capacity: 1, start: at(day, '09:00'), end: at(day, '11:00') }, { name: 'Middle', capacity: 1, start: at(day, '10:00'), end: at(day, '12:00') }],
  });
  await createShift(request, { title: 'Tiny shift', start: at(day, '15:00'), end: at(day, '16:00'), capacity: 1 });
  await signIn(context, request, { sub: 'vol-overlap', name: 'Otto' });
  await page.goto('/');

  const overlap = page.locator('article', { hasText: 'Overlap test' });
  await overlap.getByLabel('Early').check();
  await overlap.getByLabel('Middle').check();
  await overlap.getByRole('button', { name: 'Sign up' }).click();
  await expect(overlap.getByText('"Early" and "Middle" overlap')).toBeVisible();

  const tiny = page.locator('article', { hasText: 'Tiny shift' });
  await tiny.getByRole('button', { name: 'Sign up' }).click();
  await expect(tiny.getByText('Full')).toBeVisible();

  const other = await context.browser()!.newContext({ timezoneId: 'Europe/London' });
  await signIn(other, request, { sub: 'vol-late', name: 'Lena Late' });
  const p2 = await other.newPage();
  await p2.goto('/');
  const tiny2 = p2.locator('article', { hasText: 'Tiny shift' });
  await expect(tiny2.getByText('Full')).toBeVisible();
  await expect(tiny2.getByRole('button', { name: 'Sign up' })).toBeDisabled();
  await other.close();
});
