import type { Table } from 'dexie';
import {
  DEVICE_SETTINGS,
  keepDeviceSettings,
  keepPrivateParts,
  mergeFields,
  mergeHealthDay,
  mergeLimit,
  mergePlan,
  newest,
  stable,
  withoutPrivateParts,
  type PrivatePart,
  type Rec,
} from '@/domain/merge';
import { defaultSettings } from '@/domain/settings';
import type { HealthDay, LimitRecord, Photo, RehabPlan, Settings, Workout } from '@/domain/types';
import { isValidRow } from '../backup';
import { db, withDatabase, type SyncMark } from '../db';
import { isDeleted, living, nextStamp } from '../write';
import { KIND_GROUP, KINDS, kindsFor, VERSIONED, type Kind, type Share } from './kinds';
import { SyncError, type OutgoingRow, type Remote, type RemoteRow } from './remote';
import { changeSyncInfo, readSyncInfo } from './state';

/**
 * Syncing. The phone stays the source for every screen: changes are saved here
 * first and sent afterwards. Order of a round: get what's new and merge it, then
 * send what's still different. The very first time it sends before it gets, so
 * nothing on the phone can be replaced before the server has a copy. A record
 * that's missing on the server never means "delete it here".
 */

type Row = Record<string, unknown> & Rec;

const PAGE = 500;
const BATCH_ROWS = 200;
const BATCH_CHARS = 1_500_000;
/** Look back a little: a slow write can get an earlier time than one that's already visible. */
const OVERLAP_MS = 60_000;
/** Which private parts were left out, so a device that has them knows to keep its own. */
const LEFT_OUT = '~without';

const tableOf = (kind: Kind) => db.table(kind) as Table<Row, string>;
const keyOf = (kind: Kind): string => db.table(kind).schema.primKey.keyPath as string;
const markKey = (kind: string, id: string): string => `${kind}:${id}`;
const fileKey = (id: string): string => `files:${id}`;
const isKind = (kind: string): kind is Kind => (KINDS as string[]).includes(kind);
/** A running workout stays here until it's finished. */
const staysHere = (kind: Kind, row: Row): boolean => kind === 'workouts' && !isDeleted(row) && row.status !== 'done';

const missingParts = (share: Share): PrivatePart[] => (['health', 'rehab'] as const).filter((g) => !share[g]);

/** A record the way it's sent. */
export function outgoing(kind: Kind, row: Row, share: Share): OutgoingRow {
  const id = row[keyOf(kind)] as string;
  const base = {
    kind,
    id,
    updated_at: row.updatedAt,
    rev: VERSIONED.has(kind) ? Number(row.rev ?? 1) : null,
    unsure: row.unsure === true,
    deleted_at: row.deletedAt ?? null,
  };
  if (isDeleted(row)) return { ...base, data: {} };
  let data: Record<string, unknown> = { ...row };
  if (kind === 'settings') for (const key of DEVICE_SETTINGS) delete data[key];
  if (kind === 'photos') delete data.thumb;
  if (kind === 'workouts') {
    const without = missingParts(share);
    data = { ...withoutPrivateParts(row as unknown as Workout, share) };
    if (without.length > 0) data[LEFT_OUT] = without;
  }
  return { ...base, data };
}

/** The server's version as a record of this phone, or null if it makes no sense. */
export function incoming(row: RemoteRow): { record: Row; without: PrivatePart[] } | null {
  const kind = row.kind as Kind;
  const key = keyOf(kind);
  if (row.deleted_at !== null) {
    return { record: { [key]: row.id, updatedAt: row.updated_at, deletedAt: row.deleted_at, ...(row.rev === null ? {} : { rev: row.rev }) }, without: [] };
  }
  const { [LEFT_OUT]: left, ...data } = row.data;
  const record = { ...data, [key]: row.id, updatedAt: row.updated_at } as Row;
  if (kind !== 'photos' && !isValidRow(kind, record)) return null;
  if (kind === 'workouts' && record.status !== 'done') return null;
  return { record, without: Array.isArray(left) ? (left as PrivatePart[]) : [] };
}

interface Outcome {
  record: Row;
  extra?: Row;
  /** The server has to hear about it. */
  send: boolean;
}

