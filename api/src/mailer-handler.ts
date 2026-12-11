import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import type { DynamoDBBatchResponse, DynamoDBStreamEvent } from 'aws-lambda';
import { makeDb } from './db.ts';
import { createMailer, type StreamRecord } from './mailer.ts';

const ses = new SESv2Client({});
const mailer = createMailer({
  db: makeDb(),
  table: process.env.TABLE_NAME!,
  timeZone: process.env.TIME_ZONE!,
  from: process.env.EMAIL_FROM!,
  organizer: process.env.ORGANIZER || undefined,
  organizerName: process.env.ORGANIZER_NAME || undefined,
  send: async ({ raw }) => { await ses.send(new SendEmailCommand({ Content: { Raw: { Data: Buffer.from(raw) } } })); },
  now: Date.now,
});

// Partial batch response: Lambda retries from the failed record. After the retries run out, the
// record goes to the on-failure queue instead of being dropped.
export const handler = async (event: DynamoDBStreamEvent): Promise<DynamoDBBatchResponse> => {
  const failed = await mailer(event.Records as StreamRecord[]);
  return { batchItemFailures: failed === undefined ? [] : [{ itemIdentifier: failed }] };
};
