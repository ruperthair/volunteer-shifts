import { DeleteCommand, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { randomUUID } from 'node:crypto';
import type { Caller } from './auth.ts';
import { queryAll, signupsOf } from './db.ts';
import type { Deps } from './deps.ts';
import { HttpError, json, parseBody, type Req } from './http.ts';

export interface Sub { id: string; name: string; capacity: number; start?: string; end?: string }
export interface Shift {
  id: string; title: string; description: string; start: string; end: string;
  capacity: number; taken: number; subs: Sub[]; subTaken: Record<string, number>; subCap: Record<string, number>;
}

const MAX_SUBS = 20;
/** The longest shift. It also bounds the upcoming-shifts query, so old shifts are never read. */
export const MAX_SHIFT_MS = 7 * 86400_000;

const iso = (v: unknown, what: string) => {
  const d = new Date(typeof v === 'string' ? v : NaN);
  if (isNaN(d.getTime())) throw new HttpError(400, `${what} is not a valid time`);
  return d.toISOString();
};
const text = (v: unknown, what: string, min: number, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) throw new HttpError(400, `${what} must be ${min}–${max} characters`);
  return s;
};
const count = (v: unknown, what: string) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 1000) throw new HttpError(400, `${what} must be a whole number from 1 to 1000`);
  return v as number;
};

/** Validates an organiser's shift input. Sub-options keep their id when one is given. */
export function parseShift(body: Record<string, unknown>, existing?: Shift) {
  const title = text(body.title, 'Title', 1, 100);
  const description = body.description == null ? '' : text(body.description, 'Description', 0, 1000);
  const start = iso(body.start, 'Start');
  const end = iso(body.end, 'End');
  if (end <= start) throw new HttpError(400, 'The shift must end after it starts');
  if (Date.parse(end) - Date.parse(start) > MAX_SHIFT_MS) throw new HttpError(400, 'A shift can last at most 7 days');
  const rawSubs = body.subs ?? [];
  if (!Array.isArray(rawSubs) || rawSubs.length > MAX_SUBS) throw new HttpError(400, `At most ${MAX_SUBS} sub-options`);
  const known = new Set(existing?.subs.map((s) => s.id));
  const ids = rawSubs.map((r: any) => r?.id).filter((id: unknown) => id != null);
  if (new Set(ids).size !== ids.length) throw new HttpError(400, 'Each sub-option can appear only once');
  const subs: Sub[] = rawSubs.map((r: any) => {
    const name = text(r?.name, 'Sub-option name', 1, 60);
    const sub: Sub = { id: known.has(r.id) ? r.id : randomUUID(), name, capacity: count(r.capacity, `Capacity of "${name}"`) };
    if (r.start != null || r.end != null) {
      sub.start = iso(r.start, `Start of "${name}"`);
      sub.end = iso(r.end, `End of "${name}"`);
      if (sub.end <= sub.start) throw new HttpError(400, `"${name}" must end after it starts`);
      if (sub.start < start || sub.end > end) throw new HttpError(400, `"${name}" must be inside the shift's times`);
    }
    return sub;
  });
  const capacity = subs.length ? subs.reduce((n, s) => n + s.capacity, 0) : count(body.capacity, 'Capacity');
  return { title, description, start, end, capacity, subs };
}

const plural = (n: number) => `${n} sign-up${n === 1 ? '' : 's'}`;

/** The safe-edit rules: never go below what is already taken. */
export function checkSafeEdit(old: Shift, next: { capacity: number; subs: Sub[] }) {
  if (old.taken > 0 && (old.subs.length > 0) !== (next.subs.length > 0))
    throw new HttpError(409, `This shift has ${plural(old.taken)}. Remove them before adding or removing all sub-options.`);
  if (!old.subs.length) {
    if (next.capacity < old.taken)
      throw new HttpError(409, `This shift has ${plural(old.taken)}. Remove some before reducing its capacity to ${next.capacity}.`);
    return;
  }
  for (const sub of old.subs) {
    const taken = old.subTaken[sub.id] ?? 0;
    if (!taken) continue;
    const kept = next.subs.find((s) => s.id === sub.id);
    if (!kept) throw new HttpError(409, `"${sub.name}" has ${plural(taken)}. Remove them before deleting it.`);
    if (kept.capacity < taken)
      throw new HttpError(409, `"${sub.name}" has ${plural(taken)}. Remove some before reducing its capacity to ${kept.capacity}.`);
  }
}

export const getShift = async (deps: Deps, id: string) =>
  (await deps.db.send(new GetCommand({ TableName: deps.table, Key: { pk: `SHIFT#${id}`, sk: 'SHIFT' }, ConsistentRead: true }))).Item as Shift | undefined;

export async function createShift(deps: Deps, req: Req) {
  const s = parseShift(parseBody(req));
  const id = randomUUID();
  const subCap = Object.fromEntries(s.subs.map((x) => [x.id, x.capacity]));
  const subTaken = Object.fromEntries(s.subs.map((x) => [x.id, 0]));
  const item = { id, ...s, taken: 0, subCap, subTaken };
  await deps.db.send(new PutCommand({ TableName: deps.table, Item: { pk: `SHIFT#${id}`, sk: 'SHIFT', gsi1pk: 'SHIFTS', gsi1sk: s.start, ...item } }));
  return json(201, view(item, null));
}

