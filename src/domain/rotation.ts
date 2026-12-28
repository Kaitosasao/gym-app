import { daysBetween } from './dates';
import type { DayKey, Id, LibraryExercise, Muscle, Routine, Settings, Workout } from './types';
import { MUSCLES } from './types';
import { emptyVolume, volumeByMuscle, type VolumeByMuscle } from './volume';

/**
 * A rotation is a list of routines that follow each other, whatever the
 * weekday. One of them is up next. Only doing or skipping that one moves it
 * on, so doing another one twice, or something else, never breaks the order.
 */

export type RotationSettings = Pick<Settings, 'rotation' | 'rotationNext'>;

/** The routines in the rotation, in order. Deleted ones are left out. */
export function rotationRoutines(settings: Pick<Settings, 'rotation'>, routines: readonly Routine[]): Routine[] {
  return settings.rotation.flatMap((id) => routines.find((r) => r.id === id) ?? []);
}

/** The one up next, or null without a rotation. */
export function upNext(settings: RotationSettings, routines: readonly Routine[]): Routine | null {
  const list = rotationRoutines(settings, routines);
  const named = list.find((r) => r.id === settings.rotationNext);
  if (named) return named;
  // The one that was next has been deleted: take the first one after it that still exists.
  const at = settings.rotation.indexOf(settings.rotationNext ?? '');
  const after = settings.rotation.slice(at + 1);
  return list.find((r) => after.includes(r.id)) ?? list[0] ?? null;
}

/** What to change in the settings when the next one was done or skipped. */
export function moveOn(settings: RotationSettings, routines: readonly Routine[]): Pick<Settings, 'rotationNext'> {
  const list = rotationRoutines(settings, routines);
  const now = upNext(settings, routines);
  if (!now) return { rotationNext: null };
  return { rotationNext: (list[(list.indexOf(now) + 1) % list.length] as Routine).id };
}

/** Does finishing this routine move the rotation on? Only if it was up next. */
export const isUpNext = (settings: RotationSettings, routines: readonly Routine[], routineId: Id | null): boolean =>
  routineId !== null && upNext(settings, routines)?.id === routineId;

/** Workouts a week the user wants, or null if they never said. */
export const wantedPerWeek = (settings: Pick<Settings, 'workoutsPerWeek'>, routines: readonly Routine[]): number | null =>
  settings.workoutsPerWeek ?? (new Set(routines.flatMap((r) => r.weekdays)).size || null);

const scale = (volume: VolumeByMuscle, by: number): VolumeByMuscle => {
  const out = emptyVolume();
  for (const m of MUSCLES) out[m] = { total: volume[m].total * by, direct: volume[m].direct * by };
  return out;
};

/** The average week the rotation gives per muscle, before anything is trained. */
export function plannedWeek(
  rotation: readonly Routine[],
  exercises: ReadonlyMap<Id, LibraryExercise>,
  perWeek: number,
): VolumeByMuscle {
  const total = emptyVolume();
  for (const item of rotation.flatMap((r) => r.items)) {
    for (const [muscle, weight] of Object.entries(exercises.get(item.exerciseId)?.muscles ?? {}) as [Muscle, number][]) {
      total[muscle].total += item.sets * weight;
      if (weight >= 1) total[muscle].direct += item.sets;
    }
  }
  return rotation.length === 0 ? total : scale(total, perWeek / rotation.length);
}

/**
 * The last time every routine in the rotation was done: from the first of
 * them to the last, everything in between included. null until that happened.
 */
export function lastRotation(
  rotation: readonly Routine[],
  /** Finished, any order. */
  workouts: readonly Workout[],
): { from: DayKey; to: DayKey; weeks: number; workouts: Workout[] } | null {
  if (rotation.length === 0) return null;
  const sorted = [...workouts].sort((a, b) => b.startedAt - a.startedAt);
  const last = sorted.findIndex((w) => rotation.some((r) => r.id === w.routineId));
  if (last < 0) return null;
  const open = new Set(rotation.map((r) => r.id));
  for (let i = last; i < sorted.length; i += 1) {
    const w = sorted[i] as Workout;
    if (w.routineId !== null) open.delete(w.routineId);
    if (open.size > 0) continue;
    const from = w.day;
    const to = (sorted[last] as Workout).day;
    // The rest before the first one belongs to it too, but a holiday doesn't.
    const before = sorted[i + 1];
    const usual = Math.max(1, Math.round((daysBetween(from, to) + 1) / rotation.length));
    const gap = before ? Math.min(Math.max(1, daysBetween(before.day, from)), 7) : usual;
    return { from, to, weeks: (daysBetween(from, to) + gap) / 7, workouts: sorted.slice(last, i + 1) };
  }
  return null;
}

/** Sets per muscle per week, averaged over the last full rotation. */
export function lastRotationWeek(
  rotation: readonly Routine[],
  workouts: readonly Workout[],
  exercises: ReadonlyMap<Id, LibraryExercise>,
  minRpe: number,
): { volume: VolumeByMuscle; from: DayKey; to: DayKey } | null {
  const round = lastRotation(rotation, workouts);
  if (!round) return null;
  return { volume: scale(volumeByMuscle(round.workouts, exercises, minRpe), 1 / round.weeks), from: round.from, to: round.to };
}

/** The day a new round could be finished, for "about 1.5 weeks a round". */
export const weeksPerRound = (size: number, perWeek: number): number => (perWeek > 0 ? size / perWeek : 0);

