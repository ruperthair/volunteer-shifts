import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';
import type { Deps } from '../src/deps.ts';
import { organiser, setup } from './helpers.ts';

const h = 3600_000;
const iso = (t: number) => new Date(t).toISOString();

/** An app whose database runs `hook` once, just before the first command that `when` matches. */
function interrupted(deps: Deps, when: (cmd: any) => boolean, hook: () => Promise<unknown>) {
  let fired = false;
  const db = Object.create(deps.db);
  db.send = async (cmd: any) => {
    if (!fired && when(cmd)) { fired = true; await hook(); }
    return deps.db.send(cmd);
  };
  return createApp({ ...deps, db });
}
const call = (app: ReturnType<typeof createApp>, method: string, path: string, body: unknown, as: string) =>
  app({ method, path, headers: { authorization: `Bearer ${as}` }, cookies: [], body: JSON.stringify(body) })
    .then((r) => ({ ...r, data: JSON.parse(r.body!) }));
const withCookie = (as: string) => ({ headers: {}, cookies: [`vs_session=${as.slice(7)}`] });

test('a sign-up landing between the read and the write of "add sub-options" makes the edit fail, not the counters', async () => {
  const { deps, call: plain, joinAs, clock } = await setup();
  const org = organiser();
  const s = clock.now + 24 * h;
  const base = { title: 'Market', start: iso(s), end: iso(s + 2 * h), capacity: 2 };
  const shift = (await plain('POST', '/api/shifts', base, org)).data;
  const ada = await joinAs('Ada');
  const app = interrupted(deps, (c) => c.constructor.name === 'UpdateCommand' && c.input.Key?.sk === 'SHIFT',
    () => plain('PUT', `/api/shifts/${shift.id}/signup`, {}, ada));
  const res = await call(app, 'PUT', `/api/shifts/${shift.id}`, { ...base, subs: [{ name: 'Kitchen', capacity: 2 }] }, org);
  assert.equal(res.statusCode, 409);
  assert.match(res.data.error, /1 sign-up/);
  // Unchanged shift; the sign-up holds its place and cancelling frees it.
  const [after] = (await plain('GET', '/api/shifts', undefined, ada)).data;
  assert.deepEqual([after.subs.length, after.free], [0, 1]);
  await plain('DELETE', `/api/shifts/${shift.id}/signup`, undefined, ada);
  assert.equal((await plain('GET', '/api/shifts', undefined, ada)).data[0].free, 2);
});

test('a sign-up that read the shift before sub-options were added is refused, and capacity holds', async () => {
  const { deps, call: plain, joinAs, clock } = await setup();
  const org = organiser();
  const s = clock.now + 24 * h;
  const base = { title: 'Market', start: iso(s), end: iso(s + 2 * h), capacity: 1 };
  const shift = (await plain('POST', '/api/shifts', base, org)).data;
  const bob = await joinAs('Bob');
  const app = interrupted(deps, (c) => c.constructor.name === 'TransactWriteCommand',
    () => plain('PUT', `/api/shifts/${shift.id}`, { ...base, subs: [{ name: 'Kitchen', capacity: 3 }] }, org));
  const res = await app({ method: 'PUT', path: `/api/shifts/${shift.id}/signup`, ...withCookie(bob), body: '{}' });
  assert.equal(res.statusCode, 409);
  assert.match(JSON.parse(res.body!).error, /options for this shift just changed/);
  const [after] = (await plain('GET', '/api/shifts', undefined, bob)).data;
  assert.deepEqual([after.capacity, after.free, after.mine], [3, 3, null]);
  assert.deepEqual((await plain('GET', `/api/shifts/${shift.id}/signups`, undefined, org)).data, []);
});

test('duplicate sub-option ids in one edit are rejected', async () => {
  const { call: plain, clock } = await setup();
  const org = organiser();
  const s = clock.now + 24 * h;
  const base = { title: 'Market', start: iso(s), end: iso(s + 2 * h) };
  const shift = (await plain('POST', '/api/shifts', { ...base, subs: [{ name: 'Kitchen', capacity: 1 }] }, org)).data;
  const id = shift.subs[0].id;
  const res = await plain('PUT', `/api/shifts/${shift.id}`, { ...base, subs: [{ id, name: 'A', capacity: 1 }, { id, name: 'B', capacity: 1 }] }, org);
  assert.equal(res.statusCode, 400);
  assert.match(res.data.error, /only once/);
});

test('a cancellation that keeps conflicting is a friendly 409, not a 500', async () => {
  const { deps, call: plain, joinAs, clock } = await setup();
  const s = clock.now + 24 * h;
  const shift = (await plain('POST', '/api/shifts', { title: 'Market', start: iso(s), end: iso(s + 2 * h), capacity: 2 }, organiser())).data;
  const ada = await joinAs('Ada');
  await plain('PUT', `/api/shifts/${shift.id}/signup`, {}, ada);
  const db = Object.create(deps.db);
  db.send = async (cmd: any) => {
    if (cmd.constructor.name === 'TransactWriteCommand') throw Object.assign(new Error('cancelled'), { name: 'TransactionCanceledException' });
    return deps.db.send(cmd);
  };
  const res = await createApp({ ...deps, db })({ method: 'DELETE', path: `/api/shifts/${shift.id}/signup`, ...withCookie(ada), body: undefined });
  assert.equal(res.statusCode, 409);
  assert.match(JSON.parse(res.body!).error, /reload and try again/);
});
