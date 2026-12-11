import { CreateTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createApp } from '../src/app.ts';
import { makeDb } from '../src/db.ts';
import type { Claims, Deps, CognitoUser } from '../src/deps.ts';
import type { Req } from '../src/http.ts';

export const endpoint = process.env.DDB_ENDPOINT ?? 'http://localhost:8000';
const POOL = 'us-east-1_TestPool';
const CLIENT = 'test-client';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const verifier = CognitoJwtVerifier.create({ userPoolId: POOL, clientId: CLIENT, tokenUse: 'id' });
verifier.cacheJwks({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' } as any] });

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A Cognito-style ID token signed with the test key. */
export function idToken(claims: Partial<Claims> & { sub: string }, { expired = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: `https://cognito-idp.us-east-1.amazonaws.com/${POOL}`, aud: CLIENT, token_use: 'id',
    iat: now - 60, auth_time: now - 60, exp: expired ? now - 30 : now + 3600, 'cognito:username': `google_${claims.sub}`, ...claims,
  };
  const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }) + '.' + b64(payload);
  return head + '.' + createSign('RSA-SHA256').update(head).sign(privateKey).toString('base64url');
}

export const organiser = (sub = 'org-1') => idToken({ sub, name: 'Olive Organiser', 'cognito:groups': ['organisers'] });
export const socialVolunteer = (sub = 'vol-1', extra: Partial<Claims> = {}) =>
  idToken({ sub, name: 'Sam Social', email: `${sub}@example.com`, email_verified: true, ...extra });

export async function setup(opts: { now?: number } = {}) {
  const table = `t-${randomUUID()}`;
  await new DynamoDBClient({ endpoint, region: 'local', credentials: { accessKeyId: 'x', secretAccessKey: 'x' } }).send(new CreateTableCommand({
    TableName: table,
    BillingMode: 'PAY_PER_REQUEST',
    StreamSpecification: { StreamEnabled: true, StreamViewType: 'NEW_AND_OLD_IMAGES' },
    AttributeDefinitions: ['pk', 'sk', 'gsi1pk', 'gsi1sk'].map((n) => ({ AttributeName: n, AttributeType: 'S' })),
    KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }],
    GlobalSecondaryIndexes: [{
      IndexName: 'gsi1',
      KeySchema: [{ AttributeName: 'gsi1pk', KeyType: 'HASH' }, { AttributeName: 'gsi1sk', KeyType: 'RANGE' }],
      Projection: { ProjectionType: 'ALL' },
    }],
  }));
  const clock = { now: opts.now ?? Date.now() };
  const deletedUsers: string[] = [];
  /** The fake user pool: tests add social users here. */
  const cognitoUsers: CognitoUser[] = [];
  const deps: Deps = {
    db: makeDb(endpoint),
    table,
    verifyJwt: async (t) => (await verifier.verify(t)) as unknown as Claims,
    deleteCognitoUser: async (u) => { deletedUsers.push(u); },
    listCognitoUsers: async () => cognitoUsers,
    config: { timeZone: 'Europe/London', providers: ['google'], cognitoDomain: 'auth.example.com', clientId: CLIENT },
    now: () => clock.now,
  };
  const app = createApp(deps);
  /** Calls the API. `as` is an ID token, or `cookie:<value>` for a session cookie. */
  const call = async (method: string, path: string, body?: unknown, as?: string) => {
    const req: Req = { method, path, headers: {}, cookies: [], body: body === undefined ? undefined : JSON.stringify(body) };
    if (as?.startsWith('cookie:')) req.cookies.push(`vs_session=${as.slice(7)}`);
    else if (as) req.headers.authorization = `Bearer ${as}`;
    const res = await app(req);
    return { ...res, data: res.body ? JSON.parse(res.body) : undefined };
  };
  /** Joins through a fresh invite link and returns the session cookie value. */
  const joinAs = async (name: string) => {
    const inv = await call('POST', '/api/invites', {}, organiser());
    const res = await call('POST', '/api/join', { token: inv.data.token, name });
    return 'cookie:' + res.cookies![0].split(';')[0].split('=')[1];
  };
  return { deps, call, joinAs, clock, deletedUsers, cognitoUsers };
}
