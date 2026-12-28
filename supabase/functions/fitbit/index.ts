/**
 * Keeps the long-term Google key for Fitbit data, and hands out keys that work
 * for one hour. The health data itself never passes through here: the phone gets
 * it straight from Google. Everything it needs comes in through `Tools`, so it
 * can be tested without Supabase or Google. One file without any packages, so it
 * can be pasted into Supabase's own editor.
 */

export interface Tools {
  clientId: string;
  clientSecret: string;
  /** Addresses of the app that may use this. */
  origins: readonly string[];
  /** Who is asking, or null if they aren't signed in. */
  whoIs(authorization: string): Promise<string | null>;
  readKey(userId: string): Promise<string | null>;
  saveKey(userId: string, key: string): Promise<void>;
  deleteKey(userId: string): Promise<void>;
  fetch: typeof fetch;
}

const GOOGLE = 'https://oauth2.googleapis.com';

export async function handle(request: Request, tools: Tools): Promise<Response> {
  const origin = request.headers.get('Origin') ?? '';
  const known = tools.origins.includes(origin);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(known
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
          'Access-Control-Allow-Methods': 'POST',
        }
      : {}),
  };
  const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { status: known ? 204 : 403, headers });
  if (request.method !== 'POST' || !known) return reply(403, { error: 'not_allowed' });

  const userId = await tools.whoIs(request.headers.get('Authorization') ?? '');
  if (!userId) return reply(401, { error: 'signed_out' });

  let ask: Record<string, unknown>;
  try {
    ask = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: 'bad_request' });
  }

  const google = async (fields: Record<string, string>) => {
    const answer = await tools.fetch(`${GOOGLE}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: tools.clientId, client_secret: tools.clientSecret, ...fields }),
    });
    const body = (await answer.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: answer.ok, status: answer.status, body };
  };
  const shortKey = (body: Record<string, unknown>) => ({ access_token: body.access_token, expires_in: Number(body.expires_in) || 3600 });

  switch (ask.action) {
    // The client ID isn't a secret: it's in the address of Google's own page.
    case 'client':
      return reply(200, { client_id: tools.clientId, connected: (await tools.readKey(userId)) !== null });

    case 'connect': {
      const { code, verifier, redirect } = ask;
      if (typeof code !== 'string' || typeof verifier !== 'string' || typeof redirect !== 'string') return reply(400, { error: 'bad_request' });
      const got = await google({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
      if (!got.ok || typeof got.body.access_token !== 'string') return reply(400, { error: String(got.body.error ?? 'google') });
      if (typeof got.body.refresh_token !== 'string') return reply(400, { error: 'no_long_key' });
      await tools.saveKey(userId, got.body.refresh_token);
      return reply(200, shortKey(got.body));
    }

    case 'key': {
      const long = await tools.readKey(userId);
      if (!long) return reply(404, { error: 'not_connected' });
      const got = await google({ grant_type: 'refresh_token', refresh_token: long });
      if (got.ok && typeof got.body.access_token === 'string') return reply(200, shortKey(got.body));
      // Google ended it: taken back by the user, or after 7 days in "Testing".
      if (got.body.error === 'invalid_grant') {
        await tools.deleteKey(userId);
        return reply(410, { error: 'ended' });
      }
      return reply(502, { error: 'google' });
    }

    case 'disconnect': {
      const long = await tools.readKey(userId);
      // Gone here, whatever Google says.
      await tools.deleteKey(userId);
      let revoked = true;
      if (long) {
        revoked = await tools
          .fetch(`${GOOGLE}/revoke`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: long }) })
          .then((r) => r.ok)
          .catch(() => false);
      }
      return reply(200, { revoked });
    }

    default:
      return reply(400, { error: 'bad_request' });
  }
}

// ------------------------------------------------------- running on Supabase

/** Reads and writes the keys, with the server's own key. That one never leaves here. */
export function supabaseTools(env: (name: string) => string | undefined, fetcher: typeof fetch): Tools {
  const need = (name: string): string => {
    const value = env(name)?.trim();
    if (!value) throw new Error(`${name} isn't set`);
    return value;
  };
  const server = need('SUPABASE_URL').replace(/\/$/, '');
  // Newer projects have named keys, older ones a single one that's a signed token.
  const named = JSON.parse(env('SUPABASE_SECRET_KEYS') ?? '{}') as Record<string, string>;
  const key = named.default ?? Object.values(named)[0] ?? need('SUPABASE_SERVICE_ROLE_KEY');
  const mine: Record<string, string> = { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) };
  const table = async (query: string, init: RequestInit = {}, extra: Record<string, string> = {}): Promise<Response> => {
    const answer = await fetcher(`${server}/rest/v1/google_tokens${query}`, { ...init, headers: { ...mine, 'Content-Type': 'application/json', ...extra } });
    if (!answer.ok) throw new Error(`table ${answer.status}`);
    return answer;
  };
  const of = (userId: string) => `?user_id=eq.${encodeURIComponent(userId)}`;
  return {
    clientId: need('FITBIT_CLIENT_ID'),
    clientSecret: need('FITBIT_CLIENT_SECRET'),
    origins: need('APP_ORIGIN').split(',').map((o) => o.trim().replace(/\/$/, '')),
    async whoIs(authorization) {
      if (!/^Bearer \S+$/i.test(authorization)) return null;
      const answer = await fetcher(`${server}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization } });
      if (!answer.ok) return null;
      return ((await answer.json()) as { id?: string }).id ?? null;
    },
    async readKey(userId) {
      const [row] = (await (await table(`${of(userId)}&select=refresh_token`)).json()) as { refresh_token: string }[];
      return row?.refresh_token ?? null;
    },
    async saveKey(userId, long) {
      await table('?on_conflict=user_id', { method: 'POST', body: JSON.stringify({ user_id: userId, refresh_token: long }) }, { Prefer: 'resolution=merge-duplicates' });
    },
    async deleteKey(userId) {
      await table(of(userId), { method: 'DELETE' });
    },
    fetch: fetcher,
  };
}

interface DenoLike {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
}
const deno = (globalThis as { Deno?: DenoLike }).Deno;
deno?.serve(async (request) => {
  try {
    return await handle(request, supabaseTools((name) => deno.env.get(name), fetch));
  } catch (error) {
    // Never more than this: the details could hold a key.
    console.error('fitbit function failed', error instanceof Error ? error.message.slice(0, 60) : 'unknown');
    return new Response(JSON.stringify({ error: 'server' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
});
