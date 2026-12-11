import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DescribeStreamCommand, DynamoDBStreamsClient, GetRecordsCommand, GetShardIteratorCommand } from '@aws-sdk/client-dynamodb-streams';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { marshall } from '@aws-sdk/util-dynamodb';
import { queryAll } from '../src/db.ts';
import { createMailer, fromHeader, type Email, type StreamRecord } from '../src/mailer.ts';
import { endpoint, organiser, setup, socialVolunteer } from './helpers.ts';

const h = 3600_000;
const iso = (t: number) => new Date(t).toISOString();
// The streams SDK turns an empty map attribute into `{}`; Lambda's event JSON keeps it as `{"M":{}}`.
const fixEmpty = (v: any): any =>
  Array.isArray(v) ? v.map(fixEmpty)
  : v && typeof v === 'object' ? (Object.keys(v).length ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fixEmpty(x)])) : { M: {} })
  : v;
const local = { endpoint, region: 'local', credentials: { accessKeyId: 'x', secretAccessKey: 'x' } };

/** Runs the mailer over DynamoDB Local's stream until it is quiet, as Lambda would, with SES mocked. */
async function withMailer() {
  const env = await setup();
  const sent: Email[] = [];
  const mailer = createMailer({ ...env.deps, timeZone: 'Europe/London', from: 'shifts@example.org', send: async (m) => { sent.push(m); }, now: env.deps.now });
  const streams = new DynamoDBStreamsClient(local);
  const arn = (await new DynamoDBClient(local).send(new DescribeTableCommand({ TableName: env.deps.table }))).Table!.LatestStreamArn!;
  const iterators = new Map<string, string | undefined>();
  const drain = async () => {
    for (let quiet = false; !quiet;) {
      quiet = true;
      const { StreamDescription } = await streams.send(new DescribeStreamCommand({ StreamArn: arn }));
      for (const shard of StreamDescription!.Shards!) {
        if (!iterators.has(shard.ShardId!))
          iterators.set(shard.ShardId!, (await streams.send(new GetShardIteratorCommand({ StreamArn: arn, ShardId: shard.ShardId, ShardIteratorType: 'TRIM_HORIZON' }))).ShardIterator);
        const it = iterators.get(shard.ShardId!);
        if (!it) continue;
        const r = await streams.send(new GetRecordsCommand({ ShardIterator: it }));
        iterators.set(shard.ShardId!, r.NextShardIterator);
        if (r.Records?.length) { quiet = false; await mailer(r.Records.map((x) => ({ ...x, dynamodb: { NewImage: fixEmpty(x.dynamodb?.NewImage), OldImage: fixEmpty(x.dynamodb?.OldImage) } })) as StreamRecord[]); }
      }
    }
    return sent.splice(0);
  };
  return { ...env, drain };
}

const calendar = (m: Email) => {
  const part = m.raw.split(/--b-[\w-]+/).find((p) => p.includes('text/calendar'))!;
  const ics = Buffer.from(part.split('\r\n\r\n')[1].replace(/\s/g, ''), 'base64').toString();
  const cal = new ICAL.Component(ICAL.parse(ics));
  const ev = cal.getFirstSubcomponent('vevent')!;
  return {
    method: cal.getFirstPropertyValue('method'), uid: ev.getFirstPropertyValue('uid'), seq: ev.getFirstPropertyValue('sequence'),
    start: ev.getFirstPropertyValue('dtstart')!.toString(), description: String(ev.getFirstPropertyValue('description')),
    alarms: ev.getAllSubcomponents('valarm').length, contentType: part.match(/text\/calendar[^\r]*/)![0],
  };
};