/** Puts the phone's version and the server's version together. */
export function reconcile(kind: Kind, mine: Row | undefined, theirs: Row, without: readonly PrivatePart[], share: Share): Outcome {
  if (kind === 'settings') {
    const own = (mine ?? defaultSettings()) as Settings & Row;
    const merged = keepDeviceSettings(mergeFields(own, theirs as Settings & Row), own) as Settings & Row;
    return settle(kind, merged, theirs, share);
  }
  if (!mine) return { record: theirs, send: false };
  switch (kind) {
    case 'exercisePrefs':
      return settle(kind, mergeFields(mine, theirs), theirs, share);
    case 'healthDays':
      return settle(kind, mergeHealthDay(mine as HealthDay & Row, theirs as HealthDay & Row) as HealthDay & Row, theirs, share);
    case 'rehabPlans':
      return settle(kind, mergePlan(mine as unknown as RehabPlan, theirs as unknown as RehabPlan) as unknown as Row, theirs, share);
    case 'rehabLimits': {
      const m = mergeLimit(mine as unknown as LimitRecord, theirs as unknown as LimitRecord);
      const out = settle(kind, m.record as unknown as Row, theirs, share);
      return m.extra ? { ...out, extra: m.extra as unknown as Row } : out;
    }
    case 'workouts': {
      // A workout that's running here was never sent, so nobody else can know it.
      if (staysHere(kind, mine)) return { record: mine, send: false };
      const winner = newest(mine, theirs);
      if (winner === mine && mine.updatedAt !== theirs.updatedAt) return { record: mine, send: true };
      if (isDeleted(theirs) || isDeleted(mine)) return { record: theirs, send: false };
      const full = keepPrivateParts(theirs as unknown as Workout, mine as unknown as Workout, without) as unknown as Row;
      // The server's copy lacks heart rate or pain that this phone has and may share: send it whole again.
      const left = missingParts(share);
      const heals = left.length < without.length && left.every((g) => without.includes(g)) && stable(full) !== stable(theirs);
      return heals ? { record: { ...full, updatedAt: theirs.updatedAt + 1 }, send: true } : { record: full, send: false };
    }
    case 'photos': {
      const winner = newest(mine, isDeleted(theirs) ? theirs : { ...theirs, thumb: mine.thumb });
      return winner === mine ? { record: mine, send: mine.updatedAt !== theirs.updatedAt } : { record: winner, send: false };
    }
    default: {
      const winner = newest(mine, theirs);
      return { record: winner, send: winner === mine && mine.updatedAt !== theirs.updatedAt };
    }
  }
}

/** If the outcome isn't what the server has, it gets a later time so it counts there too. */
function settle(kind: Kind, merged: Row, theirs: Row, share: Share): Outcome {
  const plain = (r: Row) => {
    const { updatedAt: _at, ...rest } = isDeleted(r) ? { updatedAt: 0, deleted: true, rev: r.rev } : (outgoing(kind, r, share).data as Row);
    return stable(rest);
  };
  if (plain(merged) === plain(theirs)) return { record: { ...merged, updatedAt: theirs.updatedAt }, send: false };
  return { record: { ...merged, updatedAt: Math.max(merged.updatedAt, theirs.updatedAt + 1) }, send: true };
}

// ---------------------------------------------------------------- sending

/** Records the server doesn't have in this version. */
async function pending(kinds: readonly Kind[]): Promise<{ kind: Kind; row: Row }[]> {
  const marks = new Map((await db.syncMarks.toArray()).map((m) => [m.key, m.updatedAt]));
  const out: { kind: Kind; row: Row }[] = [];
  for (const kind of kinds) {
    const key = keyOf(kind);
    for (const row of await tableOf(kind).toArray()) {
      const known = marks.get(markKey(kind, row[key] as string));
      if (staysHere(kind, row) || known === row.updatedAt) continue;
      // Made and deleted before the server ever heard of it.
      if (known === undefined && isDeleted(row)) continue;
      out.push({ kind, row });
    }
  }
  return out;
}

