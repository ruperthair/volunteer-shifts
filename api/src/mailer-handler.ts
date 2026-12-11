import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import type { DynamoDBStreamEvent } from 'aws-lambda';
import { makeDb } from './db.ts';
import { createMailer, type StreamRecord } from './mailer.ts';

const ses = new SESv2Client({});
const mailer = createMailer({
  db: makeDb(),
  table: process.env.TABLE_NAME!,
  timeZone: process.env.TIME_ZONE!,
  from: process.env.EMAIL_FROM!,
  send: async ({ raw }) => { await ses.send(new SendEmailCommand({ Content: { Raw: { Data: Buffer.from(raw) } } })); },
  now: Date.now,
});

// Throwing makes Lambda retry the batch; calendars ignore repeats with the same UID and SEQUENCE.
export const handler = (event: DynamoDBStreamEvent) => mailer(event.Records as StreamRecord[]);
