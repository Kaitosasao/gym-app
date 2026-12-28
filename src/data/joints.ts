import type { DayCheck, Id, ImpactKind, ImpactLog, ImpactPlan, Injury } from '@/domain/types';
import { db, withDatabase } from './db';
import { getLiving, put, remove } from './write';

/** Injury notes, how a joint feels the day after, and jumps, sprints and turns. */

export async function saveInjury(injury: Injury): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.injuries, () => put(db.injuries, injury)));
}

/** Returns a function for Undo. */
export async function deleteInjury(id: Id): Promise<(() => Promise<void>) | null> {
  const old = await withDatabase(() => getLiving(db.injuries, id));
  if (!old) return null;
  await withDatabase(() => db.transaction('rw', db.injuries, () => remove(db.injuries, id)));
  return () => saveInjury(old);
}

/** One check per day, so saving again corrects the earlier one. */
export async function saveDayCheck(check: DayCheck): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.dayChecks, () => put(db.dayChecks, { ...check, id: check.day })));
}

export async function saveImpactLog(log: ImpactLog): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.impactLogs, () => put(db.impactLogs, log)));
}

/** Returns a function for Undo. */
export async function deleteImpactLog(id: Id): Promise<(() => Promise<void>) | null> {
  const old = await withDatabase(() => getLiving(db.impactLogs, id));
  if (!old) return null;
  await withDatabase(() => db.transaction('rw', db.impactLogs, () => remove(db.impactLogs, id)));
  return () => saveImpactLog(old);
}

export async function saveImpactPlan(plan: ImpactPlan): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.impactPlans, () => put(db.impactPlans, plan)));
}

export async function deleteImpactPlan(kind: ImpactKind): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.impactPlans, () => remove(db.impactPlans, kind)));
}