export async function countPending(): Promise<number> {
  const { share, accountId } = await readSyncInfo();
  return accountId === null ? 0 : (await pending(kindsFor(share))).length;
}

function* batches(rows: readonly OutgoingRow[]): Generator<OutgoingRow[]> {
  let batch: OutgoingRow[] = [];
  let size = 0;
  for (const row of rows) {
    const chars = JSON.stringify(row).length;
    if (batch.length > 0 && (batch.length >= BATCH_ROWS || size + chars > BATCH_CHARS)) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(row);
    size += chars;
  }
  if (batch.length > 0) yield batch;
}

const markRows = (rows: readonly OutgoingRow[]): SyncMark[] => rows.map((r) => ({ key: markKey(r.kind, r.id), updatedAt: r.updated_at }));

/** Returns how many the server took, and whether it refused some because it has something newer. */
async function send(remote: Remote, share: Share, first: boolean): Promise<{ sent: number; refused: boolean }> {
  const waiting = await withDatabase(() => pending(kindsFor(share)));
  let refused = false;
  let sent = 0;
  const photoTrouble: unknown[] = [];
  const ready: OutgoingRow[] = [];
  for (const { kind, row } of waiting) {
    // The picture goes before the record that points to it.
    if (kind === 'photos' && !isDeleted(row)) {
      try {
        if (!(await uploadFiles(remote, row as unknown as Photo))) continue;
      } catch (error) {
        photoTrouble.push(error);
        continue;
      }
    }
    ready.push(outgoing(kind, row, share));
  }
  for (const batch of batches(ready)) {
    const taken = first ? await remote.insertMissing(batch) : await remote.push(batch);
    const ok = new Set(taken.map((t) => markKey(t.kind, t.id)));
    const accepted = batch.filter((r) => ok.has(markKey(r.kind, r.id)));
    sent += accepted.length;
    if (accepted.length < batch.length) refused = true;
    await sameAccount(remote);
    // The picture of a deleted photo goes too. Without a mark that's tried again next time.
    const gone = accepted.filter((r) => r.kind === 'photos' && r.deleted_at !== null);
    await withDatabase(() => db.syncMarks.bulkPut(markRows(accepted.filter((r) => !gone.includes(r)))));
    for (const r of gone) {
      await remote.deletePhoto(r.id);
      await withDatabase(() =>
        db.transaction('rw', db.syncMarks, async () => {
          await db.syncMarks.delete(fileKey(r.id));
          await db.syncMarks.bulkPut(markRows([r]));
        }),
      );
    }
  }
  if (photoTrouble.length > 0) throw photoTrouble[0];
  return { sent, refused };
}

async function uploadFiles(remote: Remote, photo: Photo): Promise<boolean> {
  if (await withDatabase(() => db.syncMarks.get(fileKey(photo.id)))) return true;
  const data = await withDatabase(() => db.photoData.get(photo.id));
  if (!data) return false;
  await remote.uploadPhoto(photo.id, data.bytes, photo.thumb);
  await withDatabase(() => db.syncMarks.put({ key: fileKey(photo.id), updatedAt: 0 }));
  return true;
}

// ---------------------------------------------------------------- getting

/** The data was wiped or belongs to someone else by now: stop at once. */
async function sameAccount(remote: Remote): Promise<void> {
  if ((await withDatabase(readSyncInfo)).accountId !== remote.accountId) throw new SyncError('other', 'Syncing stopped, because the data on this phone changed.');
}

