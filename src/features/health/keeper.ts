import { navigate } from '@/app/router';
import { getClient, wasSignedIn } from '@/data/sync/account';
import { currentToken, keepToken, redirectAddress, SCOPES } from './signIn';

/**
 * Fitbit without signing in every hour. A small function on the sync server
 * keeps Google's long-term key and hands out one-hour keys. The health data
 * itself still goes straight from Google to this phone.
 */

const FLAG = 'google-kept';
const PENDING = 'google-kept-sign-in';
const PENDING_MS = 15 * 60_000;
const STATE = 'knurl-fitbit.';

/** The server can keep the key: someone is signed in for syncing. */
export const canKeep = wasSignedIn;
/** This phone was connected in the way that lasts. */
export const isKept = (): boolean => localStorage.getItem(FLAG) !== null;
export const forgetKept = (): void => localStorage.removeItem(FLAG);

/** The server has no such function. The old way, one hour at a time, still works. */
export class NotSetUp extends Error {}

export class ConnectionEnded extends Error {
  constructor() {
    super('Google ended the connection. Connect again. If this happens every 7 days, your Google project is still on “Testing”.');
  }
}

const PROBLEMS: Record<string, string> = {
  not_connected: 'Fitbit isn’t connected any more. Connect again.',
  no_long_key: 'Google gave access for one hour only. Remove the app under “Third-party connections” in your Google account, then connect again.',
  redirect_uri_mismatch: 'The address in Google’s settings isn’t the same as the app’s address.',
  invalid_client: 'The client ID or secret on the sync server isn’t right.',
  not_allowed: 'The sync server doesn’t know this address of the app. Check APP_ORIGIN.',
  signed_out: 'You’re signed out. Sign in again under Settings, Sync.',
};

async function ask<T>(body: Record<string, string>): Promise<T> {
  const { data, error } = await (await getClient()).functions.invoke<T>('fitbit', { body });
  if (!error) return data as T;
  const response = (error as { context?: unknown }).context;
  const reason = response instanceof Response ? (((await response.json().catch(() => ({}))) as { error?: string }).error ?? '') : '';
  if (reason === 'ended') {
    forgetKept();
    throw new ConnectionEnded();
  }
  if (!(response instanceof Response)) throw new Error(navigator.onLine ? 'The sync server isn’t answering. Try again later.' : 'No internet. Try again later.');
  if (response.status === 404 && reason === '') throw new NotSetUp('The Fitbit part of the sync server isn’t set up yet.');
  if (reason === 'not_connected') forgetKept();
  throw new Error(PROBLEMS[reason] ?? 'The sync server couldn’t do that. Try again later.');
}

interface ShortKey {
  access_token: string;
  expires_in: number;
}
const base64Url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');

/** To Google's page that asks for Fitbit data. Only after the user tapped Connect. */
export async function beginKeptSignIn(): Promise<void> {
  const { client_id: clientId } = await ask<{ client_id: string }>({ action: 'client' });
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(48)));
  const state = STATE + base64Url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  localStorage.setItem(PENDING, JSON.stringify({ state, verifier, clientId, at: Date.now() }));
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectAddress(),
    response_type: 'code',
    scope: SCOPES.join(' '),
    // Together these make Google give a key that lasts.
    access_type: 'offline',
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${query}`);
}

let answer: URLSearchParams | null = null;

/** Called before the app starts. Takes Google's answer out of the address if it's the one for Fitbit. */
export function receiveKeptSignIn(): boolean {
  const query = new URLSearchParams(location.search);
  if (!query.get('state')?.startsWith(STATE)) return false;
  answer = query;
  history.replaceState(history.state, '', location.pathname);
  navigate('/health', { replace: true });
  return true;
}

/** Finish that sign-in. Returns Google's client ID, or null if there was nothing to finish. */
export async function finishKeptSignIn(query: URLSearchParams | null = answer): Promise<string | null> {
  answer = null;
  if (!query) return null;
  let pending: { state: string; verifier: string; clientId: string; at: number } | null;
  try {
    pending = JSON.parse(localStorage.getItem(PENDING) ?? 'null') as typeof pending;
  } catch {
    pending = null;
  }
  if (!pending || pending.state !== query.get('state')) throw new Error('This sign-in didn’t start here. Tap Connect and try again.');
  localStorage.removeItem(PENDING);
  if (pending.at < Date.now() - PENDING_MS) throw new Error('The sign-in took too long. Tap Connect and try again.');
  const code = query.get('code');
  if (!code) throw new Error(query.get('error') === 'access_denied' ? 'Google didn’t give access.' : 'Google’s answer is incomplete. Try again.');
  const key = await ask<ShortKey>({ action: 'connect', code, verifier: pending.verifier, redirect: redirectAddress() });
  keepToken(key.access_token, key.expires_in);
  localStorage.setItem(FLAG, '1');
  return pending.clientId;
}

/** A key that works now: the one we have, or a new one from the function. Null means: sign in. */
export async function freshToken(): Promise<string | null> {
  const now = currentToken();
  if (now) return now;
  if (!isKept()) return null;
  const key = await ask<ShortKey>({ action: 'key' });
  keepToken(key.access_token, key.expires_in);
  return key.access_token;
}

/** Deletes the long-term key on the server and takes back the access at Google. */
export async function disconnectKept(): Promise<void> {
  if (!isKept()) return;
  await ask({ action: 'disconnect' });
  forgetKept();
}
