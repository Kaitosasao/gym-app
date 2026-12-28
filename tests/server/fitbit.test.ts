import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handle, type Tools } from '../../supabase/functions/fitbit/handler';

const APP = 'https://app.example';
let keys: Map<string, string>;
let google: ReturnType<typeof vi.fn<typeof fetch>>;
let tools: Tools;

const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const ask = (body: object, { origin = APP, auth = 'Bearer ana' } = {}) =>
  handle(new Request('https://x.example/fitbit', { method: 'POST', headers: { Origin: origin, Authorization: auth }, body: JSON.stringify(body) }), tools);

beforeEach(() => {
  keys = new Map();
  google = vi.fn<typeof fetch>();
  tools = {
    clientId: 'id', clientSecret: 'hush', origins: [APP],
    whoIs: async (a) => (a === 'Bearer ana' ? 'ana' : a === 'Bearer bob' ? 'bob' : null),
    readKey: async (u) => keys.get(u) ?? null,
    saveKey: async (u, k) => void keys.set(u, k),
    deleteKey: async (u) => void keys.delete(u),
    fetch: google,
  };
});

describe('the function that keeps the long-term Google key', () => {
  it('only listens to the app and to people who are signed in', async () => {
    expect((await ask({ action: 'key' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await ask({ action: 'key' }, { auth: 'Bearer nobody' })).status).toBe(401);
    expect(google).not.toHaveBeenCalled();
  });

  it('keeps the long key to itself and gives back one for an hour', async () => {
    google.mockResolvedValueOnce(json({ access_token: 'short', refresh_token: 'LONG', expires_in: 3599 }));
    const answer = await ask({ action: 'connect', code: 'c', verifier: 'v', redirect: `${APP}/` });
    const text = await answer.text();
    expect(JSON.parse(text)).toEqual({ access_token: 'short', expires_in: 3599 });
    expect(text).not.toMatch(/LONG|hush/);
    expect(keys.get('ana')).toBe('LONG');

    google.mockResolvedValueOnce(json({ access_token: 'short2', expires_in: 3599 }));
    expect(await (await ask({ action: 'key' })).json()).toEqual({ access_token: 'short2', expires_in: 3599 });
    // Someone else has no key and gets none.
    expect((await ask({ action: 'key' }, { auth: 'Bearer bob' })).status).toBe(404);
  });

  it('says so when Google ended the connection, but keeps the key if Google only has a hiccup', async () => {
    keys.set('ana', 'LONG');
    google.mockResolvedValueOnce(json({ error: 'internal' }, 500));
    expect((await ask({ action: 'key' })).status).toBe(502);
    expect(keys.has('ana')).toBe(true);
    google.mockResolvedValueOnce(json({ error: 'invalid_grant' }, 400));
    expect((await ask({ action: 'key' })).status).toBe(410);
    expect(keys.has('ana')).toBe(false);
  });

  it('forgets the key on disconnect, also when Google doesn’t answer', async () => {
    keys.set('ana', 'LONG');
    google.mockRejectedValueOnce(new Error('offline'));
    expect(await (await ask({ action: 'disconnect' })).json()).toEqual({ revoked: false });
    expect(keys.size).toBe(0);
  });
});
