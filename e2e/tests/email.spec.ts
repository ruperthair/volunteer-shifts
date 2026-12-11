import { expect, test } from '@playwright/test';
import { at, createShift, daysAhead, outbox, signIn } from './fixtures.ts';

// The real mailer runs against the table's stream; only SES is replaced, by an in-memory outbox.
test('opting in sends a calendar invite from the organiser address; opting out cancels it', async ({ page, context, request }) => {
  const day = daysAhead(12);
  await createShift(request, { title: 'Email test shift', start: at(day, '18:00'), end: at(day, '20:00'), capacity: 3 });
  const email = 'sam@example.com';
  await signIn(context, request, { sub: 'vol-email', name: 'Sam Social', email });
  await page.goto('/');
  await page.locator('article', { hasText: 'Email test shift' }).getByRole('button', { name: 'Sign up' }).click();

  await page.getByRole('link', { name: 'Sam Social' }).click();
  const optIn = page.getByLabel(/Email me calendar invites/);
  // The box shows the saved setting, so it ticks once the server confirms.
  await optIn.click();
  await expect(optIn).toBeChecked();
  await expect.poll(async () => (await outbox(request, email)).length).toBe(1);
  const [invite] = await outbox(request, email);
  expect(invite.subject).toMatch(/^Shift: Email test shift/);
  expect(invite.from).toContain('<no-reply@shifts.example.org>');
  expect(invite.calendar).toContain('METHOD:REQUEST');
  expect(invite.calendar).toContain('ORGANIZER;CN="Example Volunteers":mailto:no-reply@shifts.example.org');
  expect(invite.calendar).toMatch(/TRIGGER:-P1D[\s\S]*TRIGGER:-PT2H/);

  await optIn.click();
  await expect(optIn).not.toBeChecked();
  await expect.poll(async () => (await outbox(request, email)).length).toBe(2);
  const cancel = (await outbox(request, email))[1];
  expect(cancel.subject).toMatch(/^Cancelled: Email test shift/);
  expect(cancel.calendar).toContain('METHOD:CANCEL');
});
