import {
  ADD_WEIGHT_MAX_RPE,
  DELOAD_FRACTION,
  E1RM_MAX_REPS,
  LAYOFF_DAYS,
  SECONDS_STEP,
  STALL_SESSIONS,
} from './defaults';
import { daysBetween, formatDay } from './dates';
import { averageRpe, effortText } from './effort';
import { mainMuscle, mainRegion } from './muscles';
import { closestLoad } from './plates';
import { ceilingText, loadCeiling, NO_RULES, withinRules, type ExerciseRules } from './rehab';
import { countsForProgress, fullSets, mainWeight, sessionsForSide } from './sessions';
import { estimateOneRepMax, expectedReps } from './strength';
import type {
  DayKey,
  EffortScale,
  Exercise,
  ExerciseSession,
  ProgressionMethod,
  SetTarget,
  SetValues,
  Side,
  Suggestion,
  SuggestionKind,
  Units,
  WorkoutSet,
} from './types';
import { formatClock, formatWeight, heavier, KG_PER_LB, sameWeight } from './units';

/**
 * What to lift next time, always with the reason.
 *
 * Rep range (for size): stay at a weight until every set reaches the top of
 * the range without going all out, then add a small step.
 * Linear (for strength): add a step whenever every set hits its reps; back off
 * after two misses in a row.
 */

export interface ProgressionInput {
  exercise: Exercise;
  target: SetTarget;
  method: ProgressionMethod;
  /** Finished sessions of this exercise, newest first. */
  history: readonly ExerciseSession[];
  today: DayKey;
  units: Units;
  effortScale: EffortScale;
  rules?: ExerciseRules;
  /** The bar (null if there is none) and plates to load it with. Left out: nothing is rounded. */
  load?: { barKg: number | null; platesKg: readonly number[] };
  /** Work it out for one side only, when left and right are logged apart. */
  side?: Side | null;
}

/** Smallest sensible jump for an exercise, in the user's own plates. */
export function incrementFor(exercise: Exercise, units: Units): number {
  if (exercise.incrementKg !== null) return exercise.incrementKg;
  const legs = mainRegion(exercise.muscles) === 'lower';
  const hand = exercise.equipment === 'dumbbell' || exercise.equipment === 'kettlebell';
  // Small exercises such as raises, curls and extensions: a normal step is a big jump there.
  // Calves are the exception: one joint, but strong.
  const small = !exercise.compound && exercise.equipment !== 'bodyweight' && mainMuscle(exercise.muscles) !== 'calves';
  if (units === 'imperial') {
    if (hand) return (small ? 2.5 : 5) * KG_PER_LB;
    if (small) return (exercise.equipment === 'cable' ? 2.5 : 5) * KG_PER_LB;
    return (legs && exercise.equipment !== 'bodyweight' ? 10 : 5) * KG_PER_LB;
  }
  if (hand) return small ? 1 : 2;
  if (small) return exercise.equipment === 'cable' ? 1.25 : 2.5;
  return legs && exercise.equipment !== 'bodyweight' ? 5 : 2.5;
}

/** Weights that exist without a bar: quarter kilos or half pounds. */
function isRealWeight(kg: number, units: Units): boolean {
  const grid = units === 'metric' ? 0.25 : KG_PER_LB / 2;
  return Math.abs(kg - Math.round(kg / grid) * grid) < 0.01;
}

/**
 * The closest weight you can really put on. With a bar that depends on the
 * plates. Without one, only odd weights change: 42.5 kg becomes 95 lb after
 * switching units, but a machine that goes to 38.5 kg keeps it. Null when
 * nothing fits in that direction.
 */
function fitWeight(
  kg: number,
  units: Units,
  load: ProgressionInput['load'],
  direction: 'down' | 'nearest' | 'up',
): number | null {
  if (!load) return kg;
  if (load.barKg !== null) return load.platesKg.length > 0 ? closestLoad(kg, load.barKg, load.platesKg, direction) : Math.max(kg, load.barKg);
  if (isRealWeight(kg, units)) return kg;
  const step = units === 'metric' ? 2.5 : 5 * KG_PER_LB;
  const round = { down: Math.floor, nearest: Math.round, up: Math.ceil }[direction];
  return round(kg / step + (direction === 'down' ? 1e-6 : direction === 'up' ? -1e-6 : 0)) * step;
}

