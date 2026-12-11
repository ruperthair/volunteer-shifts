import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organiser, setup } from './helpers.ts';

test('join sets a 90-day HttpOnly, Secure, SameSite=Lax cookie that is not the invite token', async () => {
  const { call } = await setup();
  const inv = await call('POST', '/api/invites', {}, organiser());
  assert.equal(inv.statusCode, 201);
  assert.ok(Buffer.from(inv.data.token, 'base64url').length >= 16);
  const res = await call('POST', '/api/join', { token: inv.data.token, name: '  Ada  ' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.data.name, 'Ada');
  const [cookie] = res.cookies!;
  assert.match(cookie, /^vs_session=[\w-]{43}; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$/);
  assert.ok(!cookie.includes(inv.data.token));
  const session = cookie.split(';')[0].split('=')[1];
  assert.equal((await call('GET', '/api/me', undefined, `cookie:${session}`)).data.name, 'Ada');
  assert.equal((await call('GET', '/api/me', undefined, `cookie:${inv.data.token}`)).statusCode, 401);
});

test('revoked and expired links are refused and create no session', async () => {
  const { call, clock } = await setup();
  const org = organiser();
  const revoked = await call('POST', '/api/invites', {}, org);
  assert.equal((await call('DELETE', `/api/invites/${revoked.data.id}`, undefined, org)).statusCode, 200);
  const expiring = await call('POST', '/api/invites', { expiresAt: new Date(clock.now + 3600_000).toISOString() }, org);
  clock.now += 2 * 3600_000;
  for (const token of [revoked.data.token, expiring.data.token, 'made-up']) {
    const res = await call('POST', '/api/join', { token, name: 'Eve' });
    assert.equal(res.statusCode, 403);
    assert.equal(res.cookies, undefined);
  }
  const list = await call('GET', '/api/invites', undefined, org);
  assert.equal(list.data.length, 2);
  assert.ok(list.data.every((i: any) => !('token' in i)));
});

test('names must be 1–40 characters and can be changed', async () => {
  const { call, joinAs } = await setup();
  const inv = await call('POST', '/api/invites', {}, organiser());
  assert.equal((await call('POST', '/api/join', { token: inv.data.token, name: ' ' })).statusCode, 400);
  assert.equal((await call('POST', '/api/join', { token: inv.data.token, name: 'x'.repeat(41) })).statusCode, 400);
  const ada = await joinAs('Ada');
  assert.equal((await call('PATCH', '/api/me', { name: 'Ada L.' }, ada)).data.name, 'Ada L.');
  assert.equal((await call('GET', '/api/me', undefined, ada)).data.name, 'Ada L.');
});

test('volunteers get 403 from organiser APIs', async () => {
  const { call, joinAs } = await setup();
  const ada = await joinAs('Ada');
  for (const [m, p] of [['GET', '/api/invites'], ['POST', '/api/invites'], ['DELETE', '/api/invites/x'], ['POST', '/api/shifts'],
    ['PUT', '/api/shifts/x'], ['DELETE', '/api/shifts/x'], ['GET', '/api/shifts/x/signups'], ['DELETE', '/api/shifts/x/signups/y']])
    assert.equal((await call(m, p, {}, ada)).statusCode, 403, `${m} ${p}`);
});

test('links show their creator by current name, and any organiser can revoke any link', async () => {
  const { call } = await setup();
  const olive = organiser('org-1');
  const bea = organiser('org-2');
  await call('POST', '/api/invites', {}, olive);
  const created = await call('POST', '/api/invites', {}, bea);
  assert.equal(created.data.createdByName, 'Olive Organiser');
  assert.ok(!('createdBy' in created.data));
  await call('PATCH', '/api/me', { name: 'Bea' }, bea);
  const byCreator = async () => Object.fromEntries(
    (await call('GET', '/api/invites', undefined, olive)).data.map((i: any) => [i.id, [i.createdByName, i.revoked]]));
  assert.deepEqual(Object.values(await byCreator()).sort(), [['Bea', false], ['Olive Organiser', false]]);
  assert.equal((await call('DELETE', `/api/invites/${created.data.id}`, undefined, olive)).statusCode, 200);
  assert.equal((await call('DELETE', '/api/me', undefined, bea)).statusCode, 200);
  assert.deepEqual((await byCreator())[created.data.id], ['Deleted volunteer', true]);
  // Creating a link doesn't touch the creator's settings.
  assert.equal((await call('GET', '/api/me', undefined, olive)).data.invites, false);
});
