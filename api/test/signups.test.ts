import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organiser, setup } from './helpers.ts';

const h = 3600_000;
const iso = (t: number) => new Date(t).toISOString();

async function marketWithSubs(call: any, clock: { now: number }) {
  const s = clock.now + 7 * 24 * h;
  const shift = (await call('POST', '/api/shifts', {
    title: 'Saturday market', start: iso(s), end: iso(s + 4 * h),
    subs: [
      { name: 'Kitchen', capacity: 2, start: iso(s), end: iso(s + 2 * h) },
      { name: 'Front desk', capacity: 1, start: iso(s + 2 * h), end: iso(s + 4 * h) },
      { name: 'Till', capacity: 1, start: iso(s + h), end: iso(s + 3 * h) },
    ],
  }, organiser())).data;
  const [kitchen, desk, till] = shift.subs.map((x: any) => x.id);
  return { shift, kitchen, desk, till };
}
const subsFree = async (call: any, as: string) => (await call('GET', '/api/shifts', undefined, as)).data[0].subs.map((s: any) => s.free);

test('pick several sub-options: confirmed, and each has one fewer free place', async () => {
  const { call, joinAs, clock } = await setup();
  const { shift, kitchen, desk } = await marketWithSubs(call, clock);
  const ada = await joinAs('Ada');
  const res = await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen, desk] }, ada);
  assert.equal(res.statusCode, 201);
  assert.deepEqual(await subsFree(call, ada), [1, 0, 1]);
  assert.deepEqual((await call('GET', '/api/shifts', undefined, ada)).data[0].mine, { subs: [kitchen, desk] });
});

test('overlapping picks are rejected, naming the overlap', async () => {
  const { call, joinAs, clock } = await setup();
  const { shift, kitchen, till } = await marketWithSubs(call, clock);
  const ada = await joinAs('Ada');
  const res = await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen, till] }, ada);
  assert.equal(res.statusCode, 400);
  assert.equal(res.data.error, '"Kitchen" and "Till" overlap');
  assert.deepEqual(await subsFree(call, ada), [2, 1, 1]);
});

test('sub-options without their own times never clash, with each other or with timed ones', async () => {
  const { call, joinAs, clock } = await setup();
  const s = clock.now + 7 * 24 * h;
  const shift = (await call('POST', '/api/shifts', {
    title: 'Quiz night', start: iso(s), end: iso(s + 4 * h),
    subs: [{ name: 'Kitchen', capacity: 2 }, { name: 'Till', capacity: 2 }, { name: 'Setup', capacity: 2, start: iso(s), end: iso(s + h) }],
  }, organiser())).data;
  const ada = await joinAs('Ada');
  const res = await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: shift.subs.map((x: any) => x.id) }, ada);
  assert.equal(res.statusCode, 201);
  assert.deepEqual((await call('GET', '/api/shifts', undefined, ada)).data[0].subs.map((x: any) => x.free), [1, 1, 1]);
});

test('changing picks moves the counters; one sign-up per shift', async () => {
  const { call, joinAs, clock } = await setup();
  const { shift, kitchen, desk, till } = await marketWithSubs(call, clock);
  const ada = await joinAs('Ada');
  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen, desk] }, ada);
  assert.equal((await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [till] }, ada)).statusCode, 200);
  assert.deepEqual(await subsFree(call, ada), [2, 1, 0]);
  assert.equal((await call('GET', `/api/shifts/${shift.id}/signups`, undefined, organiser())).data.length, 1);
});

test('a full sub-option is refused by name', async () => {
  const { call, joinAs, clock } = await setup();
  const { shift, desk } = await marketWithSubs(call, clock);
  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [desk] }, await joinAs('Ada'));
  const res = await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [desk] }, await joinAs('Bob'));
  assert.equal(res.statusCode, 409);
  assert.equal(res.data.error, 'Sorry, "Front desk" is full');
});

test('cancel before start frees the place; after the start nothing changes', async () => {
  const { call, joinAs, clock } = await setup();
  const { shift, kitchen } = await marketWithSubs(call, clock);
  const ada = await joinAs('Ada');
  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen] }, ada);
  assert.equal((await call('DELETE', `/api/shifts/${shift.id}/signup`, undefined, ada)).statusCode, 200);
  assert.deepEqual(await subsFree(call, ada), [2, 1, 1]);
  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen] }, ada);
  clock.now = Date.parse(shift.start) + h;
  assert.equal((await call('DELETE', `/api/shifts/${shift.id}/signup`, undefined, ada)).statusCode, 409);
  assert.equal((await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [] }, ada)).statusCode, 409);
});

test('last place race: 20 simultaneous sign-ups for 1 place, exactly one succeeds', async () => {
  const { call, joinAs, clock } = await setup();
  const s = clock.now + 24 * h;
  const shift = (await call('POST', '/api/shifts', { title: 'Litter pick', start: iso(s), end: iso(s + h), capacity: 1 }, organiser())).data;
  const people = await Promise.all(Array.from({ length: 20 }, (_, i) => joinAs(`V${i}`)));
  const results = await Promise.all(people.map((p) => call('PUT', `/api/shifts/${shift.id}/signup`, {}, p)));
  assert.equal(results.filter((r) => r.statusCode === 201).length, 1);
  const refused = results.filter((r) => r.statusCode !== 201);
  assert.equal(refused.length, 19);
  assert.ok(refused.every((r) => r.statusCode === 409 && r.data.error === 'Sorry, this shift is full'), JSON.stringify(refused.map((r) => r.data)));
  assert.equal((await call('GET', '/api/shifts', undefined, people[0])).data[0].free, 0);
  assert.equal((await call('GET', `/api/shifts/${shift.id}/signups`, undefined, organiser())).data.length, 1);
});
