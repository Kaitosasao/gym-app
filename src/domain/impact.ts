import { addDays, daysBetween, startOfWeek } from './dates';
import { MUSCLE_REGION } from './muscles';
import type { CheckIn, DayCheck, DayKey, Exercise, ImpactKind, ImpactLog, ImpactPlan, ImpactUnit } from './types';
import { formatNumber } from './units';

/**
 * Jumps, sprints and turns. They load a joint in a way that sets and weights
 * don't show, so they're counted apart. How much is allowed comes only from
 * what the user typed in from their physio. The app never makes up a number.
 */

export const IMPACT_KINDS: readonly ImpactKind[] = ['jump', 'sprint', 'turn'];
export const IMPACT_NAMES: Record<ImpactKind, string> = { jump: 'Jumps', sprint: 'Sprints', turn: 'Turns' };

/** How much one line was. For turns this is per side. null = it can't be said in this unit. */
export function amountOf(log: ImpactLog, unit: ImpactUnit): number | null {
  const each = unit === 'count' ? log.count : unit === 'meters' ? log.meters : log.seconds;
  return each === null ? null : each * log.sets;
}

export const defaultUnit = (kind: ImpactKind): ImpactUnit => (kind === 'sprint' ? 'meters' : 'count');

export interface ImpactTotal {
  /** The number that's compared: for one-sided work, the side that did the most. */
  amount: number;
  left: number;
  right: number;
  /** Different days with any of it. */
  days: number;
}

export function impactTotal(logs: readonly ImpactLog[], kind: ImpactKind, unit: ImpactUnit, from: DayKey, to: DayKey): ImpactTotal {
  let left = 0;
  let right = 0;
  const days = new Set<DayKey>();
  for (const log of logs) {
    if (log.kind !== kind || log.day < from || log.day > to) continue;
    days.add(log.day);
    const n = amountOf(log, unit) ?? 0;
    if (log.side !== 'right') left += n;
    if (log.side !== 'left') right += n;
  }
  return { amount: Math.max(left, right), left, right, days: days.size };
}

export interface ImpactWeek {
  done: ImpactTotal;
  before: ImpactTotal;
  /** The most for this week, or null without a plan from the physio. */
  allowed: number | null;
  /** Why the number is what it is. */
  why: string;
  warnings: string[];
}

/**
 * This week next to last week, and what the physio's plan allows. The increase
 * counts from what was really done, never from a week that was missed:
 *  - the first week is the starting amount,
 *  - after a week, the increase comes on top of what was done, up to what was
 *    allowed, but never less than the starting amount,
 *  - a week without any changes nothing, and after two of them it starts over.
 */
export function impactWeek(
  logs: readonly ImpactLog[],
  kind: ImpactKind,
  plan: ImpactPlan | null,
  today: DayKey,
  weekStartsOn: 0 | 1,
  /** A problem reported after training. Then nothing goes up. */
  problem: string | null = null,
): ImpactWeek {
  const unit = plan?.unit ?? defaultUnit(kind);
  const week = startOfWeek(today, weekStartsOn);
  const total = (from: DayKey) => impactTotal(logs, kind, unit, from, addDays(from, 6));
  const done = total(week);
  const before = total(addDays(week, -7));
  if (!plan) return { done, before, allowed: null, why: '', warnings: [] };

  const text = (n: number) => amountText(n, kind, unit);
  const first = startOfWeek(plan.startDay, weekStartsOn);
  let allowed = plan.startAmount;
  let why = `Your physio’s starting amount: ${text(plan.startAmount)}.`;
  let empty = 0;
  for (let w = first; w < week; w = addDays(w, 7)) {
    const last = total(w).amount;
    if (last === 0) {
      empty += 1;
      if (empty >= 2 && allowed !== plan.startAmount) {
        allowed = plan.startAmount;
        why = `Back to the starting amount after ${empty} weeks without. Ask your physio if that’s right.`;
      }
      continue;
    }
    empty = 0;
    const base = Math.min(last, allowed);
    if (plan.increasePct !== null && base >= plan.startAmount) {
      const next = base * (1 + plan.increasePct / 100);
      allowed = unit === 'count' ? Math.floor(next + 1e-9) : Math.round(next);
      why = `${text(base)} the last time, plus the ${formatNumber(plan.increasePct, 1)}% from your physio.`;
    } else {
      allowed = plan.increasePct === null ? plan.startAmount : Math.max(plan.startAmount, base);
      why = plan.increasePct === null ? 'Your physio gave no weekly increase, so it stays the same.' : `Your physio’s starting amount: ${text(plan.startAmount)}.`;
    }
  }
  if (problem !== null && before.amount > 0 && allowed > before.amount) {
    allowed = Math.max(Math.min(allowed, before.amount), 0);
    why = 'No more than last week, because you reported a problem.';
  }
  const warnings: string[] = [];
  if (done.amount > allowed) warnings.push(`${text(done.amount)} this week is over the ${text(allowed)} your physio’s plan allows.`);
  if (plan.timesPerWeek !== null && done.days > plan.timesPerWeek) {
    warnings.push(`${done.days} days this week is more than the ${plan.timesPerWeek} in your physio’s plan.`);
  }
  return { done, before, allowed, why, warnings };
}

