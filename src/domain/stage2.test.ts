import { describe, expect, it } from 'vitest';
import { BENCH, context, CURL, entry, exercise, item, LEG_EXT, phase, plan, PLANK, PULLUP, set, SQUAT, workout } from '../../tests/fixtures';
import { LIBRARY_BY_ID } from '@/library/exercises';
import { attachHeart } from './heart';
import { directMuscles, helperMuscles, mainMuscle } from './muscles';
import { platesFor, closestLoad } from './plates';
import { ghostValues } from './prefill';
import { incrementFor, suggestNext, type ProgressionInput } from './progression';
import { generalLimits, limitWarnings, rulesForExercise } from './rehab';
import { sessionsFor, volumeLoad, workoutVolumeLoad } from './sessions';
import { defaultSettings, PLATES, withUnits } from './settings';
import type { Exercise, LimitType, RehabLimit, SetTarget, WorkoutSet } from './types';
import { displayToKg, KG_PER_LB, kgToDisplay } from './units';
import { buildEntry, movedTo } from './workoutOps';

const target = (over: Partial<SetTarget> = {}): SetTarget => ({ sets: 3, repMin: 6, repMax: 10, seconds: null, meters: null, weightKg: null, rpe: null, ...over });
const sets = (weight: number | null, reps: number[], over: Partial<WorkoutSet> = {}) => reps.map((r) => set(weight, r, over));
const history = (id: string, ...sessions: WorkoutSet[][]) =>
  sessionsFor(id, sessions.map((s, i) => workout(`2026-01-0${1 + i * 2}`, [entry(id, s)])));
const suggest = (over: Partial<ProgressionInput>) =>
  suggestNext({ exercise: BENCH, target: target(), method: 'repRange', history: [], today: '2026-01-10', units: 'metric', effortScale: 'rir', ...over });
const limit = (type: LimitType, value: number | null, over: Partial<RehabLimit> = {}): RehabLimit => ({ id: type, type, exerciseId: null, muscle: 'quads', value, note: '', createdAt: 0, ...over });
const limited = (limits: RehabLimit[]) => [plan({ phases: [phase({ limits, selfProgress: true })] })];

describe('limits hold everywhere', () => {
  const ctx = (limits: RehabLimit[], past: WorkoutSet[]) =>
    context({ plans: limited(limits), history: [workout('2026-01-20', [entry('squat', past)])] });
  const planned = (limits: RehabLimit[], past: WorkoutSet[], over = {}) =>
    buildEntry(SQUAT, item({ exerciseId: 'squat', repMin: 6, repMax: 10, ...over }), ctx(limits, past)).sets.map((s) => s.planned);

  it('in the reps that are filled in', () => {
    for (const p of planned([limit('maxReps', 8)], sets(60, [8, 8, 8]))) expect(p?.reps).toBeLessThanOrEqual(8);
    for (const p of planned([limit('maxReps', 8)], sets(60, [10, 9, 9]))) expect(p?.reps).toBeLessThanOrEqual(8);
  });

  it('in prescribed reps', () => {
    const p = plan({
      phases: [phase({
        limits: [limit('maxReps', 8)],
        prescriptions: [{ id: 'p', exerciseId: 'squat', sets: 3, repMin: 10, repMax: 12, seconds: null, loadKg: 30, restSec: null, perWeek: null, note: '', source: 'clinician' }],
      })],
    });
    for (const s of buildEntry(SQUAT, null, context({ plans: [p] })).sets) expect(s.planned?.reps).toBe(8);
  });

  it('in the number of sets', () => {
    expect(planned([limit('maxSets', 2)], sets(60, [8, 8, 8]), { sets: 4 })).toHaveLength(2);
  });

  it('in numbers copied from last time', () => {
    const plans = limited([limit('maxLoad', 40), limit('maxReps', 8)]);
    const rules = rulesForExercise(SQUAT, plans);
    const e = entry('squat', [set(null, null, { completedAt: null })]);
    const last = history('squat', sets(80, [12]))[0]!;
    expect(ghostValues(e, 0, last, rules)).toMatchObject({ weightKg: 40, reps: 8 });
    const blocked = rulesForExercise(SQUAT, limited([limit('block', null)]));
    expect(ghostValues(e, 0, last, blocked)).toMatchObject({ weightKg: null, reps: null });
  });

  it('after a session that went past the limit', () => {
    const over = sets(80, [8, 8, 8], { limitWarnings: ['too heavy'] });
    const s = suggest({ exercise: SQUAT, history: history('squat', over), rules: rulesForExercise(SQUAT, limited([limit('maxLoad', 40)])) });
    expect(s).toMatchObject({ kind: 'capped', weightKg: 40 });
    expect(s.reason).not.toContain('12 times');
  });

  it('for a maximum the user set without any rehab plan', () => {
    const e = exercise({ maxKg: 60 });
    const rules = rulesForExercise(e, []);
    const s = suggest({ exercise: e, history: history('bench', sets(60, [10, 10, 10])), rules });
    expect(s).toMatchObject({ kind: 'capped', weightKg: 60 });
    expect(s.reason).toContain('Your own maximum');
    expect(limitWarnings(rules, { weightKg: 62.5, reps: 5 }, 1, 'metric')[0]).toContain('your own maximum');
    expect(rules.painStop).toBeNull();
  });

  it('warns when a covered muscle only helps', () => {
    const e = exercise({ id: 'dl', muscles: { hamstrings: 1, quads: 0.5 } });
    expect(rulesForExercise(e, [plan({ muscles: ['quads'] })]).cautions[0]).toContain('quads');
  });

  it('lists the limits for everything', () => {
    const plans = limited([limit('weightBearing', null, { muscle: null, note: 'Half weight only' }), limit('maxRange', 90, { muscle: null }), limit('maxLoad', 40)]);
    expect(generalLimits(plans, 'metric')).toEqual(['Half weight only', 'Bend no further than 90°']);
    expect(generalLimits([{ ...plans[0]!, status: 'paused' }], 'metric')).toEqual([]);
  });
});

