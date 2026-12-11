import type { AttributeValue } from '@aws-sdk/client-dynamodb';
import { GetCommand, UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import { randomUUID } from 'node:crypto';
import { queryAll } from './db.ts';
import { buildIcs, describe, type Invite } from './ics.ts';
import type { Shift } from './shifts.ts';
import { formatLocal } from './time.ts';

export interface StreamRecord {
  eventName?: string;
  dynamodb?: { SequenceNumber?: string; NewImage?: Record<string, AttributeValue>; OldImage?: Record<string, AttributeValue> };
}
export interface Email { to: string; subject: string; raw: string }
export interface MailerDeps {
  db: DynamoDBDocumentClient;
  table: string;
  timeZone: string;
  /** Sends the emails and is the invites' organiser, so calendar replies go here too. */
  from: string;
  /** Shown instead of the address, in the inbox and in calendars. */
  fromName?: string;
  send: (mail: Email) => Promise<void>;
  now: () => number;
}

const image = (i?: Record<string, AttributeValue>) => (i ? unmarshall(i) : undefined) as Record<string, any> | undefined;

// What a volunteer sees in their calendar; capacities and counters are not part of it.
const details = (s: Record<string, any>) =>
  JSON.stringify([s.title, s.description, s.start, s.end, s.subs?.map((x: any) => [x.id, x.name, x.start, x.end])]);

/** A calendar email: a text part and the iCalendar part that mail clients turn into an invite. */
/** A From header: the name as an RFC 2047 encoded word, so any characters are safe. */
export const fromHeader = (address: string, name?: string) =>
  name ? `=?UTF-8?B?${Buffer.from(name).toString('base64')}?= <${address}>` : address;

export function mime(from: string, inv: Invite, subject: string) {
  const b = `b-${randomUUID()}`;
  const ics = buildIcs(inv);
  const text = `${subject}\n\n${describe(inv)}\n\nThis invite updates itself when the shift or your sign-up changes.\n`;
  const b64 = (s: string) => Buffer.from(s).toString('base64').replace(/.{76}/g, '$&\r\n');
  return [
    `From: ${from}`, `To: ${inv.attendee}`, `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`, 'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${b}"`, '',
    `--${b}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text),
    `--${b}`, `Content-Type: text/calendar; charset=UTF-8; method=${inv.method}`, 'Content-Transfer-Encoding: base64', '', b64(ics),
    `--${b}--`, '',
  ].join('\r\n');
}

/**
 * Handles records in order. On a failure it stops and returns that record's sequence number, so Lambda retries
 * from there (partial batch response) instead of re-sending the records already done.
 */
export const createMailer = (deps: MailerDeps) => async (records: StreamRecord[]): Promise<string | undefined> => {
  for (const r of records) {
    try {
      const before = image(r.dynamodb?.OldImage);
      const after = image(r.dynamodb?.NewImage);
      const item = after ?? before!;
      if (item.sk === 'SHIFT' && before && after && details(before) !== details(after)) await fanOut(deps, after as Shift);
      else if (String(item.sk).startsWith('SIGNUP#')) await mailSignup(deps, before, after);
    } catch (e) {
      console.error('mailer record failed', r.dynamodb?.SequenceNumber, e);
      return r.dynamodb?.SequenceNumber ?? '';
    }
  }
};

/** A shift's details changed: copy them to its sign-ups and bump their SEQUENCE, which sends each opted-in volunteer an update. */
async function fanOut(deps: MailerDeps, shift: Shift) {
  const signups = await queryAll(deps, {
    KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)',
    ExpressionAttributeValues: { ':p': `SHIFT#${shift.id}`, ':s': 'SIGNUP#' },
  });
  for (const s of signups) {
    await deps.db.send(new UpdateCommand({
      TableName: deps.table,
      Key: { pk: s.pk, sk: s.sk },
      UpdateExpression: 'SET #t = :t, #s = :s, #e = :e, gsi1sk = :g, seq = seq + :one',
      ConditionExpression: 'attribute_exists(pk)',
      ExpressionAttributeNames: { '#t': 'title', '#s': 'start', '#e': 'end' },
      ExpressionAttributeValues: { ':t': shift.title, ':s': shift.start, ':e': shift.end, ':g': `SIGNUP#${shift.start}#${shift.id}`, ':one': 1 },
    })).catch((e) => { if (e.name !== 'ConditionalCheckFailedException') throw e; });
  }
}

async function mailSignup(deps: MailerDeps, before?: Record<string, any>, after?: Record<string, any>) {
  const s = (after ?? before)!;
  if (Date.parse(s.end) <= deps.now()) return; // nothing to tell a calendar about a finished shift
  if (after?.deleted) return; // anonymised by "delete my data" while under way: the place stays taken, so no cancellation
  const base = { uid: s.uid, timeZone: deps.timeZone, organizer: deps.from, organizerName: deps.fromName, stamp: new Date(deps.now()).toISOString() };
  const when = (iso: string) => formatLocal(iso, deps.timeZone);

  if (after?.email && (!before?.email || before.seq !== after.seq)) {
    const shift = (await deps.db.send(new GetCommand({ TableName: deps.table, Key: { pk: after.pk, sk: 'SHIFT' }, ConsistentRead: true }))).Item as Shift | undefined;
    if (!shift) return;
    const inv: Invite = {
      ...base, method: 'REQUEST', sequence: after.seq, attendee: after.email,
      start: shift.start, end: shift.end, title: shift.title, description: shift.description,
      subs: shift.subs.filter((x) => after.subs.includes(x.id)),
    };
    const subject = `${before?.email ? 'Updated' : 'Shift'}: ${shift.title}, ${when(shift.start)}`;
    await deps.send({ to: after.email, subject, raw: mime(fromHeader(deps.from, deps.fromName), inv, subject) });
  } else if (before?.email && !after?.email) {
    const inv: Invite = {
      ...base, method: 'CANCEL', sequence: after ? after.seq : before.seq + 1, attendee: before.email,
      start: before.start, end: before.end, title: before.title, subs: [],
    };
    const subject = `Cancelled: ${before.title}, ${when(before.start)}`;
    await deps.send({ to: before.email, subject, raw: mime(fromHeader(deps.from, deps.fromName), inv, subject) });
  }
}
