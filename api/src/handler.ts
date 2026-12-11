import { AdminDeleteUserCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import { createApp } from './app.ts';
import { makeDb } from './db.ts';
import type { Claims } from './deps.ts';

const env = process.env;
const verifier = CognitoJwtVerifier.create({ userPoolId: env.USER_POOL_ID!, clientId: env.CLIENT_ID!, tokenUse: 'id' });
const cognito = new CognitoIdentityProviderClient({});

const app = createApp({
  db: makeDb(),
  table: env.TABLE_NAME!,
  verifyJwt: async (t) => (await verifier.verify(t)) as unknown as Claims,
  deleteCognitoUser: async (Username) => { await cognito.send(new AdminDeleteUserCommand({ UserPoolId: env.USER_POOL_ID, Username })); },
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
