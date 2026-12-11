import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb';
import type { Deps } from './deps.ts';

export const makeDb = (endpoint?: string) =>
  DynamoDBDocumentClient.from(
    new DynamoDBClient(endpoint ? { endpoint, region: 'local', credentials: { accessKeyId: 'x', secretAccessKey: 'x' } } : {}),
    { marshallOptions: { removeUndefinedValues: true } },
  );

/** Runs a query to the end, following pagination. */
export async function queryAll(deps: Pick<Deps, 'db' | 'table'>, input: Omit<QueryCommandInput, 'TableName'>) {
  const items: Record<string, any>[] = [];
  let ExclusiveStartKey: Record<string, any> | undefined;
  do {
    const r = await deps.db.send(new QueryCommand({ ...input, TableName: deps.table, ExclusiveStartKey }));
    items.push(...(r.Items ?? []));
    ExclusiveStartKey = r.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

/** A volunteer's sign-ups, soonest first. */
export const signupsOf = (deps: Deps, volunteerId: string) =>
  queryAll(deps, {
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :p AND begins_with(gsi1sk, :s)',
    ExpressionAttributeValues: { ':p': `VOL#${volunteerId}`, ':s': 'SIGNUP#' },
  });
