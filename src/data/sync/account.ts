import type { SupabaseClient } from '@supabase/supabase-js';
import { SyncError } from './remote';
import { supabaseRemote, troubleFrom } from './supabase';
import type { Remote } from './remote';

/**
 * Signing in with Google, for syncing. The address and the public key of the
 * server come from the build settings; without them syncing doesn't exist in the
 * app. The library is only loaded by people who sign in.
 */

const ADDRESS = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const KEY = (import.meta.env.VITE_SUPABASE_KEY as string | undefined)?.trim() ?? '';

export const syncAvailable = ADDRESS !== '' && KEY !== '';

const STORAGE = 'account';
const PENDING = 'account-sign-in';
const PENDING_MS = 15 * 60_000;

let client: Promise<SupabaseClient> | null = null;

export function getClient(): Promise<SupabaseClient> {
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(ADDRESS, KEY, {
      // The app reads the answer itself, before its own router and the Fitbit code do.
      auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true, storageKey: STORAGE },
    }),
  );
  client.catch(() => (client = null));
  return client;
}

/** Quick check without loading anything: was someone signed in here? */
export const wasSignedIn = (): boolean => {
  try {
    return syncAvailable && localStorage.getItem(STORAGE) !== null;
  } catch {
    return false;
  }
};

export interface Account {
  id: string;
  email: string;
}

export async function currentAccount(): Promise<Account | null> {
  if (!wasSignedIn()) return null;
  const { data } = await (await getClient()).auth.getSession();
  const user = data.session?.user;
  return user ? { id: user.id, email: user.email ?? '' } : null;
}

const appAddress = (): string => location.origin + location.pathname.replace(/index\.html$/, '');

export async function beginAccountSignIn(): Promise<void> {
  const { data, error } = await (await getClient()).auth.signInWithOAuth({
    provider: 'google',
    // Only who you are. Fitbit data is asked for separately, later.
    options: { redirectTo: appAddress(), skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data.url) throw troubleFrom(error);
  localStorage.setItem(PENDING, String(Date.now()));
  location.assign(data.url);
}

let answer: { code: string } | { problem: string } | null = null;

/**
 * Called before anything else reads the address. Supabase comes back with only a
 * code; an answer with a `state` belongs to Fitbit. Returns true if it was ours.
 */
export function receiveAccountSignIn(): boolean {
  if (!syncAvailable) return false;
  const query = new URLSearchParams(location.search);
  const code = query.get('code');
  const problem = query.get('error_description') ?? query.get('error');
  if ((!code && !problem) || query.get('state')) return false;
  let begun: number;
  try {
    begun = Number(localStorage.getItem(PENDING));
    localStorage.removeItem(PENDING);
  } catch {
    begun = 0;
  }
  // Out of the address and the history first.
  history.replaceState(history.state, '', location.pathname);
  if (begun < Date.now() - PENDING_MS) answer = { problem: 'That sign-in didn’t start here, or took too long. Try again.' };
  else answer = code ? { code } : { problem: problem as string };
  return true;
}

/** Finish the sign-in that opened the app, if there was one. */
export async function finishAccountSignIn(): Promise<Account | null> {
  const got = answer;
  answer = null;
  if (!got) return null;
  if ('problem' in got) throw new SyncError('signedOut', got.problem);
  return await exchange(got.code);
}

/** For when the phone came back in Safari instead of the app: the address holds the same answer. */
export async function acceptAccountAddress(address: string): Promise<Account | null> {
  let code: string | null = null;
  try {
    code = new URL(address.trim()).searchParams.get('code');
  } catch {
    // Not an address.
  }
  if (!code) throw new Error('That address has no answer in it. Copy the whole address.');
  return await exchange(code);
}

async function exchange(code: string): Promise<Account | null> {
  const { error } = await (await getClient()).auth.exchangeCodeForSession(code);
  if (error) throw new SyncError('signedOut', `Signing in didn’t work: ${error.message.slice(0, 160)}`);
  return await currentAccount();
}

/** On this phone only. What's in the account stays there. */
export async function signOutAccount(): Promise<void> {
  const { error } = await (await getClient()).auth.signOut({ scope: 'local' });
  // Without internet the phone forgets the key anyway.
  if (error) localStorage.removeItem(STORAGE);
}

export async function connectRemote(): Promise<Remote> {
  const account = await currentAccount();
  if (!account) throw new SyncError(globalThis.navigator?.onLine === false ? 'offline' : 'signedOut', 'Sign in to sync.');
  return supabaseRemote(await getClient(), account.id);
}
