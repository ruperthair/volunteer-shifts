import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organiser, setup, socialVolunteer } from './helpers.ts';

const h = 3600_000;
const iso = (t: number) => new Date(t).toISOString();

async function pastAndFuture(call: any, clock: { now: number }, as: string) {
  const org = organiser();
  const past = (await call('POST', '/api/shifts', { title: 'Past', start: iso(clock.now + h), end: iso(clock.now + 2 * h), capacity: 2 }, org)).data;
  const future = (await call('POST', '/api/shifts', { title: 'Future', start: iso(clock.now + 240 * h), end: iso(clock.now + 242 * h), capacity: 2 }, org)).data;
  for (const s of [past, future]) assert.equal((await call('PUT', `/api/shifts/${s.id}/signup`, {}, as)).statusCode, 201);
  clock.now += 48 * h; // the first shift is now in the past
  return { past, future, org };
}

test('volunteer deletes their data: place freed, past sign-up anonymised, browser forgotten', async () => {
  const { call, joinAs, clock, deletedUsers } = await setup();
  const ada = await joinAs('Ada');
  const { past, future, org } = await pastAndFuture(call, clock, ada);
  const res = await call('DELETE', '/api/me', undefined, ada);
  assert.equal(res.statusCode, 200);
  assert.match(res.cookies![0], /^vs_session=; .*Max-Age=0/);
  assert.equal((await call('GET', '/api/shifts', undefined, org)).data.find((s: any) => s.id === future.id).free, 2);
  assert.deepEqual((await call('GET', `/api/shifts/${future.id}/signups`, undefined, org)).data, []);
  assert.deepEqual((await call('GET', `/api/shifts/${past.id}/signups`, undefined, org)).data.map((s: any) => s.name), ['Deleted volunteer']);
  assert.equal((await call('GET', '/api/me', undefined, ada)).statusCode, 401);
  assert.deepEqual(deletedUsers, []);
});

test('a social volunteer also loses their Cognito account', async () => {
  const { call, clock, deletedUsers } = await setup();
  const sam = socialVolunteer('vol-9');
  await call('PATCH', '/api/me', { invites: true }, sam);
  const { past, org } = await pastAndFuture(call, clock, sam);
  assert.equal((await call('DELETE', '/api/me', undefined, sam)).statusCode, 200);
  assert.deepEqual(deletedUsers, ['google_vol-9']);
  assert.deepEqual((await call('GET', `/api/shifts/${past.id}/signups`, undefined, org)).data.map((s: any) => s.name), ['Deleted volunteer']);
});
