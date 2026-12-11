export interface Req {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  cookies: string[];
  body?: string;
}

export interface Res {
  statusCode: number;
  headers?: Record<string, string>;
  cookies?: string[];
  body?: string;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const json = (statusCode: number, data: unknown, cookies?: string[]): Res => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(data),
  ...(cookies && { cookies }),
});

export const parseBody = (req: Req): Record<string, unknown> => {
  try {
    const v = JSON.parse(req.body || '{}');
    if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  } catch {}
  throw new HttpError(400, 'Invalid JSON body');
};

export const getCookie = (req: Req, name: string): string | undefined => {
  for (const c of req.cookies) {
    const i = c.indexOf('=');
    if (c.slice(0, i).trim() === name) return c.slice(i + 1).trim();
  }
};

export const cleanName = (v: unknown): string => {
  const name = typeof v === 'string' ? v.trim() : '';
  if (name.length < 1 || name.length > 40) throw new HttpError(400, 'Name must be 1–40 characters');
  return name;
};
