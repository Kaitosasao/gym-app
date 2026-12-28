import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { Dexie } from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultSettings } from '@/domain/settings';
import type { LimitRecord, RehabLimit } from '@/domain/types';

/**
 * The database as version 1 of the app left it, with every table filled and
 * some odd cases. It was written with the code of that version. Never make this
 * file again: it stands for data that's on someone's phone.
 */
const V1 = JSON.parse(readFileSync('tests/data/v1-database.json', 'utf8'), (_k, v) =>
  v && typeof v === 'object' && typeof v.$bytes === 'string' ? new Uint8Array(Buffer.from(v.$bytes, 'base64')).buffer : v,
) as Record<string, Record<string, unknown>[]>;

/** Exactly what version 1 declared. */
const V1_STORES = {
  workouts: 'id, status, day, startedAt, routineId, importKey, *exerciseIds',
  routines: 'id, order',
  exercises: 'id',
  exercisePrefs: 'exerciseId',
  goals: 'id, muscle',
  measurements: 'id, kind, day',
  photos: 'id, day',
  photoData: 'id',
  healthDays: 'day',
  workoutHearts: 'workoutId',
  rehabPlans: 'id, status',
  checkIns: 'id, planId, day',
  rehabFlags: 'id, planId',
  milestones: 'id, planId, day',
  reviews: 'id, planId, day',
  audit: 'id, planId, at',
  settings: 'id',
  suggestionLog: 'id, exerciseId, at',
};

const { DB_NAME } = await import('@/config');
const { db } = await import('./db');
const { oldData, upgradeTables } = await import('./upgrade');
const { makeBackup, readBackup, restoreBackup } = await import('./backup');
const { openData } = await import('./boot');
const { snapshot } = await import('./live');
const { plansStore } = await import('./stores');

async function makeV1(): Promise<Dexie> {
  const old = new Dexie(DB_NAME);
  old.version(1).stores(V1_STORES);
  await old.open();
  await old.transaction('rw', old.tables, async () => {
    for (const [name, rows] of Object.entries(V1)) await old.table(name).bulkPut(structuredClone(rows));
  });
  return old;
}

const readable = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_k, v) => (v instanceof ArrayBuffer ? `bytes:${Buffer.from(v).toString('base64')}` : v)));
const ADDED = ['updatedAt', 'rev', 'unsure'];
const keyOf: Record<string, string> = { exercisePrefs: 'exerciseId', healthDays: 'day', workoutHearts: 'workoutId' };

/** Every old value is still there, and nothing was added but what's expected. */
async function compare(): Promise<void> {
  for (const [name, rows] of Object.entries(V1)) {
    const key = keyOf[name] ?? 'id';
    expect(await db.table(name).count(), name).toBe(rows.length);
    for (const row of rows) {
      const now = readable(await db.table(name).get(row[key] as string)) as Record<string, unknown>;
      const want = readable(row) as Record<string, unknown>;
      if (name === 'rehabPlans') want.phases = (want.phases as object[]).map((p) => ({ ...p, limits: [] }));
      expect(now, `${name} ${String(row[key])}`).toMatchObject(want);
      const added = Object.keys(now).filter((k) => !(k in want));
      expect(added.filter((k) => !ADDED.includes(k) && !(name === 'settings' && k in defaultSettings())), name).toEqual([]);
      if (name !== 'photoData') expect(typeof now.updatedAt, name).toBe('number');
    }
  }
  const limits = (await db.rehabLimits.toArray()) as LimitRecord[];
  const want = (V1.rehabPlans ?? []).flatMap((p) =>
    (p.phases as { id: string; limits: RehabLimit[] }[]).flatMap((ph) => ph.limits.map((l) => ({ plan: p.id, phase: ph.id, limit: l }))),
  );
  expect(limits).toHaveLength(want.length);
  for (const w of want) {
    expect(limits.find((l) => l.planId === w.plan && l.phaseId === w.phase && l.limit.id === w.limit.id)?.limit).toEqual(w.limit);
  }
}

beforeEach(async () => {
  db.close();
  await Dexie.delete(DB_NAME);
});
afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

describe('upgrading version 1', () => {
  it('covers every table of version 1', () => {
    expect(Object.keys(V1).sort()).toEqual(Object.keys(V1_STORES).sort());
    for (const [name, rows] of Object.entries(V1)) expect(rows.length, name).toBeGreaterThan(0);
  });

  it('keeps every record and every value', async () => {
    (await makeV1()).close();
    await db.open();
    expect(db.verno).toBe(2);
    await compare();
  });

  it('gives the screens the same plans as before', async () => {
    (await makeV1()).close();
    await openData();
    await plansStore.restart();
    await vi.waitFor(() => expect(snapshot(plansStore)).toHaveLength(V1.rehabPlans!.length));
    for (const plan of V1.rehabPlans!) {
      expect(snapshot(plansStore).find((p) => p.id === plan.id)).toMatchObject(readable(plan) as object);
    }
  });

  it('changes nothing when it stops halfway, and works the next time', async () => {
    (await makeV1()).close();
    const real = db.Table.prototype.bulkPut;
    const broken = vi.spyOn(db.Table.prototype, 'bulkPut').mockImplementation(function (this: { name: string }, ...args: unknown[]) {
      if (this.name === 'rehabLimits') return Dexie.Promise.reject(new Error('The phone ran out of space')) as never;
      return real.apply(this as never, args as never) as never;
    });
    await expect(db.open()).rejects.toThrow();
    db.close();
    broken.mockRestore();
    const still = await oldData();
    expect(still).not.toBeNull();
    for (const [name, rows] of Object.entries(V1)) {
      const now = await still!.table(name).toArray();
      expect(now, name).toHaveLength(rows.length);
      expect(readable(now), name).toEqual(expect.arrayContaining(readable(rows) as unknown[]));
    }
    still!.close();
    await db.open();
    await compare();
  });

  it('upgrades while the old version is still open somewhere else', async () => {
    const other = await makeV1();
    expect(other.isOpen()).toBe(true);
    await db.open();
    await compare();
    expect(other.isOpen()).toBe(false);
  });

  it('upgrades once when two windows open the new version together', async () => {
    (await makeV1()).close();
    const { GymDatabase } = await import('./db');
    const second = new GymDatabase();
    await Promise.all([db.open(), second.open()]);
    await compare();
    second.close();
  });

  it('can save the old data before anything is changed, and that file restores', async () => {
    (await makeV1()).close();
    const old = (await oldData())!;
    const file = await makeBackup(true, old);
    expect(old.verno).toBe(1);
    old.close();
    await Dexie.delete(DB_NAME);
    await openData();
    const backup = await readBackup(file);
    expect(backup).toMatchObject({ photos: 2, workouts: V1.workouts!.filter((w) => w.status === 'done').length });
    await restoreBackup(backup);
    const settings = V1.settings![0]!;
    const keep = settings.lastBackupAt;
    settings.lastBackupAt = backup.createdAt;
    await compare();
    settings.lastBackupAt = keep;
  });

  it('finds nothing to upgrade on a new phone or after the upgrade', async () => {
    expect(await oldData()).toBeNull();
    await db.open();
    db.close();
    expect(await oldData()).toBeNull();
  });

  it('does nothing to files that are upgraded already', () => {
    const once = upgradeTables(structuredClone(V1));
    expect(readable({ ...upgradeTables({ ...once }), rehabLimits: null })).toEqual(readable({ ...once, rehabLimits: null }));
  });
});
