import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultSettings } from '@/domain/settings';
import type { LimitRecord, Photo, RehabPlan, Workout } from '@/domain/types';
import { entry, set, workout as sample } from '../../../tests/fixtures';
import { deleteEverything, makeBackup, readBackup, restoreBackup } from '../backup';
import { db } from '../db';
import { updateSettings } from '../settings';
import { living, put, remove } from '../write';
import { compareCounts, countPending, syncNow } from './engine';
import { SyncError, type OutgoingRow, type Remote, type RemoteRow } from './remote';
import { changeSyncInfo, readSyncInfo, setShare } from './state';

/** Does what the tables, rules and trigger in supabase/migrations do. */
class FakeServer {
  rows = new Map<string, RemoteRow>();
  files = new Map<string, { full: ArrayBuffer; thumb: ArrayBuffer }>();
  clock = Date.parse('2026-01-01T00:00:00Z');
  log: string[] = [];
  /** Throw on this call. */
  failOn: string | null = null;

  remote(accountId = 'me'): Remote {
    const call = (name: string) => {
      this.log.push(name);
      if (this.failOn === name) throw new SyncError('paused', 'not answering');
    };
    const save = (row: OutgoingRow) => {
      this.clock += 1;
      this.rows.set(`${row.kind}:${row.id}`, { ...structuredClone(row), synced_at: new Date(this.clock).toISOString() });
      return { kind: row.kind, id: row.id };
    };
    return {
      accountId,
      insertMissing: async (rows) => (call('insertMissing'), rows.filter((r) => !this.rows.has(`${r.kind}:${r.id}`)).map(save)),
      push: async (rows) => {
        call('push');
        return rows
          .filter((r) => {
            const old = this.rows.get(`${r.kind}:${r.id}`);
            if (!old) return true;
            if (r.rev !== null && old.rev !== null) return r.rev > old.rev || (r.rev === old.rev && r.unsure && r.updated_at > old.updated_at);
            return r.updated_at > old.updated_at;
          })
          .map(save);
      },
      pull: async (kinds, since, limit) => {
        call('pull');
        return structuredClone([...this.rows.values()].filter((r) => kinds.includes(r.kind) && (since === null || r.synced_at >= since)).sort((a, b) => (a.synced_at < b.synced_at ? -1 : 1)).slice(0, limit));
      },
      counts: async () => {
        const out: Record<string, number> = {};
        for (const r of this.rows.values()) if (r.deleted_at === null) out[r.kind] = (out[r.kind] ?? 0) + 1;
        return out;
      },
      uploadPhoto: async (id, full, thumb) => (call('uploadPhoto'), void this.files.set(id, { full, thumb })),
      downloadPhoto: async (id) => {
        call('downloadPhoto');
        const f = this.files.get(id);
        if (!f) throw new SyncError('other', 'not there');
        return f;
      },
      deletePhoto: async (id) => void this.files.delete(id),
    };
  }
}

let server: FakeServer;
type Dump = Record<string, unknown[]>;

/** One database in the test, so a "device" is its contents put away and brought back. */
async function putAway(): Promise<Dump> {
  const out: Dump = {};
  for (const t of db.tables) out[t.name] = await t.toArray();
  return out;
}
async function bringBack(d: Dump | null): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await t.clear();
      await t.bulkPut(d?.[t.name] ?? []);
    }
    if (!d) await db.settings.put(defaultSettings());
  });
}

const workout = (id: string, day = '2026-01-01', kg = 60): Workout => ({ ...sample(day, [entry('bench', [set(kg, 8)])]), id, status: 'done', name: id });
const plan = (): RehabPlan => ({
  id: 'p', injury: 'x', side: null, muscles: ['quads'], surgeryDay: null, clinicianName: '', clinicianContact: '', status: 'active', nextReviewDay: null,
  phases: [{ id: 'a', name: 'a', startDay: null, endDay: null, approvedOn: null, painStop: 4, selfProgress: false, note: '', limits: [], prescriptions: [] }],
  currentPhaseId: 'a', createdAt: 1, rev: 1, unsure: false, updatedAt: 1,
});
const limit = (value: number): LimitRecord => ({
  id: 'l', planId: 'p', phaseId: 'a', order: 0, rev: 1, unsure: false, updatedAt: 1,
  limit: { id: 'l', type: 'maxLoad', exerciseId: 'squat', muscle: null, value, note: '', createdAt: 1 },
});
const photo = (id: string): Photo => ({ id, day: '2026-01-01', angle: 'front', note: '', bringUp: [], width: 1, height: 1, mime: 'image/jpeg', thumb: new Uint8Array([1]).buffer, createdAt: 1, updatedAt: 1 });
const sync = (account = 'me') => syncNow(server.remote(account));

