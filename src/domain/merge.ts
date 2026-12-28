import { isLoosening } from './rehab';
import type { HealthDay, LimitRecord, RehabPhase, RehabPlan, Settings, Timestamp, Workout } from './types';

/**
 * What happens when two devices changed the same record. The rule for almost
 * everything: the newest change wins. The exceptions are here.
 */

export interface Rec {
  updatedAt: Timestamp;
  deletedAt?: Timestamp | null;
}

export interface Merged<T> {
  record: T;
  /** A second record, when both have to be kept. */
  extra?: T;
}

// ------------------------------------------------- settings and preferences

const SKIP = new Set(['id', 'exerciseId', 'updatedAt', 'deletedAt', 'times']);
/** Only about this device: never sent, and never replaced by another device. */
export const DEVICE_SETTINGS = ['onboardedAt', 'name', 'lastBackupAt', 'googleClientId', 'lastHealthSyncAt', 'theme'] as const;

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Notes the time for every field that differs. */
export function withTimes<T extends { times?: Record<string, Timestamp> }>(before: T, after: T, now = Date.now()): T {
  const old = before as Record<string, unknown>;
  const next = after as Record<string, unknown>;
  const times = { ...before.times };
  for (const key of Object.keys(next)) {
    if (!SKIP.has(key) && !same(old[key], next[key])) times[key] = Math.max(now, (times[key] ?? 0) + 1);
  }
  return { ...after, times };
}

/** Field by field: whoever changed it last. Fields never changed on purpose give way to ones that were. */
export function mergeFields<T extends Rec & { times?: Record<string, Timestamp> }>(mine: T, theirs: T): T {
  if (mine.deletedAt || theirs.deletedAt) return newest(mine, theirs);
  const base = newest(mine, theirs) as Record<string, unknown>;
  const a = mine as Record<string, unknown>;
  const b = theirs as Record<string, unknown>;
  const out: Record<string, unknown> = { ...base };
  const times: Record<string, Timestamp> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP.has(key)) continue;
    const ta = mine.times?.[key] ?? 0;
    const tb = theirs.times?.[key] ?? 0;
    if (ta !== tb) out[key] = ta > tb ? a[key] : b[key];
    if (Math.max(ta, tb) > 0) times[key] = Math.max(ta, tb);
  }
  return (Object.keys(times).length > 0 ? { ...out, times } : out) as T;
}

export function keepDeviceSettings(merged: Settings, mine: Settings): Settings {
  const out = { ...merged } as Record<string, unknown>;
  for (const key of DEVICE_SETTINGS) out[key] = mine[key];
  return out as unknown as Settings;
}

// ------------------------------------------------------------ health days

/** What the user typed in beats what a watch says; otherwise the newest. Gaps are filled either way. */
export function mergeHealthDay(mine: HealthDay & Rec, theirs: HealthDay & Rec): HealthDay & Rec {
  if (mine.deletedAt || theirs.deletedAt || mine.source === theirs.source) return newest(mine, theirs);
  const [typed, watch] = mine.source === 'manual' ? [mine, theirs] : [theirs, mine];
  return {
    ...typed,
    restingHr: typed.restingHr ?? watch.restingHr,
    hrvMs: typed.hrvMs ?? watch.hrvMs,
    sleepMin: typed.sleepMin ?? watch.sleepMin,
    updatedAt: Math.max(mine.updatedAt, theirs.updatedAt),
  };
}

// ------------------------------------------------------------------ rehab

/**
 * A change made knowing the version before it always counts, also when it
 * allows more: that's how a clinician's "you may do more now" sticks. Only
 * when two devices changed the same version without knowing of each other, the
 * stricter one counts until the user has looked at it.
 */
export function mergeLimit(mine: LimitRecord, theirs: LimitRecord): Merged<LimitRecord> {
  if (mine.rev !== theirs.rev) return { record: mine.rev > theirs.rev ? mine : theirs };
  const at = Math.max(mine.updatedAt, theirs.updatedAt);
  if (mine.deletedAt && theirs.deletedAt) return { record: newest(mine, theirs) };
  if (mine.deletedAt || theirs.deletedAt) return { record: { ...(mine.deletedAt ? theirs : mine), unsure: true, updatedAt: at } };
  if (sameContent(mine.limit, theirs.limit)) return { record: { ...newest(mine, theirs), unsure: mine.unsure || theirs.unsure } };
  const looserThere = isLoosening(mine.limit, theirs.limit);
  const looserHere = isLoosening(theirs.limit, mine.limit);
  if (looserThere !== looserHere) return { record: { ...(looserThere ? mine : theirs), unsure: true, updatedAt: at } };
  // Two different rules, neither clearly stricter: both hold. The order is the same on every device.
  const [first, second] = stable(mine.limit) < stable(theirs.limit) ? [mine, theirs] : [theirs, mine];
  return {
    record: { ...first, unsure: true, updatedAt: at },
    extra: { ...second, id: `${second.id}~2`, limit: { ...second.limit, id: `${second.limit.id}~2` }, rev: 1, unsure: true, updatedAt: at },
  };
}

