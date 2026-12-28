import { dayKey } from '@/domain/dates';
import { replaceGoal } from '@/domain/goals';
import type { MuscleGoal } from '@/domain/types';
import { db, withDatabase } from './db';
import { living, putAll, removeAll } from './write';

/**
 * Set goals from today on. Older goals are kept with an end date, so charts
 * can show when the plan changed.
 */
export async function setGoals(goals: readonly MuscleGoal[]): Promise<void> {
  const today = dayKey();
  await withDatabase(() =>
    db.transaction('rw', db.goals, async () => {
      const saved = await living(db.goals);
      for (const goal of goals) {
        const { put, remove } = replaceGoal(saved, goal, today);
        await removeAll(db.goals, remove);
        await putAll(db.goals, put);
      }
    }),
  );
}
