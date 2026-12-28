import { Dexie, type Transaction } from 'dexie';
import { DB_NAME } from '@/config';
import type { LimitRecord, RehabLimit } from '@/domain/types';

/**
 * From version 1 of the data to version 2. The same functions upgrade the
 * phone's database and old backup files, so both always end up the same.
 *
 * Nothing is taken away: records get a "last changed" time where they had
 * none, and rehab limits move out of their plan into records of their own.
 */

type Row = Record<string, unknown>;
type Tables = Partial<Record<string, Row[]>>;

const num = (...values: unknown[]): number => values.find((v): v is number => typeof v === 'number') ?? 0;
const noon = (day: unknown): number => {
  const t = Date.parse(`${String(day)}T12:00:00Z`);
  return Number.isFinite(t) ? t : 0;
};

/** The time of the last change, worked out from what version 1 did keep. */
const STAMPS: Record<string, (row: Row) => number> = {
  settings: (r) => num(r.onboardedAt),
  exercises: (r) => num(r.createdAt),
  goals: (r) => noon(r.endDay ?? r.startDay),
  photos: (r) => num(r.createdAt),
  rehabFlags: (r) => num(r.handledAt, r.raisedAt),
  audit: (r) => num(r.at),
  suggestionLog: (r) => num(r.at),
  measurements: () => 0,
  milestones: () => 0,
  reviews: () => 0,
  checkIns: () => 0,
  routines: (r) => num(r.createdAt),
  workouts: (r) => num(r.endedAt, r.startedAt),
  workoutHearts: () => 0,
  healthDays: () => 0,
  exercisePrefs: () => 0,
};

const stamp = (table: string, row: Row): Row =>
  typeof row.updatedAt === 'number' ? row : { ...row, updatedAt: STAMPS[table]?.(row) ?? 0 };

/** A plan without its limits, and the limits as separate records. */
export function splitPlan(plan: Row): { plan: Row; limits: LimitRecord[] } {
  const limits: LimitRecord[] = [];
  const phases = ((plan.phases as Row[] | undefined) ?? []).map((phase) => {
    ((phase.limits as RehabLimit[] | undefined) ?? []).forEach((limit, order) => {
      limits.push({
        id: `${plan.id as string}:${phase.id as string}:${limit.id}`,
        planId: plan.id as string,
        phaseId: phase.id as string,
        order,
        limit,
        rev: 1,
        unsure: false,
        updatedAt: num(limit.createdAt, plan.updatedAt),
      });
    });
    return { ...phase, limits: [] };
  });
  return { plan: { rev: 1, unsure: false, ...plan, phases }, limits };
}

/** Upgrade the tables of a version 1 backup. */
export function upgradeTables(tables: Tables): Tables {
  const next: Tables = {};
  for (const [name, rows] of Object.entries(tables)) {
    next[name] = (rows ?? []).map((r) => stamp(name, r));
  }
  const split = (next.rehabPlans ?? []).map(splitPlan);
  if (next.rehabPlans) next.rehabPlans = split.map((s) => s.plan);
  next.rehabLimits = split.flatMap((s) => s.limits) as unknown as Row[];
  return next;
}

/** The same inside the database. It all happens, or none of it does. */
export async function upgradeDatabase(tx: Transaction): Promise<void> {
  for (const name of Object.keys(STAMPS)) {
    await tx
      .table<Row>(name)
      .filter((r) => typeof r.updatedAt !== 'number')
      .modify((r) => {
        r.updatedAt = STAMPS[name]?.(r) ?? 0;
      });
  }
  const split = (await tx.table<Row>('rehabPlans').toArray()).map(splitPlan);
  await tx.table('rehabPlans').bulkPut(split.map((s) => s.plan));
  await tx.table('rehabLimits').bulkPut(split.flatMap((s) => s.limits));
}

/** Dexie counts in tens. */
const VERSION_2 = 20;

/** Data from version 1 that hasn't been upgraded yet, opened as it is. The caller closes it. */
export async function oldData(): Promise<Dexie | null> {
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return null;
  const found = (await indexedDB.databases()).find((d) => d.name === DB_NAME);
  if (!found?.version || found.version >= VERSION_2) return null;
  // Without a version Dexie opens what's there and changes nothing.
  const old = new Dexie(DB_NAME);
  await old.open();
  return old;
}
