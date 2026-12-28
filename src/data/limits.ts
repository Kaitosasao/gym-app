import type { LimitRecord, RehabPlan } from '@/domain/types';

/**
 * Limits are stored apart from their plan (see LimitRecord). The screens never
 * notice: they get plans with the limits put back in.
 */

const sameLimit = (a: LimitRecord, b: LimitRecord): boolean =>
  JSON.stringify(sorted(a.limit)) === JSON.stringify(sorted(b.limit)) && a.phaseId === b.phaseId && a.order === b.order;
const sorted = (o: object) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

export function joinPlan(plan: RehabPlan, records: readonly LimitRecord[]): RehabPlan {
  const mine = records.filter((r) => r.planId === plan.id).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  const known = new Set(plan.phases.map((p) => p.id));
  // A limit whose phase is gone (deleted elsewhere) still holds, in the current phase.
  const now = plan.phases.find((p) => p.id === plan.currentPhaseId)?.id ?? plan.phases[0]?.id;
  return {
    ...plan,
    unsure: plan.unsure === true || mine.some((r) => r.unsure),
    phases: plan.phases.map((phase) => ({
      ...phase,
      limits: [
        ...phase.limits,
        ...mine.filter((r) => r.phaseId === phase.id || (!known.has(r.phaseId) && phase.id === now)).map((r) => r.limit),
      ],
    })),
  };
}

export const joinPlans = (plans: readonly RehabPlan[], records: readonly LimitRecord[]): RehabPlan[] =>
  plans.map((p) => joinPlan(p, records));

/** Which limit records to save and which to remove after a plan changed. */
export function limitRows(plan: RehabPlan, known: readonly LimitRecord[]): { save: LimitRecord[]; gone: LimitRecord[] } {
  const save: LimitRecord[] = [];
  const kept = new Set<string>();
  for (const phase of plan.phases) {
    phase.limits.forEach((limit, order) => {
      const id = known.find((k) => k.limit.id === limit.id && k.phaseId === phase.id)?.id ?? `${plan.id}:${phase.id}:${limit.id}`;
      const old = known.find((k) => k.id === id);
      const next: LimitRecord = { id, planId: plan.id, phaseId: phase.id, order, limit, rev: (old?.rev ?? 0) + 1, unsure: false, updatedAt: 0 };
      kept.add(id);
      if (!old || old.unsure || !sameLimit(old, next)) save.push(next);
    });
  }
  return { save, gone: known.filter((k) => !kept.has(k.id)) };
}
