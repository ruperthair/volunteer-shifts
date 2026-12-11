import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { Deps } from './deps.ts';
import { getCookie, type Req } from './http.ts';
import { hashToken } from './tokens.ts';

export const SESSION_COOKIE = 'vs_session';

export interface Caller {
  volunteerId: string;
  name: string;
  isOrganiser: boolean;
  social: boolean;
  username?: string;
  email?: string;
  emailVerified: boolean;
  invites: boolean;
}

const get = async (deps: Deps, pk: string, sk: string) =>
  (await deps.db.send(new GetCommand({ TableName: deps.table, Key: { pk, sk } }))).Item;

/** Turns a Cognito ID token or a `vs_session` cookie into the caller, or null. */
export async function authenticate(deps: Deps, req: Req): Promise<Caller | null> {
  const bearer = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (bearer) {
    const claims = await deps.verifyJwt(bearer).catch(() => null);
    if (!claims) return null;
    const vol = await get(deps, `VOLUNTEER#${claims.sub}`, 'VOLUNTEER');
    const verified = claims.email_verified === true || claims.email_verified === 'true';
    return {
      volunteerId: claims.sub,
      name: vol?.name ?? claims.name ?? 'Volunteer',
      isOrganiser: claims['cognito:groups']?.includes('organisers') ?? false,
      social: true,
      username: claims['cognito:username'],
      email: verified ? claims.email : undefined,
      emailVerified: verified && !!claims.email,
      invites: vol?.invites === true,
    };
  }
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const session = await get(deps, `SESSION#${hashToken(token)}`, 'SESSION');
  if (!session || session.expiresAt <= deps.now()) return null;
  const vol = await get(deps, `VOLUNTEER#${session.volunteerId}`, 'VOLUNTEER');
  if (!vol) return null;
  if (!vol.gsi1pk) {
    // Joined before the volunteer list existed: add them to it, with an unknown join date.
    await deps.db.send(new UpdateCommand({
      TableName: deps.table,
      Key: { pk: vol.pk, sk: 'VOLUNTEER' },
      UpdateExpression: 'SET gsi1pk = :p, gsi1sk = :s',
      ConditionExpression: 'attribute_exists(pk)',
      ExpressionAttributeValues: { ':p': 'VOLUNTEERS', ':s': '-' },
    })).catch(() => {}); // best effort; it's retried on the next request
  }
  return { volunteerId: session.volunteerId, name: vol.name, isOrganiser: false, social: false, emailVerified: false, invites: false };
}