test('sign-up, change, shift edit and cancel each send the right email', async () => {
  const { call, clock, drain } = await withMailer();
  const org = organiser();
  const s = Math.floor(clock.now / h) * h + 7 * 24 * h;
  const body = (start: number) => ({
    title: 'Saturday market', start: iso(start), end: iso(start + 4 * h),
    subs: [{ name: 'Kitchen', capacity: 2, start: iso(start), end: iso(start + 2 * h) }, { name: 'Front desk', capacity: 1, start: iso(start + 2 * h), end: iso(start + 4 * h) }],
  });
  const shift = (await call('POST', '/api/shifts', body(s), org)).data;
  const [kitchen, desk] = shift.subs.map((x: any) => x.id);
  const sam = socialVolunteer('sam');
  assert.equal((await call('PATCH', '/api/me', { invites: true }, sam)).data.invites, true);
  await drain();

  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [kitchen, desk] }, sam);
  const [first] = await drain();
  assert.equal(first.to, 'sam@example.com');
  const c1 = calendar(first);
  assert.deepEqual([c1.method, c1.seq, c1.start, c1.alarms], ['REQUEST', 0, iso(s).replace('.000', ''), 2]);
  assert.match(c1.contentType, /method=REQUEST/);
  assert.match(c1.description, /Kitchen .*\n- Front desk/);

  await call('PUT', `/api/shifts/${shift.id}/signup`, { subs: [desk] }, sam);
  const [changed] = await drain();
  const c2 = calendar(changed);
  assert.deepEqual([c2.method, c2.uid, c2.seq], ['REQUEST', c1.uid, 1]);
  assert.doesNotMatch(c2.description, /Kitchen/);
  assert.match(changed.subject, /^Updated:/);

  const moved = body(s + h);
  moved.subs = moved.subs.map((x, i) => ({ ...x, id: shift.subs[i].id }));
  assert.equal((await call('PUT', `/api/shifts/${shift.id}`, moved, org)).statusCode, 200);
  const edited = await drain();
  assert.equal(edited.length, 1);
  const c3 = calendar(edited[0]);
  assert.deepEqual([c3.method, c3.uid, c3.seq, c3.start], ['REQUEST', c1.uid, 2, iso(s + h).replace('.000', '')]);

  await call('DELETE', `/api/shifts/${shift.id}/signup`, undefined, sam);
  const [cancelled] = await drain();
  const c4 = calendar(cancelled);
  assert.deepEqual([c4.method, c4.uid, c4.seq], ['CANCEL', c1.uid, 3]);
});

test('no email without opt-in; signing up or removing others sends nothing to them', async () => {
  const { call, clock, drain, joinAs } = await withMailer();
  const org = organiser();
  const shift = (await call('POST', '/api/shifts', { title: 'Litter pick', start: iso(clock.now + 24 * h), end: iso(clock.now + 26 * h), capacity: 3 }, org)).data;
  await call('PUT', `/api/shifts/${shift.id}/signup`, {}, socialVolunteer('nope'));
  await call('PUT', `/api/shifts/${shift.id}/signup`, {}, await joinAs('Ada'));
  assert.deepEqual(await drain(), []);
});

test('opting in sends invites for existing sign-ups; organiser removal and shift deletion cancel them', async () => {
  const { call, clock, drain } = await withMailer();
  const org = organiser();
  const mk = async (title: string) => (await call('POST', '/api/shifts', { title, start: iso(clock.now + 24 * h), end: iso(clock.now + 26 * h), capacity: 3 }, org)).data;
  const a = await mk('A'), b = await mk('B');
  const sam = socialVolunteer('sam');
  for (const s of [a, b]) await call('PUT', `/api/shifts/${s.id}/signup`, {}, sam);
  await drain();
  await call('PATCH', '/api/me', { invites: true }, sam);
  assert.deepEqual((await drain()).map((m) => calendar(m).method), ['REQUEST', 'REQUEST']);
  await call('DELETE', `/api/shifts/${a.id}/signups/sam`, undefined, org);
  await call('DELETE', `/api/shifts/${b.id}`, undefined, org);
  assert.deepEqual((await drain()).map((m) => [m.subject.split(',')[0], calendar(m).method]), [['Cancelled: A', 'CANCEL'], ['Cancelled: B', 'CANCEL']]);
});

test('a volunteer without a verified email cannot opt in', async () => {
  const { call } = await withMailer();
  const res = await call('PATCH', '/api/me', { invites: true }, socialVolunteer('ms', { email_verified: undefined }));
  assert.equal(res.statusCode, 400);
});

test('a failing record stops the batch there and is reported, so earlier ones are not re-sent', async () => {
  const { deps } = await setup();
  const sent: string[] = [];
  const mailer = createMailer({
    ...deps, timeZone: 'Europe/London', from: 'shifts@example.org', now: () => 0,
    send: async (m) => { if (m.to === 'b@example.com') throw new Error('SES throttled'); sent.push(m.to); },
  });
  const removed = (n: number, email: string): StreamRecord => ({
    eventName: 'REMOVE',
    dynamodb: {
      SequenceNumber: String(n),
      OldImage: marshall({ pk: 'SHIFT#s', sk: `SIGNUP#v${n}`, uid: `u${n}`, seq: 0, email, title: 'T', start: iso(h), end: iso(2 * h) }),
    },
  });
  const failed = await mailer([removed(1, 'a@example.com'), removed(2, 'b@example.com'), removed(3, 'c@example.com')]);
  assert.equal(failed, '2');
  assert.deepEqual(sent, ['a@example.com']);
});

