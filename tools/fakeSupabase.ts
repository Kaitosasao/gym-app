import { createServer, type IncomingMessage } from 'node:http';

/**
 * A stand-in for Supabase to try syncing on your own computer, with nothing but
 * memory behind it:  node tools/fakeSupabase.ts 5799
 * then start the app with
 *   VITE_SUPABASE_URL=http://127.0.0.1:5799 VITE_SUPABASE_KEY=test npm run dev
 * It answers the few questions the app asks, and lets anyone "sign in". The real
 * rules are in supabase/migrations and are tested by tests/server/run.sh.
 */

interface Row {
  user_id: string;
  kind: string;
  id: string;
  updated_at: number;
  rev: number | null;
  unsure: boolean;
  deleted_at: number | null;
  synced_at: string;
}

const rows = new Map<string, Row>();
const files = new Map<string, Buffer>();
const googleKeys = new Set<string>();
let paused = false;
let user = 'aaaaaaaa-0000-4000-8000-000000000001';
let last = 0;

const body = async (request: IncomingMessage): Promise<Buffer> => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  return Buffer.concat(parts);
};
const key = (r: Row) => `${r.user_id}/${r.kind}/${r.id}`;
const token = (id: string) => ['{"alg":"none"}', JSON.stringify({ sub: id, exp: Math.floor(Date.now() / 1000) + 3600 }), 'x'].map((p) => Buffer.from(p).toString('base64url')).join('.');
const who = (request: IncomingMessage): string | null => {
  try {
    return (JSON.parse(Buffer.from((request.headers.authorization ?? '').split('.')[1] ?? '', 'base64url').toString()) as { sub: string }).sub;
  } catch {
    return null;
  }
};
const stamp = (): string => {
  last = Math.max(last + 1, Date.now());
  return new Date(last).toISOString();
};
const newer = (now: Row, old: Row): boolean =>
  now.rev !== null && old.rev !== null ? now.rev > old.rev || (now.rev === old.rev && now.unsure && now.updated_at > old.updated_at) : now.updated_at > old.updated_at;

createServer((request, response) => {
  void (async () => {
    const url = new URL(request.url ?? '/', 'http://x');
    const send = (status: number, data?: unknown, type = 'application/json') => {
      response.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Content-Type': type });
      response.end(data === undefined ? undefined : Buffer.isBuffer(data) ? data : JSON.stringify(data));
    };
    if (request.method === 'OPTIONS') return send(204);
    if (url.pathname === '/test/paused') return send(200, { paused: (paused = url.searchParams.get('on') === '1') });
    if (url.pathname === '/test/user') return send(200, { user: (user = url.searchParams.get('id') ?? user) });
    if (url.pathname === '/test/rows') return send(200, [...rows.values()]);
    if (paused) return send(540, { message: 'Project paused' });

    if (url.pathname === '/auth/v1/authorize') {
      response.writeHead(302, { Location: `${url.searchParams.get('redirect_to')}?code=${user}` });
      return response.end();
    }
    const account = (id: string) => ({ id, aud: 'authenticated', role: 'authenticated', email: `${id.slice(0, 4)}@example.com`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
    if (url.pathname === '/auth/v1/token') {
      const ask = JSON.parse((await body(request)).toString()) as { auth_code?: string; refresh_token?: string };
      const id = ask.auth_code ?? ask.refresh_token ?? user;
      return send(200, { access_token: token(id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: id, user: account(id) });
    }
    if (url.pathname === '/auth/v1/logout') return send(204);
    const me = who(request);
    if (!me) return send(401, { message: 'JWT missing' });
    if (url.pathname === '/auth/v1/user') return send(200, account(me));

    if (url.pathname === '/rest/v1/records' && request.method === 'POST') {
      const merge = (request.headers.prefer ?? '').toString().includes('merge-duplicates');
      const taken: Row[] = [];
      for (const row of JSON.parse((await body(request)).toString()) as Row[]) {
        const old = rows.get(key(row));
        if (row.user_id !== me || (old && (!merge || !newer(row, old)))) continue;
        const saved = { ...row, synced_at: stamp() };
        rows.set(key(row), saved);
        taken.push(saved);
      }
      return send(201, taken.map((r) => ({ kind: r.kind, id: r.id })));
    }
    if (url.pathname === '/rest/v1/records') {
      const kinds = (url.searchParams.get('kind') ?? '').replace(/^in\.\(|\)$/g, '').split(',');
      const since = (url.searchParams.get('synced_at') ?? '').replace(/^gte\./, '');
      const found = [...rows.values()].filter((r) => r.user_id === me && kinds.includes(r.kind) && r.synced_at >= since).sort((a, b) => (a.synced_at < b.synced_at ? -1 : 1));
      return send(200, found.slice(0, Number(url.searchParams.get('limit') ?? 1000)));
    }
    if (url.pathname === '/rest/v1/rpc/record_counts') {
      const counts = new Map<string, number>();
      for (const r of rows.values()) if (r.user_id === me && r.deleted_at === null) counts.set(r.kind, (counts.get(r.kind) ?? 0) + 1);
      return send(200, [...counts].map(([kind, count]) => ({ kind, count })));
    }
    if (url.pathname.startsWith('/storage/v1/object')) {
      const name = decodeURIComponent(url.pathname.replace(/^\/storage\/v1\/object\/(authenticated\/)?photos\/?/, ''));
      const data = await body(request);
      if (request.method === 'DELETE') {
        for (const p of (JSON.parse(data.toString()) as { prefixes: string[] }).prefixes) files.delete(p);
        return send(200, []);
      }
      if (!name.startsWith(`${me}/`)) return send(403, { message: 'not yours' });
      if (request.method === 'GET') return files.has(name) ? send(200, files.get(name), 'image/jpeg') : send(404, { statusCode: '404', message: 'Object not found' });
      // The library sends a form; the picture is between the first empty line and the last border.
      const start = data.indexOf('\r\n\r\n', data.indexOf('filename')) + 4;
      const end = data.lastIndexOf('\r\n--');
      files.set(name, /multipart/.test(request.headers['content-type'] ?? '') ? data.subarray(start, end) : data);
      return send(200, { Key: name });
    }
    if (url.pathname === '/functions/v1/fitbit') {
      const { action } = JSON.parse((await body(request)).toString()) as { action: string };
      if (action === 'client') return send(200, { client_id: 'test.apps.googleusercontent.com', connected: googleKeys.has(me) });
      if (action === 'connect') googleKeys.add(me);
      if (action === 'disconnect') return send(200, { revoked: googleKeys.delete(me) });
      return googleKeys.has(me) ? send(200, { access_token: 'short', expires_in: 3600 }) : send(404, { error: 'not_connected' });
    }
    return send(404, { message: `Not in the stand-in: ${request.method} ${url.pathname}` });
  })().catch((error: unknown) => {
    console.error(error);
    response.writeHead(500).end();
  });
}).listen(Number(process.argv[2] ?? 5799), '127.0.0.1');