describe('assisted and bodyweight', () => {
  it('gives more help after two misses in a row', () => {
    const s = suggest({ exercise: PULLUP, history: history('pullup', sets(-20, [5, 4, 4]), sets(-20, [5, 4, 3])) });
    expect(s).toMatchObject({ kind: 'reduce', weightKg: -22.5 });
    expect(s.reason).toContain('help');
  });

  it('gives more help after a long break', () => {
    const s = suggest({ exercise: PULLUP, today: '2026-04-01', history: history('pullup', sets(-20, [10, 10, 10])) });
    expect(s.kind).toBe('reduce');
    expect(s.weightKg).toBeLessThan(-20);
  });

  it('asks for fewer reps when plain bodyweight keeps missing', () => {
    const s = suggest({ exercise: PULLUP, history: history('pullup', sets(null, [5, 4, 4]), sets(null, [5, 4, 4])) });
    expect(s).toMatchObject({ kind: 'reduce', weightKg: null, reps: 4 });
  });

  it('adds weight above the top of the range, not ever more reps', () => {
    for (const reps of [10, 14]) {
      const s = suggest({ exercise: PULLUP, history: history('pullup', sets(null, [reps, reps, reps])) });
      expect(s).toMatchObject({ kind: 'addWeight', weightKg: 2.5, reps: 6 });
    }
  });

  it('keeps holds and unrelated lifts as they were', () => {
    expect(suggest({ exercise: PLANK, target: target({ repMin: null, repMax: null, seconds: 30 }), history: history('plank', [set(null, null, { seconds: 30 })]) }).kind).toBe('repeat');
  });
});

describe('weights that can be loaded', () => {
  const kg = PLATES.metric;
  const setup = { barKg: 20, platesKg: kg };

  it('finds the closest load, also when the biggest plates don’t fit', () => {
    expect(closestLoad(61, 20, kg, 'nearest')).toBe(60);
    expect(closestLoad(61, 20, kg, 'up')).toBe(62.5);
    expect(closestLoad(15, 20, kg, 'nearest')).toBe(20);
    expect(closestLoad(15, 20, kg, 'down')).toBeNull();
    expect(platesFor(100, 20, [25, 20]).perSide).toEqual([20, 20]);
  });

  it('rounds up to a step the plates allow', () => {
    expect(suggest({ history: history('bench', sets(60, [10, 10, 10])), load: { barKg: 20, platesKg: [20, 10, 5, 2.5] } }).weightKg).toBe(65);
  });

  it('gives round pounds after switching from kilograms', () => {
    const s = withUnits(defaultSettings('en-GB'), 'imperial');
    for (const [weight, reps] of [[60, 10], [100, 8], [82.5, 7]] as const) {
      const out = suggest({ units: 'imperial', history: history('bench', sets(weight, [reps, reps, reps])), load: { barKg: s.barKg, platesKg: s.platesKg } });
      const lb = kgToDisplay(out.weightKg as number, 'imperial');
      expect(Math.abs(lb / 5 - Math.round(lb / 5))).toBeLessThan(0.001);
    }
    const machine = suggest({ exercise: LEG_EXT, units: 'imperial', history: history('leg-ext', sets(40, [8, 8, 8])), load: { barKg: null, platesKg: s.platesKg } });
    expect(kgToDisplay(machine.weightKg as number, 'imperial') % 5).toBeCloseTo(0);
  });

  it('never goes under the bar or over the limit', () => {
    const light = suggest({ method: 'linear', history: history('bench', sets(20, [4, 4, 4]), sets(20, [4, 4, 4])), load: setup });
    expect(light.weightKg).toBe(20);
    const rules = rulesForExercise(SQUAT, limited([limit('maxLoad', 41)]));
    expect(suggest({ exercise: SQUAT, rules, history: history('squat', sets(60, [10, 10, 10])), load: setup }).weightKg).toBe(40);
    const low = rulesForExercise(SQUAT, limited([limit('maxLoad', 15)]));
    const none = suggest({ exercise: SQUAT, rules: low, history: history('squat', sets(20, [8, 8, 8])), load: setup });
    expect(none.weightKg).toBeNull();
    expect(none.reason).toContain('lighter than the empty bar');
  });

  it('leaves odd but real machine weights alone', () => {
    expect(suggest({ exercise: LEG_EXT, history: history('leg-ext', sets(38.5, [8, 8, 8])), load: { barKg: null, platesKg: kg } }).weightKg).toBe(38.5);
  });
});

