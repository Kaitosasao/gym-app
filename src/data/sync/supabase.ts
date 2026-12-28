import type { SupabaseClient } from '@supabase/supabase-js';
import type { Id } from '@/domain/types';
import { SyncError, type Accepted, type OutgoingRow, type Remote, type RemoteRow } from './remote';

/** The server side of syncing, on Supabase. Nothing else in the app knows which service it is. */

const PAUSED =
  'The sync server isn’t answering. A free one pauses when it isn’t used for a week. Open your project on supabase.com and tap Restore. Everything on this phone is safe and keeps working.';

/** Turns whatever went wrong into something the user can act on. */
export function troubleFrom(error: { message?: string; status?: number | string; statusCode?: number | string; code?: string } | null, status = 0): SyncError {
  const at = Number(error?.status ?? error?.statusCode ?? status) || status;
  const text = error?.message ?? '';
  if (globalThis.navigator?.onLine === false) return new SyncError('offline', 'No internet. Your changes are safe here and sync later.');
  if (at === 401 || /jwt|not authenticated/i.test(text)) return new SyncError('signedOut', 'You’re signed out. Sign in again to go on syncing.');
  if (error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === 'PGRST202') return new SyncError('other', 'The sync server isn’t set up yet: its tables are missing. Run the setup script again.');
  if (at === 0 || at === 540 || at >= 500 || /failed to fetch|load failed|network/i.test(text)) return new SyncError('paused', PAUSED);
  return new SyncError('other', `The sync server said no: ${text.slice(0, 160) || at}`);
}

const COLUMNS = 'kind,id,data,updated_at,rev,unsure,deleted_at,synced_at';

export function supabaseRemote(client: SupabaseClient, accountId: string): Remote {
  const path = (id: Id, thumb: boolean) => `${accountId}/${encodeURIComponent(id)}${thumb ? '.small' : ''}.jpg`;
  const files = client.storage.from('photos');

  const upsert = async (rows: readonly OutgoingRow[], ignoreDuplicates: boolean): Promise<Accepted[]> => {
    const { data, error, status } = await client
      .from('records')
      .upsert(rows.map((r) => ({ ...r, user_id: accountId })), { onConflict: 'user_id,kind,id', ignoreDuplicates })
      .select('kind,id');
    if (error) throw troubleFrom(error, status);
    return data as Accepted[];
  };

  return {
    accountId,
    insertMissing: (rows) => upsert(rows, true),
    push: (rows) => upsert(rows, false),
    async pull(kinds, since, limit) {
      let query = client.from('records').select(COLUMNS).in('kind', [...kinds]);
      if (since !== null) query = query.gte('synced_at', since);
      const { data, error, status } = await query.order('synced_at').order('kind').order('id').limit(limit);
      if (error) throw troubleFrom(error, status);
      return data as unknown as RemoteRow[];
    },
    async counts() {
      const { data, error, status } = await client.rpc('record_counts');
      if (error) throw troubleFrom(error, status);
      return Object.fromEntries((data as { kind: string; count: number }[]).map((r) => [r.kind, Number(r.count)]));
    },
    async uploadPhoto(id, full, thumb) {
      for (const [bytes, small] of [[full, false], [thumb, true]] as const) {
        const { error } = await files.upload(path(id, small), new Blob([bytes], { type: 'image/jpeg' }), { contentType: 'image/jpeg', upsert: true });
        if (error) throw troubleFrom(error);
      }
    },
    async downloadPhoto(id) {
      const get = async (small: boolean) => {
        const { data, error } = await files.download(path(id, small));
        if (error) throw missingFile(error) ? new SyncError('other', 'A photo isn’t in the account yet.') : troubleFrom(error);
        return await data.arrayBuffer();
      };
      return { full: await get(false), thumb: await get(true) };
    },
    async deletePhoto(id) {
      const { error } = await files.remove([path(id, false), path(id, true)]);
      if (error) throw troubleFrom(error);
    },
  };
}

const missingFile = (error: { message: string; status?: number | undefined; statusCode?: string | undefined }): boolean =>
  error.status === 404 || error.status === 400 || error.statusCode === '404' || /not found/i.test(error.message);
