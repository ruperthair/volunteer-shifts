import { authenticate, type Caller } from './auth.ts';
import type { Deps } from './deps.ts';
import { HttpError, json, type Req, type Res } from './http.ts';
import { createInvite, join, listInvites, revokeInvite } from './invites.ts';
import { deleteMe, me, updateMe } from './me.ts';
import { listVolunteers } from './volunteers.ts';
import { createShift, deleteShift, listShifts, listSignups, updateShift } from './shifts.ts';
import { cancelOwn, cancelSignup, signUp } from './signups.ts';

type Role = 'public' | 'user' | 'organiser';
type Handler = (deps: Deps, req: Req, caller: Caller, params: string[]) => Promise<Res> | Res;

const routes: [string, RegExp, Role, Handler][] = [
  ['GET', /^\/api\/health$/, 'public', () => json(200, { ok: true })],
  ['GET', /^\/api\/config$/, 'public', (d) => json(200, d.config)],
  ['POST', /^\/api\/join$/, 'public', (d, r) => join(d, r)],
  ['GET', /^\/api\/me$/, 'user', (_d, _r, c) => me(c)],
  ['PATCH', /^\/api\/me$/, 'user', (d, r, c) => updateMe(d, c, r)],
  ['DELETE', /^\/api\/me$/, 'user', (d, _r, c) => deleteMe(d, c)],
  ['GET', /^\/api\/invites$/, 'organiser', (d) => listInvites(d)],
  ['POST', /^\/api\/invites$/, 'organiser', (d, r, c) => createInvite(d, c, r)],
  ['DELETE', /^\/api\/invites\/([\w-]+)$/, 'organiser', (d, _r, _c, [id]) => revokeInvite(d, id)],
  ['GET', /^\/api\/volunteers$/, 'organiser', (d) => listVolunteers(d)],
  ['GET', /^\/api\/shifts$/, 'user', (d, _r, c) => listShifts(d, c)],
  ['POST', /^\/api\/shifts$/, 'organiser', (d, r) => createShift(d, r)],
  ['PUT', /^\/api\/shifts\/([\w-]+)$/, 'organiser', (d, r, _c, [id]) => updateShift(d, id, r)],
  ['DELETE', /^\/api\/shifts\/([\w-]+)$/, 'organiser', (d, _r, _c, [id]) => deleteShift(d, id)],
  ['PUT', /^\/api\/shifts\/([\w-]+)\/signup$/, 'user', (d, r, c, [id]) => signUp(d, c, id, r)],
  ['DELETE', /^\/api\/shifts\/([\w-]+)\/signup$/, 'user', (d, _r, c, [id]) => cancelOwn(d, c, id)],
  ['GET', /^\/api\/shifts\/([\w-]+)\/signups$/, 'organiser', (d, _r, _c, [id]) => listSignups(d, id)],
  ['DELETE', /^\/api\/shifts\/([\w-]+)\/signups\/([\w-]+)$/, 'organiser',
    (d, _r, _c, [id, vid]) => cancelSignup(d, id, vid, { requireFuture: false })],
];

export const createApp = (deps: Deps) => async (req: Req): Promise<Res> => {
  try {
    const route = routes.find(([m, re]) => m === req.method && re.test(req.path));
    if (!route) return json(404, { error: 'Not found' });
    const [, re, role, handler] = route;
    const params = req.path.match(re)!.slice(1);
    let caller: Caller | null = null;
    if (role !== 'public') {
      caller = await authenticate(deps, req);
      if (!caller) return json(401, { error: 'Please sign in' });
      if (role === 'organiser' && !caller.isOrganiser) return json(403, { error: 'Organisers only' });
    }
    return await handler(deps, req, caller!, params);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: 'Something went wrong' });
  }
};
