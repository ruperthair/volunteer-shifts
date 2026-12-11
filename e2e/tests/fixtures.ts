import { type APIRequestContext, type BrowserContext, expect } from '@playwright/test';

export interface Who { sub: string; name: string; organiser?: boolean; email?: string }
export const olive: Who = { sub: 'org-1', name: 'Olive Organiser', organiser: true };

/** A signed ID token from the test server, as if the person had signed in with Google. */
export async function tokenFor(request: APIRequestContext, who: Who) {
  const q = new URLSearchParams({ sub: who.sub, name: who.name, ...(who.organiser ? { organiser: '1' } : {}), ...(who.email ? { email: who.email } : {}) });
  return (await request.get(`/__test/token?${q}`)).json() as Promise<string>;
}

/** Signs a browser context in, by putting the token where the app keeps it after the Cognito redirect. */
export async function signIn(context: BrowserContext, request: APIRequestContext, who: Who) {
  const id = await tokenFor(request, who);
  await context.addInitScript((id) => localStorage.setItem('vs_tokens', JSON.stringify({ id, exp: Date.now() + 3600_000 })), id);
}

/** Creates a shift through the API, for tests about something else. */
export async function createShift(request: APIRequestContext, body: Record<string, unknown>) {
  const token = await tokenFor(request, olive);
  const r = await request.post('/api/shifts', { headers: { authorization: `Bearer ${token}` }, data: body });
  expect(r.status()).toBe(201);
  return r.json();
}

/** A future date in the app's zone (Europe/London) as YYYY-MM-DD; the browser runs in that zone too. */
export const daysAhead = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
export const at = (day: string, time: string) => new Date(`${day}T${time}:00Z`).toISOString(); // test dates avoid clock changes

/** Emails the fake SES has "sent" to this address so far. */
export async function outbox(request: APIRequestContext, to: string) {
  const all: { to: string; subject: string; from: string; calendar: string }[] = await (await request.get('/__test/outbox')).json();
  return all.filter((m) => m.to === to);
}
