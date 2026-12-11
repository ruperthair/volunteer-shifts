import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authenticate } from '../src/auth.ts';
import { idToken, organiser, setup, socialVolunteer } from './helpers.ts';

const req = (opts: { jwt?: string; cookie?: string }) => ({
  method: 'GET', path: '/api/me', cookies: opts.cookie ? [`vs_session=${opts.cookie}`] : [],
  headers: opts.jwt ? { authorization: `Bearer ${opts.jwt}` } : {},
});

test('valid JWT gives the social caller, organiser from the group', async () => {
  const { deps } = await setup();
  const v = await authenticate(deps, req({ jwt: socialVolunteer('v1') }));
  assert.deepEqual(
    { id: v?.volunteerId, name: v?.name, org: v?.isOrganiser, social: v?.social, verified: v?.emailVerified },
    { id: 'v1', name: 'Sam Social', org: false, social: true, verified: true },
  );
  assert.equal((await authenticate(deps, req({ jwt: organiser() })))?.isOrganiser, true);
});

test('invalid or expired JWT gives no caller', async () => {
  const { deps } = await setup();
  assert.equal(await authenticate(deps, req({ jwt: idToken({ sub: 'x' }, { expired: true }) })), null);
  assert.equal(await authenticate(deps, req({ jwt: socialVolunteer().slice(0, -4) + 'AAAA' })), null);
});

test('valid cookie gives the invite-link volunteer, never an organiser', async () => {
  const { deps, joinAs } = await setup();
  const cookie = (await joinAs('Ada')).slice(7);
  const v = await authenticate(deps, req({ cookie }));
  assert.equal(v?.name, 'Ada');
  assert.equal(v?.isOrganiser, false);
  assert.equal(v?.social, false);
});

test('expired session gives no caller', async () => {
  const { deps, joinAs, clock } = await setup();
  const cookie = (await joinAs('Ada')).slice(7);
  clock.now += 91 * 86400_000;
  assert.equal(await authenticate(deps, req({ cookie })), null);
});

test('no credentials gives no caller, and the API answers 401', async () => {
  const { deps, call } = await setup();
  assert.equal(await authenticate(deps, req({})), null);
  assert.equal(await authenticate(deps, req({ cookie: 'not-a-session' })), null);
  assert.equal((await call('GET', '/api/me')).statusCode, 401);
});