beforeEach(async () => {
  server = new FakeServer();
  await bringBack(null);
});

describe('the first sync', () => {
  it('sends everything before it gets anything, and shows the same counts', async () => {
    await db.workouts.bulkPut([workout('a'), workout('b')]);
    const before = await db.workouts.toArray();
    expect((await sync()).sent).toBe(3);
    expect(server.log.slice(0, 2)).toEqual(['insertMissing', 'pull']);
    expect(await db.workouts.toArray()).toEqual(before);
    expect((await compareCounts(server.remote())).find((c) => c.kind === 'workouts')).toEqual({ kind: 'workouts', here: 2, there: 2 });
    expect(await countPending()).toBe(0);
  });

  it('never empties a phone because the server is empty', async () => {
    await db.workouts.put(workout('a'));
    await sync();
    server.rows.clear();
    await changeSyncInfo({ cursor: null });
    await sync();
    expect(await db.workouts.count()).toBe(1);
  });

  it('gives a new phone everything, and joins two phones that both have data', async () => {
    await db.workouts.put(workout('a'));
    await sync();
    await bringBack(null);
    await db.workouts.put(workout('b'));
    await sync();
    expect((await db.workouts.toArray()).map((w) => w.id).sort()).toEqual(['a', 'b']);
    expect([...server.rows.keys()].filter((k) => k.startsWith('workouts')).sort()).toEqual(['workouts:a', 'workouts:b']);
  });

  it('changes nothing on the phone when the server stops answering, and goes on later', async () => {
    await db.workouts.put(workout('a'));
    const before = await db.workouts.toArray();
    for (const call of ['insertMissing', 'pull', 'push']) {
      server.failOn = call;
      if (call === 'push') await put(db.workouts, workout('c'));
      await expect(sync()).rejects.toThrow('not answering');
      expect(await db.workouts.where('id').equals('a').toArray()).toEqual(before);
    }
    server.failOn = null;
    await sync();
    expect(server.rows.has('workouts:c')).toBe(true);
  });

  it('refuses a second account on the same phone', async () => {
    await db.workouts.put(workout('a'));
    await sync();
    const calls = server.log.length;
    await expect(sync('someone-else')).rejects.toThrow('another account');
    expect(server.log.length).toBe(calls);
  });
});