export function amountText(n: number, kind: ImpactKind, unit: ImpactUnit): string {
  const value = formatNumber(n, 0);
  if (unit === 'meters') return `${value} m`;
  if (unit === 'seconds') return `${value} s`;
  if (kind === 'turn') return `${value} ${n === 1 ? 'turn' : 'turns'} per side`;
  return `${value} ${n === 1 ? 'jump' : 'jumps'}`;
}

/** "3 × 10 jumps", "6 × 20 m, left". */
export function describeImpact(log: ImpactLog): string {
  const each =
    log.meters !== null || log.seconds !== null
      ? [log.meters === null ? '' : `${formatNumber(log.meters, 1)} m`, log.seconds === null ? '' : `${formatNumber(log.seconds, 1)} s`].filter(Boolean).join(' in ')
      : `${log.count ?? 0} ${log.kind === 'turn' ? 'turns' : 'jumps'}`;
  const side = log.side === null ? (log.kind === 'turn' ? ', each side' : '') : `, ${log.side}`;
  return `${log.sets} × ${each}${side}`;
}

// ---------------------------------------------------------- the day after

/** From here pain is "keep an eye on it" on the scale the app uses. See notes/evidence.md. */
export const PAIN_WATCH = 3;
/** How many days a report keeps the app from suggesting more. */
const REPORT_DAYS = 7;

type Report = Pick<DayCheck, 'day' | 'pain' | 'swelling' | 'givingWay'>;

/** What's wrong in a check, in words, or null if nothing is. */
export function problemIn(check: Report): string | null {
  const parts = [
    check.givingWay ? 'giving way' : '',
    check.swelling !== null && check.swelling !== 'none' ? 'swelling' : '',
    check.pain !== null && check.pain >= PAIN_WATCH ? `pain ${check.pain}` : '',
  ].filter(Boolean);
  return parts.length === 0 ? null : parts.join(', ').replace(/, ([^,]*)$/, ' and $1');
}

/** The problem in the newest check, if that's recent. A later check without one clears it. */
export function openProblem(checks: readonly (Report | CheckIn)[], today: DayKey): { day: DayKey; text: string } | null {
  const last = checks.filter((c) => c.day <= today).reduce<Report | null>((a, c) => (a === null || c.day >= a.day ? c : a), null);
  if (!last || daysBetween(last.day, today) >= REPORT_DAYS) return null;
  // On the same day, any of them counts.
  const text = checks.filter((c) => c.day === last.day).map(problemIn).find((t) => t !== null) ?? null;
  return text === null ? null : { day: last.day, text };
}

/** Exercises where a sore joint of the leg matters. */
export const trainsLegs = (exercise: Pick<Exercise, 'muscles'>): boolean =>
  Object.entries(exercise.muscles).some(([m, weight]) => weight >= 1 && MUSCLE_REGION[m as keyof typeof MUSCLE_REGION] === 'lower');
