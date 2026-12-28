import type { Table } from 'dexie';
import { addDays } from '@/domain/dates';
import { RISING_PAIN_DAYS } from '@/domain/defaults';
import { newId } from '@/domain/ids';
import { redFlags } from '@/domain/rehab';
import type {
  AuditEntry,
  CheckIn,
  ClinicianReview,
  DayKey,
  Id,
  LimitRecord,
  Milestone,
  RehabFlag,
  RehabPlan,
} from '@/domain/types';
import { db, withDatabase } from './db';
import { joinPlan, limitRows } from './limits';
import { getLiving, put, putAll, remove, removeAll } from './write';

/**
 * Rehab records. Every change to a plan is written together with a line in its
 * history, in one transaction, so the two can never disagree.
 */

export interface AuditNote {
  /** Who decided it. */
  actor: AuditEntry['actor'];
  /** One sentence: what changed, from what to what. */
  summary: string;
  reason?: string;
}

const auditEntry = (planId: Id, note: AuditNote): AuditEntry => ({
  id: newId(),
  planId,
  at: Date.now(),
  actor: note.actor,
  summary: note.summary,
  reason: note.reason ?? '',
  updatedAt: Date.now(),
});

export async function createPlan(plan: RehabPlan, note: AuditNote): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.rehabPlans, db.rehabLimits, db.audit, async () => {
      await writePlan(null, plan);
      await put(db.audit, auditEntry(plan.id, note));
    }),
  );
}

/** Save a plan and its limits, each limit on its own and only if it changed. */
async function writePlan(before: RehabPlan | null, after: RehabPlan): Promise<RehabPlan> {
  const known = await db.rehabLimits.where('planId').equals(after.id).toArray();
  const { save, gone } = limitRows(after, known);
  await putAll(db.rehabLimits, save);
  for (const old of gone) await removeLimit(old);
  const saved = await put(db.rehabPlans, {
    ...after,
    rev: (before?.rev ?? 0) + 1,
    unsure: false,
    phases: after.phases.map((p) => ({ ...p, limits: [] })),
  });
  return { ...saved, phases: after.phases };
}

/** A removed limit counts as one more change, so an older copy elsewhere can't undo it. */
async function removeLimit(old: LimitRecord): Promise<void> {
  await remove(db.rehabLimits, old.id);
  await db.rehabLimits.update(old.id, { rev: old.rev + 1 });
}

/** The user looked at a limit or plan that two devices had changed differently. */
export async function confirmUnsure(planId: Id): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.rehabPlans, db.rehabLimits, db.audit, async () => {
      const plan = await getLiving(db.rehabPlans, planId);
      if (!plan) return;
      const limits = (await db.rehabLimits.where('planId').equals(planId).toArray()).filter((l) => l.unsure);
      await putAll(db.rehabLimits, limits.map((l) => ({ ...l, rev: l.rev + 1, unsure: false })));
      if (plan.unsure) await put(db.rehabPlans, { ...plan, rev: (plan.rev ?? 1) + 1, unsure: false });
      await put(db.audit, auditEntry(planId, { actor: 'user', summary: 'Checked the limits after two devices had changed them' }));
    }),
  );
}

/** Change a plan and record why. Returns the saved plan, or null if it's gone. */
export async function changePlan(
  planId: Id,
  change: (plan: RehabPlan) => RehabPlan,
  note: AuditNote | readonly AuditNote[],
): Promise<RehabPlan | null> {
  return await withDatabase(() =>
    db.transaction('rw', db.rehabPlans, db.rehabLimits, db.audit, async () => {
      const stored = await getLiving(db.rehabPlans, planId);
      if (!stored) return null;
      const before = joinPlan(stored, await db.rehabLimits.where('planId').equals(planId).toArray());
      const after = await writePlan(before, { ...change(before), id: planId });
      const notes: readonly AuditNote[] = 'summary' in note ? [note] : note;
      await putAll(db.audit, notes.map((n) => auditEntry(planId, n)));
      return after;
    }),
  );
}

/** Write something in a plan's history without changing the plan, e.g. a limit that was overruled. */
export async function addAuditNote(planId: Id, note: AuditNote): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.audit, () => put(db.audit, auditEntry(planId, note))));
}

