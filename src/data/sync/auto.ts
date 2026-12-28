import type { Remote } from './remote';
import { withDatabase } from '../db';
import { onChange } from '../write';
import { connectRemote, syncAvailable, wasSignedIn } from './account';
import { countPending, syncNow, type SyncOutcome } from './engine';
import { SyncError } from './remote';
import { changeSyncInfo, readSyncInfo } from './state';

/** Syncs by itself: when the app opens or comes back, when there's internet again, and shortly after a change. */

const AFTER_CHANGE_MS = 8000;
const LOOK_AGAIN_MS = 5 * 60_000;

/** One sync, with what went wrong written down for the screen. */
export async function runSync(connect: () => Promise<Remote> = connectRemote): Promise<SyncOutcome> {
  try {
    const remote = await connect();
    // Two open windows take turns.
    const locks = globalThis.navigator?.locks;
    return await (locks ? locks.request('sync', () => syncNow(remote)) : syncNow(remote));
  } catch (error) {
    const known = error instanceof SyncError ? error : new SyncError('other', error instanceof Error ? error.message : 'Syncing didn’t work.');
    if (!(error instanceof SyncError)) console.error('Sync failed', error);
    await changeSyncInfo({ trouble: { kind: known.trouble, message: known.message } }).catch(() => undefined);
    throw known;
  }
}

export function watchSync(): void {
  if (!syncAvailable) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastLook = 0;

  const go = async (onlyIfChanged: boolean) => {
    if (!wasSignedIn() || navigator.onLine === false || document.visibilityState !== 'visible') return;
    const info = await withDatabase(readSyncInfo);
    // The first time is for the user to start.
    if (info.accountId === null) return;
    if (onlyIfChanged ? (await countPending()) === 0 : Date.now() - lastLook < LOOK_AGAIN_MS) return;
    lastLook = Date.now();
    // What went wrong is on the sync screen; nobody asked for this one.
    await runSync().catch(() => undefined);
  };
  const quietly = (onlyIfChanged: boolean) => void go(onlyIfChanged).catch((error: unknown) => console.error('Sync check failed', error));

  onChange(() => {
    clearTimeout(timer);
    timer = setTimeout(() => quietly(true), AFTER_CHANGE_MS);
  });
  document.addEventListener('visibilitychange', () => quietly(false));
  window.addEventListener('online', () => {
    lastLook = 0;
    quietly(false);
  });
  quietly(false);
}