/** Whole steps down that land 5 to 10% lower, but always at least one step. */
export function lighterWeight(weightKg: number, stepKg: number): number {
  const steps = Math.max(1, Math.floor((weightKg * DELOAD_FRACTION) / stepKg + 1e-6));
  return Math.max(0, weightKg - steps * stepKg);
}

interface Summary {
  session: ExerciseSession;
  /** Working sets at the main weight or heavier. */
  sets: WorkoutSet[];
  weight: number | null;
  setCount: number;
  lowestReps: number;
  totalReps: number;
  averageReps: number;
  rpe: number | null;
}

function summarise(session: ExerciseSession): Summary | null {
  const working = session.sets.filter(countsForProgress);
  if (working.length === 0) return null;
  const weight = mainWeight(working);
  const sets =
    weight === null ? working : working.filter((s) => s.weightKg !== null && !heavier(weight, s.weightKg));
  const reps = sets.map((s) => s.reps ?? 0);
  const totalReps = reps.reduce((a, b) => a + b, 0);
  return {
    session,
    sets,
    weight,
    setCount: fullSets(sets),
    lowestReps: Math.min(...reps),
    totalReps,
    averageReps: totalReps / reps.length,
    rpe: averageRpe(sets),
  };
}

/** No better than the session before it, by total and by average. */
const notBetter = (newer: Summary, older: Summary): boolean =>
  newer.totalReps <= older.totalReps && newer.averageReps <= older.averageReps;

const sameLoad = (a: Summary, b: Summary): boolean =>
  a.weight === null || b.weight === null ? a.weight === b.weight : sameWeight(a.weight, b.weight);

function list(values: number[]): string {
  return values.length > 1 && values.every((v) => v === values[0])
    ? `${values.length} × ${values[0]}`
    : values.join(', ');
}

