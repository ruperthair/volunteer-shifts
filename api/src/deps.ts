import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export interface Claims {
  sub: string;
  name?: string;
  email?: string;
  email_verified?: boolean | string;
  'cognito:groups'?: string[];
  'cognito:username'?: string;
}

/** A social-login user, from the Cognito user pool. */
export interface CognitoUser {
  sub: string;
  name?: string;
  /** 'Google', 'Microsoft' or 'Apple'. */
  provider: string;
  created?: string;
  organiser: boolean;
}

export interface Deps {
  db: DynamoDBDocumentClient;
  table: string;
  verifyJwt: (token: string) => Promise<Claims>;
  deleteCognitoUser: (username: string) => Promise<void>;
  listCognitoUsers: () => Promise<CognitoUser[]>;
  config: { timeZone: string; providers: string[]; cognitoDomain: string; clientId: string };
  now: () => number;
}
