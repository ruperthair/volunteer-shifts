import { AdminDeleteUserCommand, CognitoIdentityProviderClient, paginateListUsers, paginateListUsersInGroup } from '@aws-sdk/client-cognito-identity-provider';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { createApp } from './app.ts';
import { makeDb } from './db.ts';
import type { Claims, CognitoUser } from './deps.ts';

const env = process.env;
const verifier = CognitoJwtVerifier.create({ userPoolId: env.USER_POOL_ID!, clientId: env.CLIENT_ID!, tokenUse: 'id' });
const cognito = new CognitoIdentityProviderClient({});

const PROVIDER_NAMES: Record<string, string> = { Google: 'Google', Microsoft: 'Microsoft', SignInWithApple: 'Apple' };

/** Every user in the pool, with their sign-in provider and whether they're an organiser. */
async function listCognitoUsers(): Promise<CognitoUser[]> {
  const UserPoolId = env.USER_POOL_ID!;
  const organisers = new Set<string>();
  for await (const page of paginateListUsersInGroup({ client: cognito }, { UserPoolId, GroupName: 'organisers' }))
    for (const u of page.Users ?? []) organisers.add(u.Username!);
  const users: CognitoUser[] = [];
  for await (const page of paginateListUsers({ client: cognito }, { UserPoolId })) {
    for (const u of page.Users ?? []) {
      const attr = (n: string) => u.Attributes?.find((a) => a.Name === n)?.Value;
      let provider = 'Social login';
      try { provider = PROVIDER_NAMES[JSON.parse(attr('identities') ?? '[]')[0]?.providerName] ?? provider; } catch {}
      users.push({ sub: attr('sub')!, name: attr('name'), provider, created: u.UserCreateDate?.toISOString(), organiser: organisers.has(u.Username!) });
    }
  }
  return users;
}

const app = createApp({
  db: makeDb(),
  table: env.TABLE_NAME!,
  verifyJwt: async (t) => (await verifier.verify(t)) as unknown as Claims,
  deleteCognitoUser: async (Username) => { await cognito.send(new AdminDeleteUserCommand({ UserPoolId: env.USER_POOL_ID, Username })); },
  listCognitoUsers,
  config: {
    timeZone: env.TIME_ZONE!,
    providers: (env.PROVIDERS ?? '').split(',').filter(Boolean),
    cognitoDomain: env.COGNITO_DOMAIN!,
    clientId: env.CLIENT_ID!,
  },
  now: Date.now,
});

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  const body = event.body && event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString() : event.body;
  return app({
    method: event.requestContext.http.method,
    path: event.rawPath,
    headers: event.headers,
    cookies: event.cookies ?? [],
    body,
  });
};
