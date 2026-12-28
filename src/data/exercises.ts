import { defaultPrefs } from '@/domain/exercises';
import { withTimes } from '@/domain/merge';
import type { CustomExercise, ExercisePrefs, Id } from '@/domain/types';
import { db, withDatabase } from './db';
import { getLiving, living, put, remove } from './write';

type PrefsChange = Partial<Omit<ExercisePrefs, 'exerciseId' | 'updatedAt' | 'times'>>;

/** Runs inside a transaction. */
async function changePrefs(id: Id, change: PrefsChange): Promise<void> {
  const before = (await getLiving(db.exercisePrefs, id)) ?? defaultPrefs(id);
  await put(db.exercisePrefs, withTimes(before, { ...before, ...change, exerciseId: id }));
}

/** Change how an exercise is set up: rest, increment, note, muscles, archive... */
export async function updateExercisePrefs(
  exerciseId: Id,
  change: PrefsChange,
): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.exercisePrefs, () => changePrefs(exerciseId, change)),
  );
}

/** Add or change an exercise the user made. */
export async function saveCustomExercise(exercise: CustomExercise): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.exercises, () => put(db.exercises, exercise)));
}

/**
 * Delete an exercise the user made. If it was ever logged or is in a routine
 * it's only hidden, because old workouts still need its name.
 */
export async function removeCustomExercise(id: Id): Promise<'deleted' | 'hidden'> {
  return await withDatabase(() =>
    db.transaction('rw', [db.exercises, db.exercisePrefs, db.workouts, db.routines, db.rehabPlans, db.rehabLimits], async () => {
      const logged = await db.workouts.where('exerciseIds').equals(id).count();
      const planned = (await living(db.routines)).some((r) => r.items.some((i) => i.exerciseId === id));
      const prescribed =
        (await living(db.rehabPlans)).some((p) => p.phases.some((phase) => phase.prescriptions.some((x) => x.exerciseId === id))) ||
        (await living(db.rehabLimits)).some((l) => l.limit.exerciseId === id);
      if (logged > 0 || planned || prescribed) {
        await changePrefs(id, { archived: true });
        return 'hidden';
      }
      await remove(db.exercises, id);
      await remove(db.exercisePrefs, id);
      return 'deleted';
    }),
  );
}