export function suggestNext(input: ProgressionInput): Suggestion {
  const { exercise, target, method, today, units, effortScale } = input;
  const rules = input.rules ?? NO_RULES;
  const summaries = sessionsForSide(input.history, input.side ?? null)
    .map(summarise)
    .filter((s): s is Summary => s !== null);
  const last = summaries[0] ?? null;

  const make = (
    kind: SuggestionKind,
    reason: string,
    values: Partial<Pick<Suggestion, 'weightKg' | 'reps' | 'seconds'>> = {},
  ): Suggestion => ({
    kind,
    reason,
    weightKg: values.weightKg ?? null,
    reps: values.reps ?? null,
    seconds: values.seconds ?? null,
    basedOnDay: last?.session.day ?? null,
  });
  /** "60 kg", or "20 kg of help" on an assisted exercise. */
  const w = (kg: number) => (kg < 0 ? `${formatWeight(-kg, units, true)} of help` : formatWeight(kg, units, true));
  const fit = (kg: number, direction: 'down' | 'nearest' | 'up') => fitWeight(kg, units, input.load, direction);
  const when = last ? formatDay(last.session.day, 'medium') : '';

  if (rules.blocked !== null) return make('blocked', rules.blocked);

  if (rules.prescription) {
    const p = rules.prescription;
    const load = loadCeiling(rules) ?? last?.weight ?? null;
    const dose =
      p.seconds !== null
        ? `${p.sets} × ${formatClock(p.seconds)}`
        : p.repMax !== null
          ? `${p.sets} × ${p.repMin !== null && p.repMin !== p.repMax ? `${p.repMin}–` : ''}${p.repMax}`
          : `${p.sets} sets`;
    const doseLoad = load === null ? null : fit(load, 'down');
    const at = p.loadKg !== null ? ` at ${w(p.loadKg)}` : '';
    const open =
      p.loadKg === null && load !== null
        ? ` No weight in the plan, so this repeats your last one. Ask before going heavier.`
        : '';
    const loadable =
      load === null || (doseLoad !== null && sameWeight(doseLoad, load))
        ? ''
        : doseLoad === null
          ? ` That’s lighter than the empty bar (${w(input.load?.barKg ?? 0)}). Pick a lighter bar.`
          : ` ${w(doseLoad)} is the closest you can load without going over.`;
    return make('prescribed', `From your rehab plan: ${dose}${at}.${open}${loadable}`, {
      weightKg: doseLoad,
      reps: withinRules({ weightKg: null, reps: p.repMax, seconds: null, meters: null }, rules).reps,
      seconds: p.seconds,
    });
  }

  const ceiling = loadCeiling(rules);
  const limitText = ceilingText(rules, units);
  /** Never suggest more than is allowed, or a weight that can't be loaded. */
  const capped = (s: Suggestion): Suggestion => {
    const reps = s.reps !== null && rules.maxReps !== null ? Math.min(s.reps, rules.maxReps) : s.reps;
    if (s.weightKg === null) return { ...s, reps };
    const allowed = ceiling === null ? null : fit(ceiling, 'down');
    if (ceiling !== null && allowed === null) {
      const bar = input.load?.barKg ?? 0;
      return {
        ...s,
        kind: 'capped',
        weightKg: null,
        reps,
        reason: `${limitText}, and that’s lighter than the empty bar (${w(bar)}). Pick another exercise or a lighter bar.`,
      };
    }
    if (ceiling !== null && heavier(s.weightKg, ceiling)) {
      return { ...s, kind: 'capped', weightKg: allowed, reps, reason: `${limitText}, so stay there.` };
    }
    const near = fit(s.weightKg, rules.holdLoad ? 'down' : 'nearest') ?? fit(s.weightKg, 'nearest');
    const weightKg = near !== null && allowed !== null && heavier(near, allowed) ? allowed : near;
    const moved = weightKg !== null && !sameWeight(weightKg, s.weightKg);
    return { ...s, weightKg, reps, reason: moved ? `${s.reason} ${w(weightKg)} is the closest you can load.` : s.reason };
  };

  if (exercise.metric === 'cardio') {
    if (!last) return make('first', 'Go at an easy pace and note how it felt.');
    const set = last.sets[0];
    return make('repeat', `Last time (${when}) is filled in.`, { seconds: set?.seconds ?? null });
  }

  if (exercise.metric === 'time' && last && rules.holdReason) {
    return capped(make('repeat', `Last time (${when}) is filled in. ${rules.holdReason}`, { seconds: last.sets[0]?.seconds ?? null }));
  }
  if (exercise.metric === 'time') return capped(suggestTime(last, target, make, when));

  const goalReps = target.repMax ?? target.repMin;
  if (!last && ceiling !== null) {
    const start = input.history.length > 0 ? ceiling : null;
    return capped(
      make('capped', `${limitText}. Start at a weight that feels easy, and don’t go over it.`, { weightKg: start, reps: goalReps }),
    );
  }
  if (!last) {
    const ask =
      exercise.metric === 'reps'
        ? 'Do what you can with good form and log it.'
        : goalReps !== null
          ? `Pick a weight you could lift about ${goalReps + 2} times.`
          : 'Start light and log what you do.';
    return capped(make('first', ask, { reps: goalReps }));
  }

  const lastReps = last.sets.map((s) => s.reps ?? 0);
  const did = last.weight !== null ? `${list(lastReps)} at ${w(last.weight)}` : `${list(lastReps)} reps`;

  if (rules.holdLoad) {
    return capped(
      make(
        'repeat',
        `Last time (${when}): ${did}. ${rules.holdReason ?? 'Your rehab plan covers this, so stay there until your clinician says you can go up.'}`,
        { weightKg: last.weight, reps: lastReps[0] ?? null },
      ),
    );
  }
  if (method === 'manual' || goalReps === null) {
    return capped(
      make('repeat', `Last time (${when}): ${did}.`, { weightKg: last.weight, reps: lastReps[0] ?? null }),
    );
  }

  const step = incrementFor(exercise, units);
  const weighted = last.weight !== null && (exercise.metric === 'weightReps' || last.weight !== 0);
  const assisted = weighted && (last.weight as number) < 0;
  /** What to go back to: a lighter weight, or more help. */
  const easier = () => {
    const from = last.weight as number;
    if (assisted) return fit(from - step, 'down') ?? from - step;
    const lower = lighterWeight(from, step);
    return fit(lower, 'down') ?? fit(lower, 'up') ?? lower;
  };
  const atTheBar = (kg: number) => !heavier(last.weight as number, kg);

  const away = daysBetween(last.session.day, today);
  if (away > LAYOFF_DAYS && last.weight !== 0) {
    const weeks = `It's been ${Math.floor(away / 7)} weeks.`;
    if (!weighted) {
      return capped(
        make('reduce', `${weeks} Do fewer reps than your last ${list(lastReps)} and build back up.`, {
          reps: fewerReps(last.lowestReps),
        }),
      );
    }
    const lighter = easier();
    const how = assisted ? `Take more help than your last ${w(last.weight as number)}` : `Start lighter than your last ${w(last.weight as number)}`;
    return capped(make('reduce', `${weeks} ${how} and build back up.`, { weightKg: lighter, reps: goalReps }));
  }

  const enoughSets = last.setCount >= target.sets;
  const allReps = last.lowestReps >= goalReps;
  const effort = last.rpe !== null ? `, average ${effortText(last.rpe, effortScale)}` : '';
  const effortLimit = method === 'linear' ? (target.rpe ?? 10) : ADD_WEIGHT_MAX_RPE;
  const tooHard = last.rpe !== null && last.rpe > effortLimit + 1e-6;

  if (allReps && enoughSets && !tooHard) {
    if (!weighted) {
      const extra = fit(step, 'up') ?? step;
      return capped(
        make(
          'addWeight',
          `You did ${did} last time (${when}), the top of your range. Add ${w(extra)} and start again at ${target.repMin ?? goalReps} reps. No way to add weight? Dismiss this and do them slower.`,
          { weightKg: extra, reps: target.repMin ?? goalReps },
        ),
      );
    }
    const wanted = (last.weight as number) + step;
    const next = fit(wanted, 'up') ?? wanted;
    const reps = method === 'linear' ? goalReps : repsAtNewWeight(last, next, target, goalReps);
    const aim = next === 0 ? 'Try it without help' : `Try ${w(next)}`;
    return capped(
      make('addWeight', `You did ${did} last time (${when})${effort}. ${aim}.`, {
        weightKg: next,
        reps,
      }),
    );
  }

  const [, second] = summaries;
  const same = summaries.slice(0, STALL_SESSIONS).filter((s) => sameLoad(s, last));
  const hasRun = same.length === STALL_SESSIONS;

  // Bodyweight and assisted work: twice under the bottom of the range is too hard.
  const floor = method === 'linear' ? goalReps : (target.repMin ?? goalReps);
  const tooFew = (s: Summary) => s.lowestReps < floor;
  if ((!weighted || assisted) && second && sameLoad(last, second) && tooFew(last) && tooFew(second)) {
    if (assisted) {
      const help = easier();
      return capped(
        make('reduce', `You stayed under ${floor} reps with ${w(last.weight as number)} two sessions in a row. Take ${w(help)} and work back down.`, {
          weightKg: help,
          reps: goalReps,
        }),
      );
    }
    const fewer = Math.max(1, last.lowestReps);
    return capped(
      make('reduce', `You stayed under ${floor} reps two sessions in a row. Aim for ${fewer} on every set with good form, then build up.`, {
        weightKg: last.weight,
        reps: fewer,
      }),
    );
  }

  if (weighted && (last.weight as number) > 0) {
    const missed = (s: Summary) => s.lowestReps < goalReps;
    if (method === 'linear' && second && sameLoad(last, second) && missed(last) && missed(second)) {
      const lighter = easier();
      if (atTheBar(lighter)) {
        return capped(
          make('repeat', `You've missed reps at ${w(last.weight as number)} twice, and the bar doesn’t get lighter. Aim for fewer reps, or pick an easier exercise.`, {
            weightKg: last.weight,
            reps: Math.max(1, last.lowestReps),
          }),
        );
      }
      return capped(
        make(
          'reduce',
          `You've missed reps at ${w(last.weight as number)} two sessions in a row. Drop to ${w(lighter)} and work back up.`,
          { weightKg: lighter, reps: goalReps },
        ),
      );
    }

    const stalled = hasRun && same.every((s, i) => i === 0 || notBetter(same[i - 1] as Summary, s));
    const harder =
      hasRun &&
      same.every((s, i) => {
        if (i === 0) return s.rpe !== null;
        const newer = same[i - 1] as Summary;
        return s.rpe !== null && newer.rpe !== null && newer.rpe > s.rpe && newer.totalReps <= s.totalReps;
      });
    const lighter = easier();
    if ((stalled || harder) && !atTheBar(lighter)) {
      const why = harder
        ? `${w(last.weight as number)} has felt harder three sessions in a row`
        : `No progress at ${w(last.weight as number)} in three sessions`;
      return capped(
        make('deload', `${why}. Take a lighter week at ${w(lighter)}, then come back.`, {
          weightKg: lighter,
          reps: goalReps,
        }),
      );
    }
  }

  if (allReps && enoughSets && tooHard) {
    return capped(
      make(
        'repeat',
        `You got every rep, but it was close to your limit${effort.replace(', average', ':')}. Repeat it before adding weight.`,
        { weightKg: last.weight, reps: goalReps },
      ),
    );
  }
  if (allReps && !enoughSets) {
    return capped(
      make('repeat', `You did ${last.setCount} of ${target.sets} sets last time (${when}). Finish them all before adding weight.`, {
        weightKg: last.weight,
        reps: goalReps,
      }),
    );
  }
  return capped(
    make(
      'addReps',
      method === 'linear'
        ? `You did ${did} last time (${when}). Aim for ${goalReps} on every set.`
        : `You did ${did} last time (${when}). Same weight, one more rep. Add weight once every set hits ${goalReps}.`,
      { weightKg: last.weight, reps: Math.min(goalReps, last.lowestReps + 1) },
    ),
  );
}