/** Merge a page of records into the phone's data, all in one go. Returns how many changed here. */
async function apply(rows: readonly RemoteRow[], share: Share, files: ReadonlyMap<string, { full: ArrayBuffer; thumb: ArrayBuffer }>, everything: boolean, accountId: string): Promise<number> {
  const kinds = [...new Set(rows.map((r) => r.kind))].filter(isKind);
  let changed = 0;
  await withDatabase(() =>
    db.transaction('rw', [...kinds.map((k) => db.table(k)), db.photoData, db.syncMarks, db.syncState], async () => {
      changed = 0;
      if ((await readSyncInfo()).accountId !== accountId) throw new SyncError('other', 'Syncing stopped, because the data on this phone changed.');
      for (const row of rows) {
        if (!isKind(row.kind)) continue;
        const { kind } = row;
        const key = markKey(kind, row.id);
        const known = (await db.syncMarks.get(key))?.updatedAt;
        const table = tableOf(kind);
        const mine = await table.get(row.id);
        // Already seen, usually because this phone sent it itself.
        if (!everything && known === row.updated_at) continue;
        const arrived = incoming(row);
        if (!arrived) continue;
        let theirs = arrived.record;
        if (kind === 'photos' && !isDeleted(theirs) && !mine) {
          const file = files.get(row.id);
          if (!file) continue;
          theirs = { ...theirs, thumb: file.thumb };
        }
        const out = reconcile(kind, mine, theirs, arrived.without, share);
        // A photo that was deleted here but changed later elsewhere comes back with its picture.
        if (kind === 'photos' && !isDeleted(out.record)) {
          const file = files.get(row.id);
          if (file) {
            out.record = { ...out.record, thumb: file.thumb };
            await db.photoData.put({ id: row.id, bytes: file.full });
          } else if (!out.record.thumb) continue;
          await db.syncMarks.put({ key: fileKey(row.id), updatedAt: 0 });
        }
        if (kind === 'photos' && isDeleted(out.record)) {
          await db.photoData.delete(row.id);
          await db.syncMarks.delete(fileKey(row.id));
        }
        if (!mine || stable(plainRow(mine)) !== stable(plainRow(out.record))) changed += 1;
        await table.put(out.record);
        if (out.extra) await table.put({ ...out.extra, updatedAt: nextStamp(await table.get(out.extra.id as string)) });
        // The mark is what the server has. If the phone's version differs, it's still to be sent.
        await db.syncMarks.put({ key, updatedAt: row.updated_at });
      }
    }),
  );
  return changed;
}

const plainRow = ({ thumb: _thumb, ...rest }: Row) => rest;

/** Pictures for photos that aren't on this phone. Photos whose picture can't be had now wait. */
async function pictures(remote: Remote, rows: readonly RemoteRow[]) {
  const files = new Map<string, { full: ArrayBuffer; thumb: ArrayBuffer }>();
  const waiting: RemoteRow[] = [];
  for (const row of rows) {
    if (row.kind !== 'photos' || row.deleted_at !== null) continue;
    if (await withDatabase(() => db.photoData.get(row.id))) continue;
    try {
      files.set(row.id, await remote.downloadPhoto(row.id));
    } catch (error) {
      if (error instanceof SyncError && error.trouble !== 'other') throw error;
      waiting.push(row);
    }
  }
  return { files, waiting };
}

async function receive(remote: Remote, share: Share): Promise<number> {
  const info = await withDatabase(readSyncInfo);
  const kinds = kindsFor(share);
  // An update can add kinds of records that the older version skipped.
  const everything = info.cursor === null || kinds.some((k) => !info.kinds.includes(k));
  let since = everything ? null : new Date(Date.parse(info.cursor as string) - OVERLAP_MS).toISOString();
  let changed = 0;
  const waiting = new Map<string, RemoteRow>();
  if (info.waiting.length > 0) {
    const again = await pictures(remote, info.waiting);
    changed += await apply(info.waiting.filter((r) => again.files.has(r.id)), share, again.files, true, remote.accountId);
    for (const r of again.waiting) waiting.set(r.id, r);
  }
  for (;;) {
    const rows = await remote.pull(kinds, since, PAGE);
    if (rows.length === 0) break;
    const got = await pictures(remote, rows);
    changed += await apply(rows, share, got.files, everything, remote.accountId);
    for (const r of rows) if (r.kind === 'photos') waiting.delete(r.id);
    for (const r of got.waiting) waiting.set(r.id, r);
    const last = (rows.at(-1) as RemoteRow).synced_at;
    // A full download that's interrupted has to start over, so only an ordinary one moves along the way.
    if (!everything) await changeSyncInfo({ cursor: last, waiting: [...waiting.values()] });
    if (rows.length < PAGE) {
      since = last;
      break;
    }
    if (since === last) throw new SyncError('other', 'The server keeps sending the same records.');
    since = last;
  }
  await sameAccount(remote);
  await changeSyncInfo({ kinds, waiting: [...waiting.values()], ...(everything ? { cursor: since ?? '1970-01-01T00:00:00.000Z' } : {}) });
  return changed;
}

