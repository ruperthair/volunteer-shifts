import { BatchGetCommand, type BatchGetCommandOutput, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Caller } from './auth.ts';
import { randomUUID } from 'node:crypto';
import { SESSION_COOKIE } from './auth.ts';
import { queryAll } from './db.ts';
import type { Deps } from './deps.ts';
import { cleanName, HttpError, json, parseBody, type Req } from './http.ts';
import { DELETED_NAME } from './me.ts';
import { hashToken, newToken } from './tokens.ts';

const SESSION_DAYS = 90;

export async function createInvite(deps: Deps, caller: Caller, req: Req) {
  const { expiresAt } = parseBody(req);
  let expiry: string | undefined;
  if (expiresAt != null) {
    const d = new Date(String(expiresAt));
    if (isNaN(d.getTime()) || d.getTime() <= deps.now()) throw new HttpError(400, 'Expiry must be a future date');
    expiry = d.toISOString();
  }
  const token = newToken();
  const id = hashToken(token);
  const createdAt = new Date(deps.now()).toISOString();
  // The list looks up the creator's current name, so make sure they have a volunteer record to look up.
  await deps.db.send(new UpdateCommand({
    TableName: deps.table,
    Key: { pk: `VOLUNTEER#${caller.volunteerId}`, sk: 'VOLUNTEER' },
    UpdateExpression: 'SET #n = if_not_exists(#n, :n), social = if_not_exists(social, :s)',
    ExpressionAttributeNames: { '#n': 'name' },
    ExpressionAttributeValues: { ':n': caller.name, ':s': caller.social },
  }));
  const item = { id, createdAt, expiresAt: expiry, revoked: false, createdBy: caller.volunteerId };
  await deps.db.send(new PutCommand({
    TableName: deps.table,
    Item: { pk: `INVITE#${id}`, sk: 'INVITE', gsi1pk: 'INVITES', gsi1sk: createdAt, ...item },
  }));
  const { createdBy, ...shown } = item;
  return json(201, { ...shown, createdByName: caller.name, token });
}

/** Current display names for these volunteer ids; a deleted volunteer has no record and gets DELETED_NAME. */
async function namesOf(deps: Deps, ids: string[]) {
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = ids.slice(i, i + 100).map((id) => ({ pk: `VOLUNTEER#${id}`, sk: 'VOLUNTEER' }));
    while (keys?.length) {
      const r: BatchGetCommandOutput = await deps.db.send(new BatchGetCommand({ RequestItems: { [deps.table]: { Keys: keys, ProjectionExpression: 'pk, #n', ExpressionAttributeNames: { '#n': 'name' } } } }));
      for (const v of r.Responses?.[deps.table] ?? []) names.set(String(v.pk).slice('VOLUNTEER#'.length), v.name);
      keys = r.UnprocessedKeys?.[deps.table]?.Keys;
    }
  }
  return (id: string) => names.get(id) ?? DELETED_NAME;
}

export async function listInvites(deps: Deps) {
  const items = await queryAll(deps, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :p',
    ExpressionAttributeValues: { ':p': 'INVITES' },
    ScanIndexForward: false,
  });
  const nameOf = await namesOf(deps, [...new Set(items.map((i) => i.createdBy).filter(Boolean))]);
  return json(200, items.map(({ id, createdAt, expiresAt, revoked, createdBy }) =>
    ({ id, createdAt, expiresAt, revoked, createdByName: createdBy ? nameOf(createdBy) : null })));
}

export async function revokeInvite(deps: Deps, id: string) {
  await deps.db.send(new UpdateCommand({
    TableName: deps.table,
    Key: { pk: `INVITE#${id}`, sk: 'INVITE' },
    UpdateExpression: 'SET revoked = :t',
    ConditionExpression: 'attribute_exists(pk)',
    ExpressionAttributeValues: { ':t': true },
  })).catch((e) => {
    throw e.name === 'ConditionalCheckFailedException' ? new HttpError(404, 'No such invite link') : e;
  });
  return json(200, { ok: true });
}

export async function join(deps: Deps, req: Req) {
  const body = parseBody(req);
  const token = typeof body.token === 'string' ? body.token : '';
  const name = cleanName(body.name);
  const invite = token
    ? (await deps.db.send(new GetCommand({ TableName: deps.table, Key: { pk: `INVITE#${hashToken(token)}`, sk: 'INVITE' } }))).Item
    : undefined;
  if (!invite || invite.revoked || (invite.expiresAt && Date.parse(invite.expiresAt) <= deps.now()))
    throw new HttpError(403, 'This invite link is not valid. Ask an organiser for a new one.');

  const volunteerId = randomUUID();
  const joinedAt = new Date(deps.now()).toISOString();
  await deps.db.send(new PutCommand({
    TableName: deps.table,
    Item: {
      pk: `VOLUNTEER#${volunteerId}`, sk: 'VOLUNTEER', name, social: false,
      gsi1pk: 'VOLUNTEERS', gsi1sk: joinedAt, joinedAt, inviteId: invite.id,
    },
  }));
  const session = newToken();
  const hash = hashToken(session);
  const expiresAt = deps.now() + SESSION_DAYS * 86400_000;
  await deps.db.send(new PutCommand({
    TableName: deps.table,
    Item: {
      pk: `SESSION#${hash}`, sk: 'SESSION', gsi1pk: `VOL#${volunteerId}`, gsi1sk: `SESSION#${hash}`,
      volunteerId, expiresAt, ttl: Math.floor(expiresAt / 1000),
    },
  }));
  const cookie = `${SESSION_COOKIE}=${session}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
  return json(200, { id: volunteerId, name }, [cookie]);
}