test('deleting data while a shift is under way sends no cancellation for it, but does for future ones', async () => {
  const { call, clock, drain } = await withMailer();
  const org = organiser();
  const start = Math.floor(clock.now / h) * h + 2 * h;
  const now = (await call('POST', '/api/shifts', { title: 'Now', start: iso(start), end: iso(start + 3 * h), capacity: 2 }, org)).data;
  const later = (await call('POST', '/api/shifts', { title: 'Later', start: iso(start + 48 * h), end: iso(start + 50 * h), capacity: 2 }, org)).data;
  const sam = socialVolunteer('sam');
  await call('PATCH', '/api/me', { invites: true }, sam);
  for (const s of [now, later]) await call('PUT', `/api/shifts/${s.id}/signup`, {}, sam);
  await drain();
  clock.now = start + h; // "Now" is under way
  assert.equal((await call('DELETE', '/api/me', undefined, sam)).statusCode, 200);
  assert.deepEqual((await drain()).map((m) => m.subject.split(',')[0]), ['Cancelled: Later']);
});

test('the From header carries the display name safely, and the invite names the same sender as organiser', () => {
  assert.equal(fromHeader('no-reply@shifts.example.org'), 'no-reply@shifts.example.org');
  const h = fromHeader('no-reply@shifts.example.org', 'Café "Volunteers", shifts');
  assert.match(h, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <no-reply@shifts\.example\.org>$/);
  assert.equal(Buffer.from(h.split('?')[3], 'base64').toString(), 'Café "Volunteers", shifts');
});

test('sent emails come from the sender with its name, and name it as organiser', async () => {
  const { deps } = await setup();
  const sent: Email[] = [];
  const mailer = createMailer({ ...deps, timeZone: 'Europe/London', from: 'no-reply@shifts.example.org', fromName: 'Example shifts', now: () => 0, send: async (m) => { sent.push(m); } });
  await mailer([{ eventName: 'REMOVE', dynamodb: { SequenceNumber: '1', OldImage: marshall({ pk: 'SHIFT#s', sk: 'SIGNUP#v', uid: 'u', seq: 0, email: 'a@example.com', title: 'T', start: iso(h), end: iso(2 * h) }) } }]);
  assert.equal(sent.length, 1);
  assert.match(sent[0].raw, /^From: =\?UTF-8\?B\?[^?]+\?= <no-reply@shifts\.example\.org>\r\n/);
  const ics = Buffer.from(sent[0].raw.split('method=CANCEL\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString();
  assert.match(ics, /ORGANIZER;CN="Example shifts":mailto:no-reply@shifts\.example\.org/);
});

test('opting out cancels future invites and removes the email from past sign-ups too, without mailing about them', async () => {
  const { call, clock, drain, deps } = await withMailer();
  const org = organiser();
  const start = Math.floor(clock.now / h) * h + 2 * h;
  const soon = (await call('POST', '/api/shifts', { title: 'Soon', start: iso(start), end: iso(start + h), capacity: 2 }, org)).data;
  const later = (await call('POST', '/api/shifts', { title: 'Later', start: iso(start + 48 * h), end: iso(start + 49 * h), capacity: 2 }, org)).data;
  const sam = socialVolunteer('sam');
  await call('PATCH', '/api/me', { invites: true }, sam);
  for (const s of [soon, later]) await call('PUT', `/api/shifts/${s.id}/signup`, {}, sam);
  await drain();
  clock.now = start + 2 * h; // "Soon" has ended
  await call('PATCH', '/api/me', { invites: false }, sam);
  assert.deepEqual((await drain()).map((m) => m.subject.split(',')[0]), ['Cancelled: Later']);
  const items = await queryAll(deps, { IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': 'VOL#sam' } });
  assert.equal(items.filter((i) => String(i.sk).startsWith('SIGNUP#')).length, 2);
  assert.ok(items.every((i) => !('email' in i)));
});