describe('two devices', () => {
  /** Both have the same data and are up to date. */
  async function pair(prepare: () => Promise<void>): Promise<[Dump, Dump]> {
    await prepare();
    await sync();
    const one = await putAway();
    await bringBack(null);
    const [state] = one.syncState as { share: never }[];
    await changeSyncInfo({ share: state!.share });
    await sync();
    return [one, await putAway()];
  }

  it('lets the newest change win', async () => {
    const [one, two] = await pair(async () => void (await db.workouts.put(workout('a'))));
    await bringBack(one);
    await put(db.workouts, { ...workout('a'), name: 'older change' });
    const oneChanged = await putAway();
    await bringBack(two);
    await db.workouts.put({ ...workout('a'), name: 'newer change', updatedAt: Date.now() + 5000 });
    await sync();
    await bringBack(oneChanged);
    await sync();
    expect((await db.workouts.get('a'))?.name).toBe('newer change');
    expect(server.rows.get('workouts:a')?.data).toMatchObject({ name: 'newer change' });
  });

  it('passes on a delete, and an Undo after it', async () => {
    const [one, two] = await pair(async () => void (await db.workouts.put(workout('a'))));
    await bringBack(one);
    await remove(db.workouts, 'a');
    await sync();
    const oneAfter = await putAway();
    await bringBack(two);
    await sync();
    expect(await living(db.workouts)).toEqual([]);
    const twoAfter = await putAway();
    await bringBack(oneAfter);
    await put(db.workouts, workout('a'));
    await sync();
    await bringBack(twoAfter);
    await sync();
    expect(await living(db.workouts)).toHaveLength(1);
  });

  it('keeps a running workout on its own device until it’s finished', async () => {
    await db.workouts.put({ ...workout('live'), status: 'active' });
    await sync();
    expect(server.rows.has('workouts:live')).toBe(false);
    await put(db.workouts, workout('live'));
    await sync();
    expect(server.rows.has('workouts:live')).toBe(true);
  });

  it('merges settings per field and never sends what’s about this phone', async () => {
    const [one, two] = await pair(async () => void (await updateSettings({ name: 'Somebody', googleClientId: 'secret-ish', workoutsPerWeek: 4 })));
    expect(JSON.stringify([...server.rows.values()])).not.toMatch(/Somebody|secret-ish/);
    await bringBack(one);
    await updateSettings({ idleMinutes: 20 });
    await sync();
    await bringBack(two);
    await updateSettings({ autoRest: false });
    await sync();
    expect(await db.settings.get('app')).toMatchObject({ idleMinutes: 20, autoRest: false, workoutsPerWeek: 4, name: '' });
    await bringBack(one);
    await sync();
    expect(await db.settings.get('app')).toMatchObject({ autoRest: false, name: 'Somebody' });
  });

  it('keeps one of two ids for the same imported workout', async () => {
    const imported = (id: string) => ({ ...workout(id), importKey: 'strong:1', source: 'strong' as const });
    await db.workouts.put(imported('zz'));
    await sync();
    await bringBack(null);
    await db.workouts.put(imported('aa'));
    await sync();
    expect((await living(db.workouts)).map((w) => w.id)).toEqual(['aa']);
    expect(server.rows.get('workouts:zz')?.deleted_at).toBeTypeOf('number');
  });

  it('makes a restored backup count on the other device too', async () => {
    await db.workouts.bulkPut([workout('a'), workout('b')]);
    const file = await makeBackup(false);
    const [one, two] = await pair(async () => void (await put(db.workouts, workout('c'))));
    await bringBack(one);
    await restoreBackup(await readBackup(file));
    await sync();
    await bringBack(two);
    await sync();
    expect((await living(db.workouts)).map((w) => w.id).sort()).toEqual(['a', 'b']);
  });

  describe('limits', () => {
    const shared = () => changeSyncInfo({ share: { photos: false, body: false, health: false, rehab: true } });
    const start = () =>
      pair(async () => {
        await shared();
        await db.rehabPlans.put(plan());
        await db.rehabLimits.put(limit(50));
      });
    const change = async (value: number) => {
      const old = (await db.rehabLimits.get('l')) as LimitRecord;
      await put(db.rehabLimits, { ...old, rev: old.rev + 1, unsure: false, limit: { ...old.limit, value } });
    };
    const value = async () => [(await db.rehabLimits.get('l'))?.limit.value, (await db.rehabLimits.get('l'))?.unsure];

    it('a clinician’s OK for more sticks, on every device', async () => {
      const [one, two] = await start();
      await bringBack(one);
      await change(80);
      await sync();
      await bringBack(two);
      await sync();
      expect(await value()).toEqual([80, false]);
    });

    it('the stricter one counts if two devices changed the same version, until it’s looked at', async () => {
      const [one, two] = await start();
      await bringBack(two);
      await change(30);
      await sync();
      const twoAfter = await putAway();
      await bringBack(one);
      await change(80);
      await sync();
      expect(await value()).toEqual([30, true]);
      // The user says 80 is right after all.
      await change(80);
      await sync();
      await bringBack(twoAfter);
      await sync();
      expect(await value()).toEqual([80, false]);
    });
  });
});