function suggestTime(
  last: Summary | null,
  target: SetTarget,
  make: (k: SuggestionKind, r: string, v?: Partial<Suggestion>) => Suggestion,
  when: string,
): Suggestion {
  const goal = target.seconds;
  if (!last) return make('first', 'Stop when your form slips.', { seconds: goal });
  const held = last.sets.map((s) => s.seconds ?? 0);
  const shortest = Math.min(...held);
  const did = held.map(formatClock).join(', ');
  if (goal === null || (shortest >= goal && last.setCount >= target.sets)) {
    return make('addReps', `You held ${did} last time (${when}). Add ${SECONDS_STEP} seconds.`, {
      weightKg: last.weight,
      seconds: shortest + SECONDS_STEP,
    });
  }
  return make('repeat', `You held ${did} last time (${when}). Aim for ${formatClock(goal)} on every set.`, {
    weightKg: last.weight,
    seconds: goal,
  });
}

/** About a fifth fewer, and at least one fewer where there is one. */
const fewerReps = (reps: number): number => Math.max(1, Math.min(reps - 1, Math.ceil(reps * 0.8)));

/** After adding weight you'll get fewer reps. Estimate how many, within the range. */
function repsAtNewWeight(last: Summary, nextKg: number, target: SetTarget, top: number): number {
  const best = Math.max(
    0,
    ...last.sets.map((s) => estimateOneRepMax(s.weightKg, Math.min(s.reps ?? 0, E1RM_MAX_REPS)) ?? 0),
  );
  const low = target.repMin ?? 1;
  if (best <= 0 || nextKg <= 0) return low;
  return Math.min(top, Math.max(low, expectedReps(best, nextKg)));
}

/**
 * Numbers to pre-fill for each set of the next session. When the plan is "one
 * more rep", only the first set that has room gets it, so ticking every set
 * without looking never claims much more than you did last time.
 */
export function plannedSets(
  suggestion: Suggestion,
  target: SetTarget,
  lastSession: ExerciseSession | null,
): SetValues[] {
  const lastWorking = (lastSession?.sets ?? []).filter(countsForProgress);
  const top = target.repMax;
  const pastTop = top !== null && suggestion.reps !== null && suggestion.reps > top;
  let bonusGiven = false;

  return Array.from({ length: Math.max(1, target.sets) }, (_, i) => {
    let reps = suggestion.reps;
    const before = lastWorking[i] ?? lastWorking[lastWorking.length - 1];
    if (suggestion.kind === 'addReps' && before && before.reps !== null) {
      const room = top === null || pastTop || before.reps < top;
      reps = room && !bonusGiven ? before.reps + 1 : before.reps;
      if (room) bonusGiven = true;
      if (top !== null && !pastTop) reps = Math.min(reps, top);
    }
    return {
      weightKg: suggestion.weightKg,
      reps,
      seconds: suggestion.seconds,
      meters: target.meters,
    };
  });
}