/** Delete a plan with everything that belongs to it. */
export async function deletePlan(planId: Id): Promise<void> {
  const tables = [db.checkIns, db.rehabFlags, db.milestones, db.reviews, db.audit] as unknown as Table<{ id: Id }, string>[];
  await withDatabase(() =>
    db.transaction('rw', [db.rehabPlans, db.rehabLimits, ...tables], async () => {
      const plan = await getLiving(db.rehabPlans, planId);
      if (!plan) return;
      await remove(db.rehabPlans, planId);
      await db.rehabPlans.update(planId, { rev: (plan.rev ?? 1) + 1 });
      for (const old of await db.rehabLimits.where('planId').equals(planId).toArray()) await removeLimit(old);
      for (const table of tables) await removeAll(table, (await table.where('planId').equals(planId).toArray()).map((r) => r.id));
    }),
  );
}

/** One check-in per plan per day, so saving again corrects the earlier one. */
export const checkInId = (planId: Id, day: DayKey): Id => `${planId}:${day}`;

/**
 * Save a check-in and raise red flags for warning signs. A flag stays until
 * the user says they acted on it. Correcting a check-in takes back flags that
 * no longer apply, unless they were already handled. Pain is compared over
 * several days, so the check-ins right after this one are looked at again too.
 * Returns the flags that are new.
 */
export async function saveCheckIn(checkIn: CheckIn): Promise<RehabFlag[]> {
  const record: CheckIn = {
    ...checkIn,
    id: checkInId(checkIn.planId, checkIn.day),
    updatedAt: Date.now(),
  };
  return await withDatabase(() =>
    db.transaction('rw', db.checkIns, db.rehabFlags, async () => {
      await put(db.checkIns, record);
      return await refreshFlags(record.planId, record.day);
    }),
  );
}

export async function deleteCheckIn(checkIn: CheckIn): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.checkIns, db.rehabFlags, async () => {
      await remove(db.checkIns, checkIn.id);
      await refreshFlags(checkIn.planId, checkIn.day);
    }),
  );
}

/** Work out the flags again for one day and the days it affects. Runs inside a transaction. */
async function refreshFlags(planId: Id, from: DayKey): Promise<RehabFlag[]> {
  const to = addDays(from, RISING_PAIN_DAYS - 1);
  const checkIns = await db.checkIns.where('planId').equals(planId).toArray();
  const known = (await db.rehabFlags.where('planId').equals(planId).toArray()).filter(
    (f) => f.day >= from && f.day <= to,
  );
  const wanted = checkIns
    .filter((c) => c.day >= from && c.day <= to)
    .flatMap((c) =>
      redFlags(c, checkIns).map(
        (flag): RehabFlag => ({
          id: `${c.id}:${flag.kind}`,
          planId,
          kind: flag.kind,
          day: c.day,
          detail: flag.detail,
          raisedAt: Date.now(),
          handledAt: null,
          handledNote: '',
          updatedAt: Date.now(),
        }),
      ),
    );
  const outdated = known.filter((f) => f.handledAt === null && !wanted.some((w) => w.id === f.id));
  const fresh = wanted.filter((w) => !known.some((f) => f.id === w.id));
  await removeAll(db.rehabFlags, outdated.map((f) => f.id));
  await putAll(db.rehabFlags, fresh);
  return fresh;
}

/** The user says they contacted their care team about a red flag. */
export async function handleFlag(flag: RehabFlag, note: string): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.rehabFlags, db.audit, async () => {
      await put(db.rehabFlags, { ...flag, handledAt: Date.now(), handledNote: note });
      await put(db.audit, auditEntry(flag.planId, { actor: 'user', summary: `Acted on a warning: ${flag.detail}`, reason: note }));
    }),
  );
}

export async function saveMilestone(milestone: Milestone): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.milestones, () => put(db.milestones, milestone)));
}

export async function deleteMilestone(id: Id): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.milestones, () => remove(db.milestones, id)));
}

export async function saveReview(review: ClinicianReview): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.reviews, () => put(db.reviews, review)));
}

export async function deleteReview(id: Id): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.reviews, () => remove(db.reviews, id)));
}
