import { expect, test } from '@playwright/test';
import { olive, signIn } from './fixtures.ts';

test('organiser creates a shift with sub-options and an invite link', async ({ page, context, request }) => {
  await signIn(context, request, olive);
  await page.goto('/');
  await page.getByRole('button', { name: 'New shift' }).click();

  // Defaults: 18:00, and the end follows the start at +5h30 until set by hand.
  const starts = page.getByLabel('Starts');
  const ends = page.getByLabel('Ends');
  await expect(starts).toHaveValue(/T18:00$/);
  await expect(ends).toHaveValue(/T23:30$/);
  const day = (await starts.inputValue()).slice(0, 10);
  await starts.fill(`${day}T10:00`);
  await expect(ends).toHaveValue(`${day}T15:30`);
  await expect(page.getByText('How many volunteers can sign up.')).toBeVisible();

  await page.getByLabel('Title').fill('Organiser test market');
  await page.getByRole('button', { name: 'Add sub-option' }).click();
  await page.getByPlaceholder('Name, e.g. Kitchen').fill('Kitchen');
  await page.getByRole('button', { name: 'Add sub-option' }).click();
  await page.getByPlaceholder('Name, e.g. Kitchen').nth(1).fill('Setup');
  // "Own times" is off by default; ticking it fills in the shift's times.
  const own = page.getByLabel('Own times').nth(1);
  await expect(own).not.toBeChecked();
  await own.check();
  await expect(page.getByLabel('From')).toHaveValue(`${day}T10:00`);
  await page.getByLabel('To').fill(`${day}T11:00`);
  await page.getByRole('button', { name: 'Create shift' }).click();

  const card = page.locator('article', { hasText: 'Organiser test market' });
  await expect(card).toBeVisible();
  await expect(card.getByText('2 places free')).toBeVisible();
  await expect(card.locator('li', { hasText: 'Kitchen' })).not.toContainText(':'); // no times shown without its own
  await expect(card.locator('li', { hasText: 'Setup' })).toContainText('10:00–11:00');

  await page.getByRole('link', { name: 'Invite links' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.locator('code')).toContainText('/#/join/');
  await expect(page.getByRole('row', { name: /Olive Organiser/ }).first()).toBeVisible(); // "Created by"
});
