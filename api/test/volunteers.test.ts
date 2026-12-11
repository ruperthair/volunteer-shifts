import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { organiser, setup, socialVolunteer } from './helpers.ts';

const h = 3600_000;
const iso = (t: number) => new Date(t).toISOString();

test('organisers see everyone: organisers first, how and when they joined, upcoming sign-ups', async () => {
  const { call, clock, cognitoUsers } = await setup();
  const olive = organiser('org-1');
  const sam = socialVolunteer('vol-1');
  cognitoUsers.push(
    { sub: 'vol-1', name: 'Sam Social', provider: 'Google', created: iso(clock.now - 48 * h), organiser: false },
    { sub: 'org-1', name: 'Olive Organiser', provider: 'Google', created: iso(clock.now - 72 * h), organiser: true },
  );
  const soon = (await call('POST', '/api/shifts', { title: 'Soon', start: iso(clock.now + 2 * h), end: iso(clock.now + 3 * h), capacity: 5 }, olive)).data;
  const later = (await call('POST', '/api/shifts', { title: 'Later', start: iso(clock.now + 48 * h), end: iso(clock.now + 49 * h), capacity: 5 }, olive)).data;
  const inv = (await call('POST', '/api/invites', {}, olive)).data;
  const join = await call('POST', '/api/join', { token: inv.token, name: 'Ada' });
  const ada = 'cookie:' + join.cookies![0].split(';')[0].split('=')[1];
  for (const s of [soon, later]) { await call('PUT', `/api/shifts/${s.id}/signup`, {}, sam); await call('PUT', `/api/shifts/${s.id}/signup`, {}, ada); }
  await call('PATCH', '/api/me', { name: 'Sam S.' }, sam);
  await call('PATCH', '/api/me', { name: 'Ada L.' }, ada); // renaming keeps the join details
  clock.now += 2.5 * h; // "Soon" has started, so it's no longer upcoming

  const list = (await call('GET', '/api/volunteers', undefined, olive)).data;
  assert.deepEqual(list.map((p: any) => [p.name, p.joinedWith, p.isOrganiser, p.upcoming]), [
    ['Olive Organiser', 'Google', true, 0],
    ['Ada L.', 'Invite link', false, 1],
    ['Sam S.', 'Google', false, 1],
  ]);
  const adaRow = list.find((p: any) => p.name === 'Ada L.');
  assert.equal(adaRow.inviteId, inv.id);
  assert.equal(adaRow.joinedAt, iso(clock.now - 2.5 * h));
  assert.ok(list.every((p: any) => !('email' in p)));
  assert.equal((await call('GET', '/api/volunteers', undefined, ada)).statusCode, 403);
  assert.equal((await call('GET', '/api/volunteers', undefined, sam)).statusCode, 403);
});

test('an invite-link volunteer who joined before the list existed appears after their next visit', async () => {
  const { call, deps, joinAs } = await setup();
  const ada = await joinAs('Ada');
  const [me] = (await call('GET', '/api/volunteers', undefined, organiser())).data;
  await deps.db.send(new UpdateCommand({ TableName: deps.table, Key: { pk: `VOLUNTEER#${me.id}`, sk: 'VOLUNTEER' }, UpdateExpression: 'REMOVE gsi1pk, gsi1sk, joinedAt, inviteId' }));
  assert.deepEqual((await call('GET', '/api/volunteers', undefined, organiser())).data, []);
  await call('GET', '/api/me', undefined, ada);
  const [back] = (await call('GET', '/api/volunteers', undefined, organiser())).data;
  assert.deepEqual([back.name, back.joinedWith, back.joinedAt, back.inviteId], ['Ada', 'Invite link', undefined, undefined]);
});

test('deleted volunteers leave the list', async () => {
  const { call, joinAs } = await setup();
  const ada = await joinAs('Ada');
  await call('DELETE', '/api/me', undefined, ada);
  assert.deepEqual((await call('GET', '/api/volunteers', undefined, organiser())).data, []);
});
