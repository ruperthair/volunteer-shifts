import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
import { SESSION_COOKIE } from './auth.ts';
import { queryAll } from './db.ts';
import type { Deps } from './deps.ts';
import { cleanName, HttpError, json, parseBody, type Req } from './http.ts';
import { hashToken, newToken } from './tokens.ts';

const SESSION_DAYS = 90;

export async function createInvite(deps: Deps, req: Req) {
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
  const item = { id, createdAt, expiresAt: expiry, revoked: false };
  await deps.db.send(new PutCommand({
    TableName: deps.table,
    Item: { pk: `INVITE#${id}`, sk: 'INVITE', gsi1pk: 'INVITES', gsi1sk: createdAt, ...item },
  }));
  return json(201, { ...item, token });
}

export async function listInvites(deps: Deps) {
  const items = await queryAll(deps, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :p',
    ExpressionAttributeValues: { ':p': 'INVITES' },
    ScanIndexForward: false,
  });
  return json(200, items.map(({ id, createdAt, expiresAt, revoked }) => ({ id, createdAt, expiresAt, revoked })));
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
  await deps.db.send(new PutCommand({
    TableName: deps.table,
    Item: { pk: `VOLUNTEER#${volunteerId}`, sk: 'VOLUNTEER', name, social: false },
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
