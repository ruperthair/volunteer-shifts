import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localToUtc, utcToLocal } from '../src/time.ts';
import { organiser, setup } from './helpers.ts';

const day = 86400_000;
const iso = (t: number) => new Date(t).toISOString();
const at = (offsetDays: number, hh: string) => {
  const d = new Date(Date.now() + offsetDays * day).toISOString().slice(0, 10);
  return localToUtc(`${d}T${hh}`, 'Europe/London');
};
const market = (subs?: unknown[]) => ({ title: 'Saturday market', start: at(7, '09:00'), end: at(7, '13:00'), capacity: 4, subs });

test('create a shift: volunteers see it with 4 places free', async () => {
  const { call, joinAs } = await setup();
  assert.equal((await call('POST', '/api/shifts', market(), organiser())).statusCode, 201);
  const [shift] = (await call('GET', '/api/shifts', undefined, await joinAs('Ada'))).data;
  assert.equal(shift.title, 'Saturday market');
  assert.equal(shift.free, 4);
  assert.equal(shift.mine, null);
});

test('timed sub-options: shift shows 3 places, each sub-option its own times and free places', async () => {
  const { call, joinAs } = await setup();
  const kitchen = { name: 'Kitchen', capacity: 2, start: at(7, '09:00'), end: at(7, '11:00') };
  const desk = { name: 'Front desk', capacity: 1, start: at(7, '11:00'), end: at(7, '13:00') };
  await call('POST', '/api/shifts', market([kitchen, desk]), organiser());
  const [shift] = (await call('GET', '/api/shifts', undefined, await joinAs('Ada'))).data;
  assert.equal(shift.capacity, 3);
  assert.equal(shift.free, 3);
  assert.deepEqual(shift.subs.map((s: any) => [s.name, s.start, s.end, s.free]),
    [['Kitchen', kitchen.start, kitchen.end, 2], ['Front desk', desk.start, desk.end, 1]]);
});

test('sub-options must sit inside the shift and default to the whole shift', async () => {
  const { call } = await setup();
  const outside = await call('POST', '/api/shifts', market([{ name: 'Late', capacity: 1, start: at(7, '12:00'), end: at(7, '14:00') }]), organiser());
  assert.equal(outside.statusCode, 400);
  assert.match(outside.data.error, /inside the shift/);
  const whole = await call('POST', '/api/shifts', market([{ name: 'Anything', capacity: 2 }]), organiser());
  assert.equal(whole.data.subs[0].start, undefined);
});

test('across a clock change, 09:00 local stays 09:00 local', () => {
  // UK clocks go forward on 28 March 2027.
  const before = localToUtc('2027-03-20T09:00', 'Europe/London');
  const after = localToUtc('2027-04-03T09:00', 'Europe/London');
  assert.equal(before, '2027-03-20T09:00:00.000Z');
  assert.equal(after, '2027-04-03T08:00:00.000Z');
  assert.equal(utcToLocal(before, 'Europe/London'), '2027-03-20T09:00');
  assert.equal(utcToLocal(after, 'Europe/London'), '2027-04-03T09:00');
  // Times near the change itself, and another zone.
  assert.equal(localToUtc('2027-03-28T03:30', 'Europe/London'), '2027-03-28T02:30:00.000Z');
  assert.equal(utcToLocal(localToUtc('2027-11-07T09:00', 'America/New_York'), 'America/New_York'), '2027-11-07T09:00');
});

test('the instance time zone is served on /api/config', async () => {
  const { call } = await setup();
  assert.equal((await call('GET', '/api/config')).data.timeZone, 'Europe/London');
});

test('shrinking a full shift is rejected with the sign-up count', async () => {
  const { call, joinAs } = await setup();
  const org = organiser();
  const shift = (await call('POST', '/api/shifts', market(), org)).data;
  for (const n of ['A', 'B', 'C']) assert.equal((await call('PUT', `/api/shifts/${shift.id}/signup`, {}, await joinAs(n))).statusCode, 201);
  const res = await call('PUT', `/api/shifts/${shift.id}`, { ...market(), capacity: 2 }, org);
  assert.equal(res.statusCode, 409);
  assert.match(res.data.error, /3 sign-ups/);
  assert.equal((await call('PUT', `/api/shifts/${shift.id}`, { ...market(), capacity: 3, title: 'Market' }, org)).statusCode, 200);
});

