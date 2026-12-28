import { attachHeart, summariseHeart, type HeartSample } from '@/domain/heart';
import type { DayKey, HealthDay, Id, Measurement, WorkoutHeart } from '@/domain/types';
import { db, withDatabase } from './db';
import { getLiving, isDeleted, living, put, putAll, remove, removeAll } from './write';

export type DayValues = Partial<Pick<HealthDay, 'restingHr' | 'hrvMs' | 'sleepMin'>>;

/**
 * Save what Google sent. A day the user typed in keeps those numbers; Google
 * only fills in what's missing there.
 */
export async function saveGoogleDays(days: ReadonlyMap<DayKey, DayValues>): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.healthDays, async () => {
      for (const [day, values] of days) {
        const old = await getLiving(db.healthDays, day);
        const next: HealthDay = old ?? { day, restingHr: null, hrvMs: null, sleepMin: null, source: 'google', updatedAt: 0 };
        const mine = next.source === 'manual';
        const pick = (key: keyof DayValues) => (mine && next[key] !== null ? next[key] : (values[key] ?? next[key]));
        const found = { restingHr: pick('restingHr'), hrvMs: pick('hrvMs'), sleepMin: pick('sleepMin') };
        // The same numbers again aren't a change.
        if (old && old.restingHr === found.restingHr && old.hrvMs === found.hrvMs && old.sleepMin === found.sleepMin) continue;
        await put(db.healthDays, { ...next, ...found });
      }
    }),
  );
}

export async function saveManualDay(day: DayKey, values: Required<DayValues>): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.healthDays, async () => {
      if (values.restingHr === null && values.hrvMs === null && values.sleepMin === null) await remove(db.healthDays, day);
      else await put(db.healthDays, { day, ...values, source: 'manual', updatedAt: 0 } satisfies HealthDay as HealthDay);
    }),
  );
}

/** Weigh-ins from Google, except on days where the user logged one here. */
export async function saveGoogleWeights(weights: ReadonlyMap<DayKey, number>): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.measurements, async () => {
      const own = new Set((await db.measurements.where('kind').equals('weight').toArray()).filter((m) => m.source === 'manual').map((m) => m.day));
      const known = new Map((await living(db.measurements)).map((m) => [m.id, m.value]));
      await putAll(
        db.measurements,
        [...weights]
          .filter(([day, value]) => !own.has(day) && known.get(`google:weight:${day}`) !== value)
          .map(([day, value]): Measurement => ({ id: `google:weight:${day}`, kind: 'weight', customName: null, day, value, note: '', source: 'google', updatedAt: 0 })),
      );
    }),
  );
}

/** Heart rate for one workout: the line, and the peak around each set. */
export async function saveWorkoutHeart(workoutId: Id, samples: readonly HeartSample[]): Promise<boolean> {
  return await withDatabase(() =>
    db.transaction('rw', db.workouts, db.workoutHearts, async () => {
      const workout = await getLiving(db.workouts, workoutId);
      if (!workout || workout.status !== 'done') return false;
      const heart = summariseHeart(workout, samples, Date.now());
      if (!heart) return false;
      await put(db.workoutHearts, heart);
      // Imported workouts don't know when each set was done.
      if (workout.source === 'app') await put(db.workouts, attachHeart(workout, samples));
      return true;
    }),
  );
}

/** Heart rate of one workout, or null. */
export async function loadWorkoutHeart(id: Id): Promise<WorkoutHeart | null> {
  return (await getLiving(db.workoutHearts, id)) ?? null;
}

export async function loadWorkoutHearts(): Promise<Map<Id, WorkoutHeart>> {
  const all = await withDatabase(() => living(db.workoutHearts));
  return new Map(all.map((h) => [h.workoutId, h]));
}

/** Remove everything that came from Google. What the user typed in stays. */
export async function deleteGoogleData(): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.healthDays, db.measurements, db.workoutHearts, db.workouts, async () => {
      await removeAll(db.healthDays, (await living(db.healthDays)).filter((d) => d.source === 'google').map((d) => d.day));
      await removeAll(db.measurements, (await living(db.measurements)).filter((m) => m.source === 'google').map((m) => m.id));
      const ids = (await living(db.workoutHearts)).map((h) => h.workoutId);
      await removeAll(db.workoutHearts, ids);
      for (const w of await db.workouts.bulkGet(ids)) {
        if (w && !isDeleted(w)) await put(db.workouts, { ...w, entries: w.entries.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, heart: null })) })) });
      }
    }),
  );
}
