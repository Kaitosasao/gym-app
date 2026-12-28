import { useCallback, useMemo, useRef, useState } from 'react';
import { snapshot } from '@/data/live';
import { activeWorkoutStore, goalsStore, plansStore, settingsStore } from '@/data/stores';
import { addAuditNote } from '@/data/rehab';
import * as data from '@/data/workouts';
import { restSecondsFor } from '@/domain/goals';
import { exerciseOr } from '@/domain/exercises';
import { partnerOf } from '@/domain/superset';
import { limitWarnings, NO_RULES, rulesForExercise, type ExerciseRules } from '@/domain/rehab';
import type { DayKey, Exercise, Id, RehabPlan, SetValues, Workout, WorkoutEntry } from '@/domain/types';
import { addEntries, buildEntry, replaceEntry, setNumber, type TrainingContext } from '@/domain/workoutOps';
import { askReason, confirm } from '@/ui/dialogs';

/**
 * One way to change a workout, whether it's the one in progress (saved with
 * every tap) or a past one being edited (saved at the end).
 */
export interface Log {
  live: boolean;
  /** Show suggestions. */
  advise: boolean;
  change: (change: (workout: Workout) => Workout) => Promise<Workout | null>;
  add: (exerciseIds: readonly Id[]) => Promise<Workout | null>;
  replace: (entryId: Id, exerciseId: Id) => Promise<Workout | null>;
  /** The moment to write on a set that's ticked now. */
  now: () => number;
  /** The workout as last saved, which can be a moment ahead of what's drawn. */
  current: () => Workout | null;
}

export function useLiveLog(id: Id | null): Log {
  return useMemo(
    () => ({
      live: true,
      advise: true,
      change: async (change) => (id ? await data.updateWorkout(id, change) : null),
      add: async (ids) => (id ? await data.addExercises(id, ids) : null),
      replace: async (entryId, exerciseId) => (id ? await data.replaceExercise(id, entryId, exerciseId) : null),
      now: () => Date.now(),
      current: () => activeWorkoutStore.get() ?? null,
    }),
    [id],
  );
}

/**
 * Changes stay on a copy until the user saves. `advise` is for a workout that's
 * being logged afterwards: then the numbers from before that day are filled in
 * and suggestions show, just like on the day itself.
 */
export function useDraftLog(start: Workout, advise: boolean): { log: Log; draft: Workout } {
  const [draft, setDraft] = useState(start);
  const latest = useRef(start);
  const change = useCallback(async (fn: (workout: Workout) => Workout) => {
    const next = fn(latest.current);
    latest.current = { ...next, exerciseIds: [...new Set(next.entries.map((e) => e.exerciseId))] };
    setDraft(latest.current);
    return latest.current;
  }, []);
  const log = useMemo<Log>(() => {
    const build = async (ids: readonly Id[]) => {
      const { startedAt, day } = latest.current;
      const context = await contextBefore(ids, startedAt, day);
      return ids.flatMap((id) => {
        const exercise = context.exercises.get(id);
        if (!exercise) return [];
        const entry = buildEntry(exercise, null, context);
        return [advise ? entry : { ...entry, suggestions: [] }];
      });
    };
    return {
      live: false,
      advise,
      change,
      add: async (ids) => {
        const entries = await build(ids);
        return await change((w) => addEntries(w, entries));
      },
      replace: async (entryId, exerciseId) => {
        const [entry] = await build([exerciseId]);
        return entry ? await change((w) => replaceEntry(w, entryId, entry)) : null;
      },
      now: () => latest.current.endedAt ?? latest.current.startedAt,
      current: () => latest.current,
    };
  }, [change, advise]);
  return { log, draft };
}

/** What was known on that day: nothing from later may shape its numbers. */
export async function contextBefore(ids: readonly Id[], startedAt: number, day: DayKey): Promise<TrainingContext> {
  const context = await data.loadContext(ids);
  return { ...context, problem: null, history: context.history.filter((w) => w.startedAt < startedAt), today: day };
}

/** Active rehab plans that have something to say about this exercise. */
export function plansAbout(exercise: Exercise, plans: readonly RehabPlan[]): RehabPlan[] {
  return plans.filter((p) => rulesForExercise({ ...exercise, maxKg: null }, [p]) !== NO_RULES);
}

export async function noteInPlans(exercise: Exercise, summary: string, reason: string): Promise<void> {
  for (const plan of plansAbout(exercise, snapshot(plansStore))) {
    await addAuditNote(plan.id, { actor: 'user', summary, reason });
  }
}

/**
 * Going past a rehab limit is possible, but only on purpose: the user says why
 * and it goes in the plan's history. Asked at every set that goes over, with
 * the last answer already filled in.
 */
export async function allowedByPlan(
  workout: Workout,
  entryId: Id,
  setId: Id,
  exercise: Exercise,
  rules: ExerciseRules,
  values: SetValues,
): Promise<boolean> {
  if (rules === NO_RULES) return true;
  const entry = workout.entries.find((e) => e.id === entryId);
  const set = entry?.sets.find((s) => s.id === setId);
  if (!entry || !set) return false;
  const applied = set.kind === 'warmup' ? { ...rules, maxSets: null } : rules;
  const { units } = snapshot(settingsStore);
  const warnings = limitWarnings(applied, values, setNumber(workout, entryId, setId), units);
  if (warnings.length === 0) return true;
  return await askToGoOver(entry, exercise, warnings, {
    action: 'Log it anyway',
    cancel: 'Don’t log it',
  });
}

/** The last reason given in this workout, so the next question is one tap. */
const lastReason = new Map<Id, string>();

export async function askToGoOver(
  entry: WorkoutEntry,
  exercise: Exercise,
  warnings: readonly string[],
  buttons: { action: string; cancel: string },
): Promise<boolean> {
  if (plansAbout(exercise, snapshot(plansStore)).length === 0) {
    // Only the user's own maximum, so no plan to write a reason in.
    return await confirm({ title: 'This goes past your own maximum', body: warnings.join(' '), danger: true, ...buttons });
  }
  const reason = await askReason({
    title: 'This goes past your rehab plan',
    body: `${warnings.join(' ')} Talk to your clinician first if you’re not sure. The set won’t count towards your progress.`,
    label: 'Why do it anyway?',
    placeholder: 'My physio said yes this morning',
    initial: lastReason.get(entry.id),
    danger: true,
    ...buttons,
  });
  if (reason === null) return false;
  lastReason.set(entry.id, reason);
  await noteInPlans(exercise, `Logged ${exercise.name} past a limit. ${warnings.join(' ')}`, reason);
  return true;
}

/** After a superset: the longest rest of the two. */
export function restAfter(workout: Workout, entry: WorkoutEntry, exercises: ReadonlyMap<Id, Exercise>): number {
  const both = [entry, partnerOf(workout.entries, entry.id)].filter((e) => e !== null);
  return Math.max(...both.map((e) => restFor(exerciseOr(exercises, e.exerciseId), e.restSec)));
}

export function restFor(exercise: Exercise, entryRest: number | null): number {
  const settings = snapshot(settingsStore);
  return settings.autoRest ? restSecondsFor(exercise, snapshot(goalsStore), entryRest) : 0;
}