/**
 * The same file from Strong or Hevy, imported on two devices by an older
 * version, gave every workout two ids. Every device keeps the same one, with
 * the newest contents.
 */
async function removeDoubles(): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.workouts, async () => {
      const table = tableOf('workouts');
      const byKey = groupByKey((await living(db.workouts)).filter((w) => w.importKey !== null));
      for (const same of byKey.values()) {
        if (same.length < 2) continue;
        const [keep, ...rest] = [...same].sort((a, b) => (a.id < b.id ? -1 : 1)) as [Workout, ...Workout[]];
        const latest = same.reduce((a, b) => newest(a, b));
        if (latest !== keep) await table.put({ ...latest, id: keep.id, updatedAt: nextStamp(keep) } as unknown as Row);
        for (const w of rest) {
          const at = nextStamp(w);
          await table.put({ id: w.id, updatedAt: at, deletedAt: at });
        }
      }
    }),
  );
}

function groupByKey(workouts: readonly Workout[]): Map<string, Workout[]> {
  const out = new Map<string, Workout[]>();
  for (const w of workouts) out.set(w.importKey as string, [...(out.get(w.importKey as string) ?? []), w]);
  return out;
}

/** After switching on health or rehab, workouts that hold such data go once more, now whole. */
async function resendWorkouts(share: Share): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.workouts, db.syncState, async () => {
      const info = await readSyncInfo();
      if (!info.resend.some((g) => g === 'health' || g === 'rehab')) return;
      const nothing = { ...share, health: false, rehab: false };
      for (const w of await living(db.workouts)) {
        if (w.status !== 'done') continue;
        const whole = withoutPrivateParts(w, share);
        if (stable(whole) !== stable(withoutPrivateParts(w, nothing))) await db.workouts.put({ ...w, updatedAt: nextStamp(w) });
      }
      await db.syncState.put({ ...info, resend: [], id: 'sync' });
    }),
  );
}

// -------------------------------------------------------------- one round

export interface SyncOutcome {
  sent: number;
  received: number;
}

let running: Promise<SyncOutcome> | null = null;

/** Sync once. Calls that overlap share one round. */
export function syncNow(remote: Remote): Promise<SyncOutcome> {
  running ??= round(remote).finally(() => {
    running = null;
  });
  return running;
}

async function round(remote: Remote): Promise<SyncOutcome> {
  const info = await withDatabase(readSyncInfo);
  if (info.accountId !== null && info.accountId !== remote.accountId) {
    throw new SyncError('other', 'The data on this phone belongs to another account. Sign in with that one.');
  }
  if (info.accountId === null) await changeSyncInfo({ accountId: remote.accountId });
  const { share } = info;
  let sent = 0;
  let received = 0;
  if (!info.started) {
    sent += (await send(remote, share, true)).sent;
    await changeSyncInfo({ started: true });
  }
  // Usually one time around. More if another device sent something in between.
  for (let i = 0; i < 4; i += 1) {
    received += await receive(remote, share);
    if (i === 0) await resendWorkouts(share);
    await removeDoubles();
    const out = await send(remote, share, false);
    sent += out.sent;
    if (!out.refused) break;
  }
  await changeSyncInfo({ lastSyncAt: Date.now(), trouble: null });
  return { sent, received };
}

// ---------------------------------------------------------------- compare

export interface Compared {
  kind: Kind;
  here: number;
  there: number;
}

/** How many of each kind are on the phone and in the account. */
export async function compareCounts(remote: Remote): Promise<Compared[]> {
  const { share } = await withDatabase(readSyncInfo);
  const there = await remote.counts();
  const out: Compared[] = [];
  for (const kind of kindsFor(share)) {
    if (KIND_GROUP[kind] === undefined || kind === 'settings') continue;
    const rows = (await withDatabase(() => living(tableOf(kind)))).filter((r) => !staysHere(kind, r));
    out.push({ kind, here: rows.length, there: there[kind] ?? 0 });
  }
  return out;
}
