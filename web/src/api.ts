// Talks to /api, with either the Cognito ID token or the vs_session cookie (sent automatically).

export interface Config { timeZone: string; providers: string[]; cognitoDomain: string; clientId: string }
export interface Me { id: string; name: string; isOrganiser: boolean; social: boolean; canUseInvites: boolean; invites: boolean }
export interface Sub { id: string; name: string; capacity: number; start?: string; end?: string; free: number }
export interface Shift {
  id: string; title: string; description: string; start: string; end: string;
  capacity: number; free: number; subs: Sub[]; mine: { subs: string[] } | null;
}
export interface Person { id: string; name: string; joinedWith: string; inviteId?: string; joinedAt?: string; isOrganiser: boolean; upcoming: number }
export interface Invite { id: string; createdAt: string; createdByName: string | null; expiresAt?: string; revoked: boolean; token?: string }
export interface Signup { volunteerId: string; name: string; subs: string[] }

const TOKENS = 'vs_tokens';
interface Tokens { id: string; refresh?: string; exp: number }

let config: Config;
export const setConfig = (c: Config) => { config = c; };

const tokens = (): Tokens | null => JSON.parse(localStorage.getItem(TOKENS) ?? 'null');
const save = (t: { id_token: string; refresh_token?: string }, refresh?: string) => {
  const exp = JSON.parse(atob(t.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).exp * 1000;
  localStorage.setItem(TOKENS, JSON.stringify({ id: t.id_token, refresh: t.refresh_token ?? refresh, exp }));
};
export const signOutLocal = () => localStorage.removeItem(TOKENS);
export const hasSocialSession = () => !!tokens();

const b64url = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const redirectUri = () => `${location.origin}/`;
const tokenRequest = async (body: Record<string, string>) => {
  const r = await fetch(`${config.cognitoDomain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.clientId, ...body }),
  });
  if (!r.ok) throw new Error('Sign-in failed');
  return r.json();
};

/** Sends the browser to Cognito managed login for one provider, using PKCE. */
export async function signIn(idp: string) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem('vs_pkce', JSON.stringify({ verifier, state }));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  location.assign(`${config.cognitoDomain}/oauth2/authorize?` + new URLSearchParams({
    response_type: 'code', client_id: config.clientId, redirect_uri: redirectUri(), identity_provider: idp,
    scope: 'openid email profile', state, code_challenge: challenge, code_challenge_method: 'S256',
  }));
}

/** Finishes sign-in when Cognito sends the browser back with ?code=. */
export async function completeSignIn() {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  if (!code) return;
  history.replaceState(null, '', `/${location.hash}`);
  const pkce = JSON.parse(sessionStorage.getItem('vs_pkce') ?? 'null');
  sessionStorage.removeItem('vs_pkce');
  if (!pkce || pkce.state !== q.get('state')) throw new Error('Sign-in failed, please try again');
  save(await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: pkce.verifier }));
}

async function idToken(): Promise<string | undefined> {
  const t = tokens();
  if (!t) return;
  if (t.exp - 60_000 > Date.now()) return t.id;
  if (!t.refresh) { signOutLocal(); return; }
  try {
    save(await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh }), t.refresh);
    return tokens()!.id;
  } catch {
    signOutLocal();
  }
}

export function signOut() {
  signOutLocal();
  location.assign(`${config.cognitoDomain}/logout?` + new URLSearchParams({ client_id: config.clientId, logout_uri: redirectUri() }));
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await idToken();
  const r = await fetch(`/api${path}`, {
    method,
    headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `Request failed (${r.status})`);
  return data as T;
}
