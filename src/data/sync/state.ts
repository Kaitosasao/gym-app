import type { Timestamp } from '@/domain/types';
import { db, withDatabase } from '../db';
import { Live } from '../live';
import { NOTHING_SHARED, type Kind, type Share, type ShareGroup } from './kinds';
import type { RemoteRow, SyncTrouble } from './remote';

/** What this device knows about syncing. Never leaves the device and isn't in a backup. */
export interface SyncInfo {
  /** The one account this phone's data belongs to. Null until the first sync. */
  accountId: string | null;
  share: Share;
  /** The last synced_at seen. Null means: get everything. */
  cursor: string | null;
  /** The kinds of records that the last full download knew about. */
  kinds: Kind[];
  /** The first upload is done, so from now on this is an ordinary sync. */
  started: boolean;
  lastSyncAt: Timestamp | null;
  trouble: { kind: SyncTrouble; message: string } | null;
  /** Photos whose pictures couldn't be downloaded yet. */
  waiting: RemoteRow[];
  /** Groups just switched on, whose data inside workouts still has to be sent. */
  resend: ShareGroup[];
}

const EMPTY: SyncInfo = {
  accountId: null,
  share: NOTHING_SHARED,
  cursor: null,
  kinds: [],
  started: false,
  lastSyncAt: null,
  trouble: null,
  waiting: [],
  resend: [],
};

export async function readSyncInfo(): Promise<SyncInfo> {
  const { id: _id, ...saved } = (await db.syncState.get('sync')) ?? { id: 'sync' };
  return { ...EMPTY, ...(saved as Partial<SyncInfo>), share: { ...NOTHING_SHARED, ...(saved.share as Partial<Share> | undefined) } };
}

export const syncInfoStore = new Live(readSyncInfo);

export async function changeSyncInfo(change: Partial<SyncInfo>): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.syncState, async () => {
      await db.syncState.put({ ...(await readSyncInfo()), ...change, id: 'sync' });
    }),
  );
}

/** Switch a group on or off. What was already sent stays in the account. */
export async function setShare(group: ShareGroup, on: boolean): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.syncState, async () => {
      const info = await readSyncInfo();
      const resend = info.resend.filter((g) => g !== group);
      await db.syncState.put({
        ...info,
        id: 'sync',
        share: { ...info.share, [group]: on },
        // Everything once more, because this group was skipped until now.
        ...(on ? { cursor: null, resend: [...resend, group] } : { resend }),
      });
    }),
  );
}
