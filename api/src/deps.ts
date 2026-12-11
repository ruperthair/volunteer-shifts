import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export interface Claims {
  sub: string;
  name?: string;
  email?: string;
  email_verified?: boolean | string;
  'cognito:groups'?: string[];
  'cognito:username'?: string;
}

export interface Deps {
  db: DynamoDBDocumentClient;
  table: string;
  verifyJwt: (token: string) => Promise<Claims>;
  deleteCognitoUser: (username: string) => Promise<void>;
  config: { timeZone: string; providers: string[]; cognitoDomain: string; clientId: string };
  now: () => number;
}
