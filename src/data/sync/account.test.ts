import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Who gets the answer in the address: syncing, Fitbit, or nobody. */
const replaced = vi.fn();
const at = (search: string) => vi.stubGlobal('location', { search, pathname: '/', origin: 'https://app.example', hash: '' });
let store: Map<string, string>;

beforeEach(() => {
  vi.resetModules();
  replaced.mockClear();
  store = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('history', { state: null, replaceState: replaced });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://p.example');
  vi.stubEnv('VITE_SUPABASE_KEY', 'public');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('takes its own answer out of the address, and leaves Fitbit’s alone', async () => {
  const { receiveAccountSignIn } = await import('./account');
  at('?code=abc&state=knurl-fitbit.1');
  expect(receiveAccountSignIn()).toBe(false);
  at('');
  expect(receiveAccountSignIn()).toBe(false);
  expect(replaced).not.toHaveBeenCalled();
  store.set('account-sign-in', String(Date.now()));
  at('?code=abc');
  expect(receiveAccountSignIn()).toBe(true);
  expect(replaced).toHaveBeenCalledWith(null, '', '/');
});

it('refuses a code that nobody here asked for', async () => {
  const { finishAccountSignIn, receiveAccountSignIn } = await import('./account');
  at('?code=from-someone-else');
  expect(receiveAccountSignIn()).toBe(true);
  await expect(finishAccountSignIn()).rejects.toThrow('didn’t start here');
  // Once only.
  expect(await finishAccountSignIn()).toBeNull();
});

it('does nothing in an app without a server', async () => {
  vi.stubEnv('VITE_SUPABASE_URL', '');
  const { receiveAccountSignIn, syncAvailable, wasSignedIn } = await import('./account');
  at('?code=abc');
  expect([syncAvailable, receiveAccountSignIn(), wasSignedIn()]).toEqual([false, false, false]);
});