describe('private groups', () => {
  it('sends nothing private until it’s switched on, and everything after that', async () => {
    const w = workout('a');
    w.painAfter = 6;
    w.entries[0]!.sets[0] = { ...w.entries[0]!.sets[0]!, pain: 7, heart: { peak: 171, after60: null } };
    await db.workouts.put(w);
    await db.measurements.put({ id: 'm', kind: 'weight', customName: null, day: '2026-01-01', value: 70, note: '', source: 'manual', updatedAt: 1 });
    await db.healthDays.put({ day: '2026-01-01', restingHr: 51, hrvMs: null, sleepMin: null, source: 'manual', updatedAt: 1 });
    await db.injuries.put({ id: 'i', name: 'private', side: null, sinceDay: null, note: '', updatedAt: 1 });
    await sync();
    expect([...server.rows.keys()].sort()).toEqual(['settings:app', 'workouts:a']);
    expect(JSON.stringify(server.rows.get('workouts:a')?.data)).not.toMatch(/"peak"|"pain":7|"painAfter":6/);
    expect(await db.workouts.get('a')).toEqual(w);

    await setShare('health', true);
    await setShare('rehab', true);
    await sync();
    expect([...server.rows.keys()].sort()).toEqual(['healthDays:2026-01-01', 'injuries:i', 'settings:app', 'workouts:a']);
    expect(JSON.stringify(server.rows.get('workouts:a'))).toMatch(/"peak":171/);
  });

  it('a device that doesn’t share pain can’t wipe it from one that does', async () => {
    const w = { ...workout('a'), painAfter: 6 };
    await db.workouts.put(w);
    await changeSyncInfo({ share: { photos: false, body: false, health: true, rehab: true } });
    await sync();
    const one = await putAway();
    await bringBack(null);
    await sync();
    await put(db.workouts, { ...((await db.workouts.get('a')) as Workout), name: 'renamed' });
    await sync();
    expect(server.rows.get('workouts:a')?.data.painAfter).toBeNull();
    await bringBack(one);
    await sync();
    expect(await db.workouts.get('a')).toMatchObject({ name: 'renamed', painAfter: 6 });
    // It put the whole one back, and after that it's quiet.
    expect(server.rows.get('workouts:a')?.data.painAfter).toBe(6);
    expect(await sync()).toEqual({ sent: 0, received: 0 });
  });

  it('gets a group it skipped before, after it’s switched on', async () => {
    await changeSyncInfo({ share: { photos: false, body: true, health: false, rehab: false } });
    await db.measurements.put({ id: 'm', kind: 'weight', customName: null, day: '2026-01-01', value: 70, note: '', source: 'manual', updatedAt: 1 });
    await sync();
    await bringBack(null);
    await sync();
    expect(await db.measurements.count()).toBe(0);
    await setShare('body', true);
    await sync();
    expect(await db.measurements.count()).toBe(1);
  });

  it('gets everything once more after an update that adds kinds of records', async () => {
    await db.goals.put({ id: 'g', muscle: 'chest', type: 'general', updatedAt: 1 } as never);
    await sync();
    await db.goals.clear();
    const { kinds } = await readSyncInfo();
    await changeSyncInfo({ kinds: kinds.filter((k) => k !== 'goals') });
    await sync();
    expect(await db.goals.count()).toBe(1);
  });
});

describe('photos', () => {
  const on = () => changeSyncInfo({ share: { photos: true, body: false, health: false, rehab: false } });
  const add = async (id: string) => {
    await db.photos.put(photo(id));
    await db.photoData.put({ id, bytes: new Uint8Array([1, 2, 3]).buffer });
  };

  it('sends the picture before the record, and brings both to a new phone', async () => {
    await on();
    await add('f');
    await sync();
    expect(server.log[0]).toBe('uploadPhoto');
    expect(server.rows.get('photos:f')?.data.thumb).toBeUndefined();
    await bringBack(null);
    await on();
    await sync();
    expect(new Uint8Array((await db.photoData.get('f'))!.bytes)).toEqual(new Uint8Array([1, 2, 3]));
    expect((await db.photos.get('f'))!.thumb.byteLength).toBe(1);
  });

  it('doesn’t send a record whose picture failed, and tries a missing picture again', async () => {
    await on();
    await add('f');
    server.failOn = 'uploadPhoto';
    await expect(sync()).rejects.toThrow();
    expect(server.rows.has('photos:f')).toBe(false);
    server.failOn = null;
    await sync();
    const file = server.files.get('f')!;
    server.files.clear();
    await bringBack(null);
    await on();
    await sync();
    expect(await db.photos.count()).toBe(0);
    server.files.set('f', file);
    await sync();
    expect(await db.photos.count()).toBe(1);
    expect((await readSyncInfo()).waiting).toEqual([]);
  });

  it('really deletes a picture, and sends it again after Undo', async () => {
    await on();
    await add('f');
    await sync();
    await remove(db.photos, 'f');
    await db.photoData.delete('f');
    await sync();
    expect(server.files.size).toBe(0);
    await put(db.photos, photo('f'));
    await db.photoData.put({ id: 'f', bytes: new Uint8Array([1, 2, 3]).buffer });
    await sync();
    expect(server.files.size).toBe(1);
  });
});

it('after “Delete all my data” the account still has everything', async () => {
  await db.workouts.put(workout('a'));
  await sync();
  await deleteEverything();
  await db.settings.put(defaultSettings());
  await sync();
  expect(await db.workouts.count()).toBe(1);
});
