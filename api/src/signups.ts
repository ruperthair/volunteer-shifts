import { randomUUID } from 'node:crypto';
import { DeleteCommand, GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { Caller } from './auth.ts';
import type { Deps } from './deps.ts';
import { HttpError, json, parseBody, type Req } from './http.ts';
import { getShift, type Shift, type Sub } from './shifts.ts';

/** Throws if any two picked sub-options overlap. A sub-option without times lasts the whole shift. */
/** Only sub-options with their own times can clash; one without times never does. */
export function checkOverlap(_shift: Shift, picks: Sub[]) {
  const timed = picks.filter((s) => s.start && s.end);
  for (let i = 0; i < timed.length; i++)
    for (let j = i + 1; j < timed.length; j++) {
      const a = timed[i], b = timed[j];
      if (a.start! < b.end! && b.start! < a.end!) throw new HttpError(400, `"${a.name}" and "${b.name}" overlap`);
    }
}

const WHOLE = 'whole';
const key = (shiftId: string, volunteerId: string) => ({ pk: `SHIFT#${shiftId}`, sk: `SIGNUP#${volunteerId}` });

/** Counter update on the shift item. Without sub-options, `added`/`removed` hold one placeholder for the whole shift. */
function counterUpdate(deps: Deps, shift: Shift, added: string[], removed: string[], requireFuture: boolean) {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = { ':d': added.length - removed.length };
  const set = ['taken = taken + :d'];
  const cond = ['attribute_exists(pk)'];
  if (requireFuture) {
    names['#start'] = 'start';
    values[':now'] = new Date(deps.now()).toISOString();
    cond.push('#start > :now');
  }
  if (!shift.subs.length) {
    // The shift must still have no sub-options: a sign-up read before an organiser added some can't land without picks.
    values[':zero'] = 0;
    cond.push('size(subs) = :zero');
    if (added.length) { names['#cap'] = 'capacity'; cond.push('taken < #cap'); }
  } else if (added.length || removed.length) {
    values[':one'] = 1;
    added.forEach((id, i) => {
      names[`#a${i}`] = id;
      set.push(`subTaken.#a${i} = subTaken.#a${i} + :one`);
      cond.push(`subTaken.#a${i} < subCap.#a${i}`);
    });
    removed.forEach((id, i) => {
      names[`#r${i}`] = id;
      set.push(`subTaken.#r${i} = subTaken.#r${i} - :one`);
    });
  }
  return {
    Update: {
      TableName: deps.table,
      Key: { pk: `SHIFT#${shift.id}`, sk: 'SHIFT' },
      UpdateExpression: `SET ${set.join(', ')}`,
      ConditionExpression: cond.join(' AND '),
      ...(Object.keys(names).length && { ExpressionAttributeNames: names }),
      ExpressionAttributeValues: values,
    },
  };
}

/** Explains why a sign-up transaction was refused, from a fresh read of the shift. */
async function whyRefused(deps: Deps, before: Shift, added: string[]): Promise<HttpError> {
  const shift = await getShift(deps, before.id);
  if (!shift) return new HttpError(404, 'This shift no longer exists');
  if (shift.start <= new Date(deps.now()).toISOString()) return new HttpError(409, 'This shift has already started');
  const layout = (s: Shift) => s.subs.map((x) => x.id).join();
  if (layout(shift) !== layout(before) && (!!shift.subs.length !== !!before.subs.length || added.some((id) => !shift.subCap[id])))
    return new HttpError(409, 'The options for this shift just changed. Please check them and try again.');
  const full = shift.subs.find((s) => added.includes(s.id) && shift.subTaken[s.id] >= shift.subCap[s.id]);
  if (full) return new HttpError(409, `Sorry, "${full.name}" is full`);
  return new HttpError(409, 'Sorry, this shift is full');
}

/** Signs up, or changes the picked sub-options of an existing sign-up. */
export async function signUp(deps: Deps, caller: Caller, shiftId: string, req: Req) {
  const body = parseBody(req);
  const shift = await getShift(deps, shiftId);
  if (!shift) throw new HttpError(404, 'No such shift');
  if (shift.start <= new Date(deps.now()).toISOString()) throw new HttpError(409, 'This shift has already started');
  const ids = Array.isArray(body.subs) ? [...new Set(body.subs.map(String))] : [];
  const picks = ids.map((id) => shift.subs.find((s) => s.id === id) ?? (() => { throw new HttpError(400, 'Unknown sub-option'); })());
  if (shift.subs.length && !picks.length) throw new HttpError(400, 'Pick at least one sub-option');
  checkOverlap(shift, picks);

  const existing = (await deps.db.send(new GetCommand({ TableName: deps.table, Key: key(shiftId, caller.volunteerId), ConsistentRead: true }))).Item;
  const before: string[] = existing?.subs ?? [];
  const added = shift.subs.length ? ids.filter((id) => !before.includes(id)) : existing ? [] : [WHOLE];
  const removed = before.filter((id) => !ids.includes(id));
  if (existing && !added.length && !removed.length) return json(200, { subs: before });

  const signupWrite = existing
    ? {
        Update: {
          TableName: deps.table, Key: key(shiftId, caller.volunteerId),
          UpdateExpression: 'SET subs = :subs, seq = seq + :one',
          ConditionExpression: 'seq = :seq',
          ExpressionAttributeValues: { ':subs': ids, ':one': 1, ':seq': existing.seq },
        },
      }
    : {
        Put: {
          TableName: deps.table,
          Item: {
            ...key(shiftId, caller.volunteerId), gsi1pk: `VOL#${caller.volunteerId}`, gsi1sk: `SIGNUP#${shift.start}#${shiftId}`,
            shiftId, volunteerId: caller.volunteerId, name: caller.name, subs: ids, seq: 0, uid: `${randomUUID()}@volunteer-shifts`,
            title: shift.title, start: shift.start, end: shift.end, ...(caller.invites && caller.email && { email: caller.email }),
          },
          ConditionExpression: 'attribute_not_exists(pk)',
        },
      };
  try {
    await deps.db.send(new TransactWriteCommand({ TransactItems: [signupWrite, counterUpdate(deps, shift, added, removed, true)] }));
  } catch (e: any) {
    if (e.name !== 'TransactionCanceledException') throw e;
    if (e.CancellationReasons?.[0]?.Code === 'ConditionalCheckFailed') throw new HttpError(409, 'Your sign-up changed at the same time. Please try again.');
    throw await whyRefused(deps, shift, shift.subs.length ? added : []);
  }
  return json(existing ? 200 : 201, { subs: ids });
}

/** Removes a sign-up and frees its places. */
export async function cancelSignup(deps: Deps, shiftId: string, volunteerId: string, { requireFuture }: { requireFuture: boolean }) {
  for (let attempt = 0; ; attempt++) {
    const existing = (await deps.db.send(new GetCommand({ TableName: deps.table, Key: key(shiftId, volunteerId), ConsistentRead: true }))).Item;
    if (!existing) throw new HttpError(404, 'No such sign-up');
    const shift = await getShift(deps, shiftId);
    if (!shift) {
      await deps.db.send(new DeleteCommand({ TableName: deps.table, Key: key(shiftId, volunteerId) }));
      return json(200, { ok: true });
    }
    if (requireFuture && shift.start <= new Date(deps.now()).toISOString()) throw new HttpError(409, 'This shift has already started');
    const removed = shift.subs.length ? existing.subs : [WHOLE];
    try {
      await deps.db.send(new TransactWriteCommand({
        TransactItems: [
          { Delete: { TableName: deps.table, Key: key(shiftId, volunteerId), ConditionExpression: 'seq = :seq', ExpressionAttributeValues: { ':seq': existing.seq } } },
          counterUpdate(deps, shift, [], removed, requireFuture),
        ],
      }));
      return json(200, { ok: true });
    } catch (e: any) {
      if (e.name !== 'TransactionCanceledException') throw e;
      if (attempt >= 2) throw new HttpError(409, 'This sign-up changed while it was being cancelled. Please reload and try again.');
    }
  }
}

export const cancelOwn = (deps: Deps, caller: Caller, shiftId: string) =>
  cancelSignup(deps, shiftId, caller.volunteerId, { requireFuture: true });