describe('smaller steps for small exercises', () => {
  const lib = (id: string): Exercise => exercise({ ...LIBRARY_BY_ID.get(id)!, incrementKg: null });
  it('depends on the exercise', () => {
    expect(incrementFor(lib('lateral-raise-dumbbell'), 'metric')).toBe(1);
    expect(incrementFor(LEG_EXT, 'metric')).toBe(2.5);
    expect(incrementFor(CURL, 'imperial')).toBeCloseTo(2.5 * KG_PER_LB);
    expect(incrementFor(lib('bench-press-dumbbell'), 'metric')).toBe(2);
    expect(incrementFor(lib('squat-barbell'), 'metric')).toBe(5);
    expect(incrementFor({ ...LEG_EXT, incrementKg: 5 }, 'metric')).toBe(5);
  });
});

describe('muscles', () => {
  const lib = (id: string) => LIBRARY_BY_ID.get(id)!.muscles;
  it('counts the second big muscle too and keeps the first one first', () => {
    expect(directMuscles(lib('squat-barbell'))).toEqual(['quads', 'glutes']);
    expect(directMuscles(lib('rdl-barbell'))).toEqual(['hamstrings', 'glutes']);
    expect(directMuscles(lib('row-barbell'))).toEqual(['upperBack', 'lats']);
    expect(mainMuscle(lib('row-barbell'))).toBe('upperBack');
    expect(helperMuscles(lib('lat-pulldown'))).toContain('upperBack');
  });
});

describe('weight moved', () => {
  const lib = (id: string) => LIBRARY_BY_ID.get(id)!;
  it('is the same for one-sided work, logged together or apart', () => {
    const together = volumeLoad(sets(20, [10]), LEG_EXT);
    const apart = volumeLoad([set(20, 10, { side: 'left' }), set(20, 10, { side: 'right' })], LEG_EXT);
    expect(together).toBe(400);
    expect(apart).toBe(400);
  });
  it('counts both dumbbells, and one where one is used', () => {
    expect(volumeLoad(sets(20, [10]), lib('bench-press-dumbbell'))).toBe(400);
    expect(volumeLoad(sets(20, [10]), lib('pullover-dumbbell'))).toBe(200);
    expect(volumeLoad(sets(20, [10]), lib('row-dumbbell-single'))).toBe(400);
    expect(volumeLoad(sets(20, [10]), lib('split-squat-bulgarian'))).toBe(800);
    expect(workoutVolumeLoad(workout('2026-01-01', [entry('bench', sets(100, [5]))]), new Map([['bench', BENCH]]))).toBe(500);
  });
});

describe('heart rate per set', () => {
  it('needs readings during the set, not just before it', () => {
    const w = workout('2026-01-01', [entry('bench', [set(60, 8, { completedAt: 1_000_000 }), set(60, 8, { completedAt: 1_180_000 })])]);
    const samples = [960_000, 980_000, 1_000_000, 1_100_000].map((at, i) => ({ at, bpm: 110 + i }));
    const [first, second] = attachHeart(w, samples).entries[0]!.sets;
    expect(first!.heart?.peak).toBe(112);
    expect(second!.heart).toBeNull();
  });
});

describe('changing the start time after travelling', () => {
  it('keeps the day the workout was done on', () => {
    // 06:00 on 2 May in Tokyo, looked at from Amsterdam: 23:00 on 1 May.
    const startedAt = Date.UTC(2026, 4, 1, 21, 0);
    const w = { ...workout('2026-05-02', []), startedAt };
    const next = movedTo(w, '2026-05-02', '23:10');
    expect(next.startedAt - startedAt).toBe(10 * 60_000);
    expect(next.day).toBe('2026-05-02');
    expect(movedTo(w, '2026-05-02', '23:00').startedAt).toBe(startedAt);
    expect(movedTo(w, '2026-05-03', '23:00').startedAt - startedAt).toBe(86_400_000);
  });
});

it('keeps pounds and kilograms exact', () => expect(displayToKg(45, 'imperial')).toBeCloseTo(20.41, 2));
