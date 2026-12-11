// Serves the built web app and the real API on one origin, like CloudFront does, for the browser tests.
// The API runs against DynamoDB Local; the real mailer reads the table's stream and "sends" into an in-memory outbox.
// Test-only routes under /__test/ issue signed sign-in tokens and show the outbox. Never deployed.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { createApp } from '../api/src/app.ts';
import { createMailer, type Email } from '../api/src/mailer.ts';
import { idToken, setup, streamPump } from '../api/test/helpers.ts';

const port = Number(process.env.PORT ?? 4173);
const dist = fileURLToPath(new URL('../web/dist/', import.meta.url)); // ends with the path separator
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
};

const env = await setup();
const deps = { ...env.deps, now: Date.now };
const app = createApp(deps);

const outbox: Email[] = [];
const mailer = createMailer({
  ...deps, timeZone: deps.config.timeZone, from: 'no-reply@shifts.example.org', fromName: 'Example Volunteers',
  send: async (m) => { outbox.push(m); },
});
const pump = await streamPump(deps.table, mailer);
(async () => {
  for (;;) {
    try { await pump(); } catch (e) { console.error('mailer', e); }
    await sleep(100);
  }
})();

/** The calendar part of an email, decoded. */
const calendarOf = (m: Email) => {
  const part = m.raw.split(/--b-[\w-]+/).find((p) => p.includes('text/calendar')) ?? '';
  return Buffer.from((part.split('\r\n\r\n')[1] ?? '').replace(/\s/g, ''), 'base64').toString();
};

const testRoutes: Record<string, (q: URLSearchParams) => unknown> = {
  // A signed ID token, as Cognito would issue after social sign-in; the user also appears in the fake user pool.
  token: (q) => {
    const sub = q.get('sub') ?? 'org-1';
    const organiser = q.get('organiser') === '1';
    const name = q.get('name') ?? 'Olive Organiser';
    if (!env.cognitoUsers.some((u) => u.sub === sub))
      env.cognitoUsers.push({ sub, name, provider: 'Google', created: new Date().toISOString(), organiser });
    return idToken({
      sub, name, ...(organiser ? { 'cognito:groups': ['organisers'] } : {}),
      ...(q.get('email') ? { email: q.get('email')!, email_verified: true } : {}),
    });
  },
  outbox: () => outbox.map((m) => ({ to: m.to, subject: m.subject, from: m.raw.match(/^From: (.*)$/m)?.[1], calendar: calendarOf(m) })),
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  try {
    if (url.pathname.startsWith('/__test/')) {
      const route = testRoutes[url.pathname.slice('/__test/'.length)];
      if (!route) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(route(url.searchParams)));
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      let body = '';
      for await (const chunk of req) body += chunk;
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]));
      const cookies = (req.headers.cookie ?? '').split(/;\s*/).filter(Boolean);
      const r = await app({ method: req.method ?? 'GET', path: url.pathname, headers, cookies, body: body || undefined });
      res.writeHead(r.statusCode, { ...r.headers, ...(r.cookies ? { 'set-cookie': r.cookies } : {}) }).end(r.body);
      return;
    }
    // Static files, falling back to the app's index.html, as the S3 origin and CloudFront error pages do.
    const file = normalize(join(dist, url.pathname));
    const safe = file.startsWith(dist.endsWith(sep) ? dist : dist + sep) && extname(file) ? file : join(dist, 'index.html');
    const data = await readFile(safe).catch(() => readFile(join(dist, 'index.html')));
    res.writeHead(200, { 'content-type': types[extname(safe)] ?? 'application/octet-stream' }).end(data);
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`e2e server on http://127.0.0.1:${port}`));