/** The same rule for the rest of a plan: pain level, own progress and what was prescribed. */
export function mergePlan(mine: RehabPlan & Rec, theirs: RehabPlan & Rec): RehabPlan & Rec {
  const a = mine.rev ?? 1;
  const b = theirs.rev ?? 1;
  if (a !== b) return a > b ? mine : theirs;
  if (mine.deletedAt || theirs.deletedAt) {
    if (mine.deletedAt && theirs.deletedAt) return newest(mine, theirs);
    return { ...(mine.deletedAt ? theirs : mine), unsure: true, updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) };
  }
  const plain = (p: RehabPlan) => stable({ ...p, updatedAt: 0, unsure: false });
  if (plain(mine) === plain(theirs)) return { ...newest(mine, theirs), unsure: Boolean(mine.unsure || theirs.unsure) };
  const last = newest(mine, theirs);
  const other = last === mine ? theirs : mine;
  // An earlier phase has the earlier limits.
  const phaseIndex = (id: string | null) => Math.max(0, last.phases.findIndex((p) => p.id === id));
  const current = phaseIndex(other.currentPhaseId) < phaseIndex(last.currentPhaseId) ? other.currentPhaseId : last.currentPhaseId;
  const known = new Set(last.phases.map((p) => p.id));
  return {
    ...last,
    status: mine.status === 'active' || theirs.status === 'active' ? 'active' : last.status,
    muscles: [...new Set([...mine.muscles, ...theirs.muscles])],
    currentPhaseId: current,
    phases: [
      ...last.phases.map((p) => stricterPhase(p, other.phases.find((x) => x.id === p.id))),
      ...other.phases.filter((p) => !known.has(p.id)),
    ],
    unsure: true,
    updatedAt: Math.max(mine.updatedAt, theirs.updatedAt),
  };
}

function stricterPhase(a: RehabPhase, b: RehabPhase | undefined): RehabPhase {
  if (!b) return a;
  const low = (x: number | null, y: number | null) => (x === null ? y : y === null ? x : Math.min(x, y));
  return {
    ...a,
    painStop: Math.min(a.painStop, b.painStop),
    selfProgress: a.selfProgress && b.selfProgress,
    approvedOn: a.approvedOn !== null && b.approvedOn !== null ? a.approvedOn : null,
    prescriptions: a.prescriptions.map((p) => {
      const q = b.prescriptions.find((x) => x.id === p.id && x.exerciseId === p.exerciseId);
      return q ? { ...p, sets: Math.min(p.sets, q.sets), repMax: low(p.repMax, q.repMax), loadKg: low(p.loadKg, q.loadKg) } : p;
    }),
  };
}

// --------------------------------------------------------------- workouts

/** Parts of a workout that only leave a device when the user turned that on. */
export type PrivatePart = 'health' | 'rehab';

/**
 * A copy that was sent without heart rate or pain must not wipe them from the
 * device that has them. `without` says which were left out; anything else that's
 * missing was really taken out.
 */
export function keepPrivateParts(record: Workout, mine: Workout, without: readonly PrivatePart[]): Workout {
  if (without.length === 0) return record;
  const health = without.includes('health');
  const rehab = without.includes('rehab');
  const sets = new Map(mine.entries.flatMap((e) => e.sets.map((s) => [s.id, s] as const)));
  const reasons = new Map(mine.entries.map((e) => [e.id, e.suggestions] as const));
  return {
    ...record,
    painAfter: rehab ? mine.painAfter : record.painAfter,
    entries: record.entries.map((e) => ({
      ...e,
      suggestions: rehab ? e.suggestions.map((s, i) => (s.reason === '' ? { ...s, reason: reasons.get(e.id)?.[i]?.reason ?? '' } : s)) : e.suggestions,
      sets: e.sets.map((s) => {
        const old = sets.get(s.id);
        if (!old) return s;
        return { ...s, ...(health ? { heart: old.heart } : {}), ...(rehab ? { pain: old.pain, limitWarnings: old.limitWarnings } : {}) };
      }),
    })),
  };
}

export function withoutPrivateParts(w: Workout, share: { health: boolean; rehab: boolean }): Workout {
  if (share.health && share.rehab) return w;
  const rehab = /rehab|clinician|physio|pain|limit|swelling|giving way/i;
  return {
    ...w,
    painAfter: share.rehab ? w.painAfter : null,
    entries: w.entries.map((e) => ({
      ...e,
      suggestions: share.rehab ? e.suggestions : e.suggestions.map((s) => (rehab.test(s.reason) ? { ...s, reason: '' } : s)),
      sets: e.sets.map((s) => ({
        ...s,
        heart: share.health ? s.heart : null,
        pain: share.rehab ? s.pain : null,
        limitWarnings: share.rehab ? s.limitWarnings : [],
      })),
    })),
  };
}

// ---------------------------------------------------------------- general

/** Text that's the same for the same content, whatever the order of the fields. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const sameContent = (a: unknown, b: unknown): boolean => stable(a) === stable(b);

/** The newest. At exactly the same time every device picks the same one. */
export function newest<T extends Rec>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return stable(a) >= stable(b) ? a : b;
}
