import { DeleteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { SESSION_COOKIE, type Caller } from './auth.ts';
import { queryAll, signupsOf } from './db.ts';
import type { Deps } from './deps.ts';
import { cleanName, HttpError, json, parseBody, type Req } from './http.ts';
import { cancelSignup } from './signups.ts';

export const DELETED_NAME = 'Deleted volunteer';

export const me = (c: Caller) => json(200, {
  id: c.volunteerId,
  name: c.name,
  isOrganiser: c.isOrganiser,
  social: c.social,
  canUseInvites: c.social && c.emailVerified,
  invites: c.invites,
});

export async function updateMe(deps: Deps, caller: Caller, req: Req) {
  const body = parseBody(req);
  const name = body.name === undefined ? caller.name : cleanName(body.name);
  let invites = caller.invites;
  if (body.invites !== undefined) {
    if (typeof body.invites !== 'boolean') throw new HttpError(400, 'invites must be true or false');
    if (body.invites && !(caller.social && caller.emailVerified))
      throw new HttpError(400, 'Calendar invites need a social login with a verified email');
    invites = body.invites;
  }
  const email = invites ? caller.email : undefined;
  // Update in place: an invite-link volunteer's record also holds how and when they joined.
  await deps.db.send(new UpdateCommand({
    TableName: deps.table,
    Key: { pk: `VOLUNTEER#${caller.volunteerId}`, sk: 'VOLUNTEER' },
    UpdateExpression: `SET #n = :n, social = :s, invites = :i${email ? ', email = :e' : ' REMOVE email'}`,
    ExpressionAttributeNames: { '#n': 'name' },
    ExpressionAttributeValues: { ':n': name, ':s': caller.social, ':i': invites, ...(email ? { ':e': email } : {}) },
  }));
  // Keep sign-ups in step: organisers see the name, and the mailer reacts to email being added or removed.
  if (name !== caller.name || invites !== caller.invites) {
    const now = new Date(deps.now()).toISOString();
    for (const s of await signupsOf(deps, caller.volunteerId)) {
      const future = s.end > now;
      await deps.db.send(new UpdateCommand({
        TableName: deps.table,
        Key: { pk: s.pk, sk: s.sk },
        ConditionExpression: 'attribute_exists(pk)',
        // Opting in copies the email onto future sign-ups; opting out removes it from all of them. Only future ones
        // bump seq, which makes the mailer send an invite or a cancellation.
        ...(invites !== caller.invites && invites && future
          ? { UpdateExpression: 'SET #n = :n, email = :e, seq = seq + :one', ExpressionAttributeValues: { ':n': name, ':e': email, ':one': 1 } }
          : invites !== caller.invites && !invites
            ? future
              ? { UpdateExpression: 'SET #n = :n, seq = seq + :one REMOVE email', ExpressionAttributeValues: { ':n': name, ':one': 1 } }
              : { UpdateExpression: 'SET #n = :n REMOVE email', ExpressionAttributeValues: { ':n': name } }
            : { UpdateExpression: 'SET #n = :n', ExpressionAttributeValues: { ':n': name } }),
        ExpressionAttributeNames: { '#n': 'name' },
      })).catch((e) => { if (e.name !== 'ConditionalCheckFailedException') throw e; });
    }
  }
  return me({ ...caller, name, invites });
}

export async function deleteMe(deps: Deps, caller: Caller) {
  const now = new Date(deps.now()).toISOString();
  for (const s of await signupsOf(deps, caller.volunteerId)) {
    if (s.start > now) {
      await cancelSignup(deps, s.shiftId, caller.volunteerId, { requireFuture: false });
    } else {
      await deps.db.send(new UpdateCommand({
        TableName: deps.table,
        Key: { pk: s.pk, sk: s.sk },
        UpdateExpression: 'SET #n = :n, deleted = :t REMOVE email',
        ConditionExpression: 'attribute_exists(pk)',
        ExpressionAttributeNames: { '#n': 'name' },
        ExpressionAttributeValues: { ':n': DELETED_NAME, ':t': true },
      })).catch((e) => { if (e.name !== 'ConditionalCheckFailedException') throw e; });
    }
  }
  const sessions = await queryAll(deps, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :p AND begins_with(gsi1sk, :s)',
    ExpressionAttributeValues: { ':p': `VOL#${caller.volunteerId}`, ':s': 'SESSION#' },
  });
  for (const s of sessions) await deps.db.send(new DeleteCommand({ TableName: deps.table, Key: { pk: s.pk, sk: s.sk } }));
  await deps.db.send(new DeleteCommand({ TableName: deps.table, Key: { pk: `VOLUNTEER#${caller.volunteerId}`, sk: 'VOLUNTEER' } }));
  if (caller.social && caller.username) await deps.deleteCognitoUser(caller.username);
  return json(200, { ok: true }, [`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`]);
}