test('a sub-option with sign-ups cannot be deleted or shrunk below them', async () => {
  const { call, joinAs } = await setup();
  const org = organiser();
  const shift = (await call('POST', '/api/shifts', market([{ name: 'Kitchen', capacity: 2 }, { name: 'Desk', capacity: 1 }]), org)).data;
  const [kitchen, desk] = shift.subs;
  for (const n of ['A', 'B']) await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen.id] }, await joinAs(n));
  const drop = await call('PUT', `/api/shifts/${shift.id}`, market([desk]), org);
  assert.equal(drop.statusCode, 409);
  assert.match(drop.data.error, /"Kitchen" has 2 sign-ups/);
  const shrink = await call('PUT', `/api/shifts/${shift.id}`, market([{ ...kitchen, capacity: 1 }, desk]), org);
  assert.match(shrink.data.error, /"Kitchen" has 2 sign-ups/);
  const ok = await call('PUT', `/api/shifts/${shift.id}`, market([kitchen, { name: 'Till', capacity: 1 }]), org);
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(ok.data.subs.map((s: any) => [s.name, s.free]), [['Kitchen', 0], ['Till', 1]]);
});

test('organisers see who signed up and can remove a sign-up, freeing the place', async () => {
  const { call, joinAs } = await setup();
  const org = organiser();
  const shift = (await call('POST', '/api/shifts', market(), org)).data;
  const ada = await joinAs('Ada');
  await call('PUT', `/api/shifts/${shift.id}/signup`, {}, ada);
  const list = (await call('GET', `/api/shifts/${shift.id}/signups`, undefined, org)).data;
  assert.deepEqual(list.map((s: any) => s.name), ['Ada']);
  assert.equal((await call('DELETE', `/api/shifts/${shift.id}/signups/${list[0].volunteerId}`, undefined, org)).statusCode, 200);
  assert.equal((await call('GET', '/api/shifts', undefined, ada)).data[0].free, 4);
});

test('deleting a shift removes it and its sign-ups', async () => {
  const { call, joinAs } = await setup();
  const org = organiser();
  const shift = (await call('POST', '/api/shifts', market(), org)).data;
  await call('PUT', `/api/shifts/${shift.id}/signup`, {}, await joinAs('Ada'));
  assert.equal((await call('DELETE', `/api/shifts/${shift.id}`, undefined, org)).statusCode, 200);
  assert.deepEqual((await call('GET', '/api/shifts', undefined, org)).data, []);
  assert.deepEqual((await call('GET', `/api/shifts/${shift.id}/signups`, undefined, org)).data, []);
});

test('shifts last at most 7 days; one under way still lists, long-past ones are not read', async () => {
  const { call, clock, deps } = await setup();
  const org = organiser();
  const t = clock.now;
  assert.equal((await call('POST', '/api/shifts', { title: 'Too long', start: iso(t), end: iso(t + 8 * day), capacity: 1 }, org)).statusCode, 400);
  await call('POST', '/api/shifts', { title: 'Old', start: iso(t - 30 * day), end: iso(t - 30 * day + 3600_000), capacity: 1 }, org);
  await call('POST', '/api/shifts', { title: 'Running', start: iso(t - 2 * day), end: iso(t + day), capacity: 1 }, org);
  const sent: any[] = [];
  const send = deps.db.send.bind(deps.db);
  deps.db.send = (async (cmd: any) => { const r: any = await send(cmd); if (cmd.input.IndexName === 'gsi1' && cmd.input.ExpressionAttributeValues[':p'] === 'SHIFTS') sent.push(r); return r; }) as any;
  const list = (await call('GET', '/api/shifts', undefined, org)).data;
  assert.deepEqual(list.map((x: any) => x.title), ['Running']);
  assert.equal(sent[0].ScannedCount, 1); // the 30-day-old shift is outside the key range, so it isn't even read
});