export async function updateShift(deps: Deps, id: string, req: Req) {
  const body = parseBody(req);
  for (let attempt = 0; ; attempt++) {
    const old = await getShift(deps, id);
    if (!old) throw new HttpError(404, 'No such shift');
    const s = parseShift(body, old);
    checkSafeEdit(old, s);
    const names: Record<string, string> = { '#start': 'start', '#end': 'end', '#title': 'title', '#desc': 'description', '#cap': 'capacity' };
    const values: Record<string, unknown> = {
      ':title': s.title, ':desc': s.description, ':start': s.start, ':end': s.end, ':cap': s.capacity,
      ':subs': s.subs, ':subCap': Object.fromEntries(s.subs.map((x) => [x.id, x.capacity])), ':zero': 0,
    };
    const set = ['#title = :title', '#desc = :desc', '#start = :start', '#end = :end', 'gsi1sk = :start',
      '#cap = :cap', 'subs = :subs', 'subCap = :subCap'];
    const remove: string[] = [];
    // Counters are guarded in the write itself, so a sign-up racing the edit cannot slip past the checks.
    const cond = ['attribute_exists(pk)'];
    if (!s.subs.length) cond.push('taken <= :cap');
    s.subs.forEach((x, i) => {
      names[`#s${i}`] = x.id;
      if (old.subCap[x.id] === undefined) set.push(`subTaken.#s${i} = :zero`);
      else { values[`:c${i}`] = x.capacity; cond.push(`subTaken.#s${i} <= :c${i}`); }
    });
    old.subs.filter((o) => !s.subs.some((x) => x.id === o.id)).forEach((o, i) => {
      names[`#r${i}`] = o.id;
      remove.push(`subTaken.#r${i}`);
      cond.push(`subTaken.#r${i} = :zero`);
    });
    // Changing between having sub-options and not needs an empty shift, checked here too, not only on the earlier read.
    if (!!old.subs.length !== !!s.subs.length) cond.push('taken = :zero');
    const expr = `SET ${set.join(', ')}${remove.length ? ` REMOVE ${remove.join(', ')}` : ''}`;
    if (!(expr + cond.join()).includes(':zero')) delete values[':zero'];
    try {
      const r = await deps.db.send(new UpdateCommand({
        TableName: deps.table,
        Key: { pk: `SHIFT#${id}`, sk: 'SHIFT' },
        UpdateExpression: expr,
        ConditionExpression: cond.join(' AND '),
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: values,
        ReturnValues: 'ALL_NEW',
      }));
      return json(200, view(r.Attributes as Shift, null));
    } catch (e: any) {
      if (e.name !== 'ConditionalCheckFailedException') throw e;
      if (attempt >= 2) throw new HttpError(409, 'The shift changed while you were saving. Please reload and try again.');
    }
  }
}

export async function deleteShift(deps: Deps, id: string) {
  const del = (pk: string, sk: string) => deps.db.send(new DeleteCommand({ TableName: deps.table, Key: { pk, sk } }));
  // Shift first: sign-up transactions require it to exist, so none can be added after this.
  await del(`SHIFT#${id}`, 'SHIFT');
  const signups = await queryAll(deps, {
    KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)',
    ExpressionAttributeValues: { ':p': `SHIFT#${id}`, ':s': 'SIGNUP#' },
  });
  for (const s of signups) await del(s.pk, s.sk);
  return json(200, { ok: true });
}

/** A shift as the web app sees it, with free places and the caller's own picks. */
export const view = (s: Shift, mine: { subs: string[] } | null) => ({
  id: s.id, title: s.title, description: s.description, start: s.start, end: s.end,
  capacity: s.capacity, free: s.capacity - s.taken,
  subs: s.subs.map((x) => ({ ...x, free: (s.subCap[x.id] ?? x.capacity) - (s.subTaken[x.id] ?? 0) })),
  mine,
});

export async function listShifts(deps: Deps, caller: Caller) {
  const now = new Date(deps.now()).toISOString();
  const [shifts, mine] = await Promise.all([
    queryAll(deps, {
      IndexName: 'gsi1',
      // Only shifts that could still be running: none lasts longer than MAX_SHIFT_MS.
      KeyConditionExpression: 'gsi1pk = :p AND gsi1sk >= :from',
      FilterExpression: '#end > :now',
      ExpressionAttributeNames: { '#end': 'end' },
      ExpressionAttributeValues: { ':p': 'SHIFTS', ':now': now, ':from': new Date(deps.now() - MAX_SHIFT_MS).toISOString() },
    }),
    signupsOf(deps, caller.volunteerId),
  ]);
  const byShift = new Map(mine.map((m) => [m.shiftId, m]));
  return json(200, shifts.map((s) => view(s as Shift, byShift.has(s.id) ? { subs: byShift.get(s.id)!.subs } : null)));
}

export async function listSignups(deps: Deps, id: string) {
  const items = await queryAll(deps, {
    KeyConditionExpression: 'pk = :p AND begins_with(sk, :s)',
    ExpressionAttributeValues: { ':p': `SHIFT#${id}`, ':s': 'SIGNUP#' },
  });
  return json(200, items.map((s) => ({ volunteerId: s.volunteerId, name: s.name, subs: s.subs })));
}
