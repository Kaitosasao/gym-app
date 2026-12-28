import { bestOneRepMax } from './strength';
import { sessionsFor } from './sessions';
import type { HealthDay, Id, Workout } from './types';

/**
 * Do lifts go better after a good night? Every lift is compared with the user's
 * own average on that exercise in the few sessions around it, so getting
 * stronger over the months doesn't look like an effect of sleep.
 */

/** Below this it's mostly luck. */
export const SLEEP_LIFT_MIN = 20;
const AROUND = 3;

export interface SleepLift {
  /** Workouts with both a night of sleep and lifts to compare. */
  workouts: number;
  /** Null while there's too little data. */
  result: {
    /** The night that splits the workouts in two halves, in minutes. */
    splitMin: number;
    /** How far above (or below) the usual, as a fraction. */
    afterMore: number;
    afterLess: number;
    /** The difference is bigger than chance easily gives. */
    clear: boolean;
  } | null;
}

export function sleepAndLifting(workouts: readonly Workout[], days: readonly HealthDay[]): SleepLift {
  const sleep = new Map(days.flatMap((d) => (d.sleepMin === null ? [] : [[d.day, d.sleepMin] as const])));
  const scores = new Map<Id, { day: string; parts: number[] }>();
  for (const id of new Set(workouts.flatMap((w) => w.exerciseIds))) {
    const lifts = sessionsFor(id, workouts).flatMap((s) => {
      const best = bestOneRepMax(s.sets);
      return best ? [{ ...s, value: best.value }] : [];
    });
    lifts.forEach((lift, i) => {
      const around = [...lifts.slice(Math.max(0, i - AROUND), i), ...lifts.slice(i + 1, i + 1 + AROUND)];
      if (around.length < AROUND) return;
      const usual = mean(around.map((l) => l.value));
      const known = scores.get(lift.workoutId) ?? { day: lift.day, parts: [] };
      known.parts.push(lift.value / usual - 1);
      scores.set(lift.workoutId, known);
    });
  }
  const nights = [...scores.values()]
    .flatMap((s) => (sleep.has(s.day) ? [{ slept: sleep.get(s.day) as number, score: mean(s.parts) }] : []))
    .sort((a, b) => a.slept - b.slept);
  // As close to half as possible: many nights can be equally long.
  const lengths = [...new Set(nights.map((n) => n.slept))];
  const off = (at: number) => Math.abs(nights.filter((n) => n.slept < at).length - nights.length / 2);
  const splitMin = lengths.reduce((best, at) => (off(at) < off(best) ? at : best), lengths[0] ?? 0);
  const less = nights.filter((n) => n.slept < splitMin).map((n) => n.score);
  const more = nights.filter((n) => n.slept >= splitMin).map((n) => n.score);
  if (nights.length < SLEEP_LIFT_MIN || less.length < SLEEP_LIFT_MIN / 3) return { workouts: nights.length, result: null };
  const error = Math.sqrt(variance(less) / less.length + variance(more) / more.length);
  const [afterLess, afterMore] = [mean(less), mean(more)];
  return { workouts: nights.length, result: { splitMin, afterMore, afterLess, clear: Math.abs(afterMore - afterLess) > 2 * error } };
}

const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
const variance = (v: readonly number[]): number => {
  const m = mean(v);
  return v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, v.length - 1);
};
