import { BatchGetCommand, type BatchGetCommandOutput, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { queryAll } from './db.ts';
import type { Deps } from './deps.ts';
import { json } from './http.ts';

export interface Person {
  id: string;
  name: string;
  /** 'Google', 'Microsoft', 'Apple', or 'Invite link'. */
  joinedWith: string;
  /** The invite link used, if known. */
  inviteId?: string;
  joinedAt?: string;
  isOrganiser: boolean;
  upcoming: number;
}

/** Volunteer records by id, for display names changed in the app. */
async function records(deps: Deps, ids: string[]) {
  const found = new Map<string, Record<string, any>>();
  for (let i = 0; i < ids.length; i += 100) {
    let keys: Record<string, unknown>[] | undefined = ids.slice(i, i + 100).map((id) => ({ pk: `VOLUNTEER#${id}`, sk: 'VOLUNTEER' }));
    while (keys?.length) {
      const r: BatchGetCommandOutput = await deps.db.send(new BatchGetCommand({ RequestItems: { [deps.table]: { Keys: keys } } }));
      for (const v of r.Responses?.[deps.table] ?? []) found.set(String(v.pk).slice('VOLUNTEER#'.length), v);
      keys = r.UnprocessedKeys?.[deps.table]?.Keys;
    }
  }
  return found;
}

/** Sign-ups for shifts that haven't started yet. */
const upcomingCount = async (deps: Deps, id: string) =>
  (await deps.db.send(new QueryCommand({
    TableName: deps.table,
    IndexName: 'gsi1',
    KeyConditionExpression: 'gsi1pk = :p AND gsi1sk BETWEEN :from AND :to',
    ExpressionAttributeValues: { ':p': `VOL#${id}`, ':from': `SIGNUP#${new Date(deps.now()).toISOString()}`, ':to': 'SIGNUP#￿' },
    Select: 'COUNT',
  }))).Count ?? 0;

/** Everyone: social-login users from Cognito (organisers included) and invite-link volunteers from the table. */
export async function listVolunteers(deps: Deps) {
  const [social, linked] = await Promise.all([
    deps.listCognitoUsers(),
    queryAll(deps, { IndexName: 'gsi1', KeyConditionExpression: 'gsi1pk = :p', ExpressionAttributeValues: { ':p': 'VOLUNTEERS' } }),
  ]);
  const recs = await records(deps, social.map((u) => u.sub));
  const people: Omit<Person, 'upcoming'>[] = [
    ...social.map((u) => ({
      id: u.sub,
      name: recs.get(u.sub)?.name ?? u.name ?? 'Volunteer',
      joinedWith: u.provider,
      joinedAt: u.created,
      isOrganiser: u.organiser,
    })),
    ...linked.map((v) => ({
      id: String(v.pk).slice('VOLUNTEER#'.length),
      name: v.name,
      joinedWith: 'Invite link',
      inviteId: v.inviteId,
      joinedAt: v.joinedAt,
      isOrganiser: false,
    })),
  ];
  // A handful of small count queries at a time; fine for a volunteer group's size.
  const out: Person[] = [];
  for (let i = 0; i < people.length; i += 10) {
    const batch = people.slice(i, i + 10);
    const counts = await Promise.all(batch.map((p) => upcomingCount(deps, p.id)));
    batch.forEach((p, j) => out.push({ ...p, upcoming: counts[j] }));
  }
  out.sort((a, b) => Number(b.isOrganiser) - Number(a.isOrganiser) || a.name.localeCompare(b.name));
  return json(200, out);
}
