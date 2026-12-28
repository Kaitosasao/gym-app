import type { LibraryExercise, WorkoutSet } from './types';

/**
 * How a logged weight turns into weight moved. A dumbbell weight is always the
 * weight of ONE dumbbell, everywhere in the app.
 */

/** Two-handed exercises done with a single dumbbell. */
const ONE_DUMBBELL: ReadonlySet<string> = new Set([
  'pullover-dumbbell',
  'triceps-extension-dumbbell',
  'squat-sumo',
  'hip-thrust-dumbbell',
]);

/** One-sided exercises done with a dumbbell in each hand. */
const TWO_DUMBBELLS: ReadonlySet<string> = new Set([
  'split-squat-bulgarian',
  'split-squat',
  'lunge-dumbbell',
  'lunge-reverse',
  'step-up',
]);

type Kind = Pick<LibraryExercise, 'id' | 'equipment' | 'unilateral'>;

export function dumbbellsUsed(exercise: Kind): 0 | 1 | 2 {
  if (exercise.equipment !== 'dumbbell') return 0;
  if (exercise.unilateral) return TWO_DUMBBELLS.has(exercise.id) ? 2 : 1;
  return ONE_DUMBBELL.has(exercise.id) ? 1 : 2;
}

/** What to multiply weight x reps by for one set. */
export function loadFactor(exercise: Kind, side: WorkoutSet['side']): number {
  // One-sided work logged as one set was done on both sides.
  const sides = exercise.unilateral && side === null ? 2 : 1;
  return sides * Math.max(1, dumbbellsUsed(exercise));
}
