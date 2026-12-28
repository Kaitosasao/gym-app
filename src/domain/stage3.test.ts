import { describe, expect, it } from 'vitest';
import { LIBRARY_BY_ID } from '@/library/exercises';
import { PROGRAMS } from '@/library/programs';
import { entry, item, routine, set, workout } from '../../tests/fixtures';
import { impactWeek, openProblem, problemIn } from './impact';
import { isUpNext, lastRotation, moveOn, plannedWeek, upNext } from './rotation';
import type { ImpactLog, ImpactPlan, Routine } from './types';

const R = ['a', 'b', 'c'].map((id) => routine({ id, name: id }));
const all = [...R, routine({ id: 'other' })];

describe('rotation', () => {
  const settings = { rotation: ['a', 'b', 'c'], rotationNext: 'b' };
  it('only moves on when the next one is done', () => {
    expect(upNext(settings, all)!.id).toBe('b');
    expect(isUpNext(settings, all, 'a')).toBe(false); // the same one twice
    expect(isUpNext(settings, all, 'other')).toBe(false);
    expect(isUpNext(settings, all, null)).toBe(false);
    expect(isUpNext(settings, all, 'b')).toBe(true);
    expect(moveOn(settings, all)).toEqual({ rotationNext: 'c' });
    expect(moveOn({ ...settings, rotationNext: 'c' }, all)).toEqual({ rotationNext: 'a' });
  });
  it('carries on when a routine was deleted or nothing was done yet', () => {
    expect(upNext(settings, all.filter((r) => r.id !== 'b'))!.id).toBe('c');
    expect(upNext({ rotation: ['a', 'b'], rotationNext: null }, all)!.id).toBe('a');
    expect(upNext({ rotation: [], rotationNext: null }, all)).toBeNull();
  });
  it('shows the weekly average a rotation will give', () => {
    const bench = (sets: number): Routine => routine({ items: [item({ exerciseId: 'bench-press-barbell', sets })] });
    const week = plannedWeek([bench(6), bench(3), bench(3)], LIBRARY_BY_ID, 4);
    expect(week.chest.total).toBeCloseTo(16); // 12 sets in 3 workouts, 4 workouts a week
    expect(week.triceps.total).toBeCloseTo(8);
  });
  it('averages over the last full round, with the rest days in it', () => {
    const w = (day: string, routineId: string | null) => ({ ...workout(day, [entry('bench', [set(60, 8)])]), routineId, status: 'done' as const });
    const done = [w('2026-03-01', 'c'), w('2026-03-02', 'a'), w('2026-03-04', 'b'), w('2026-03-05', null), w('2026-03-07', 'a'), w('2026-03-08', 'c')];
    const round = lastRotation(R, done)!;
    expect(round.from).toBe('2026-03-04');
    expect(round.workouts).toHaveLength(4);
    expect(round.weeks * 7).toBe(6);
    expect(lastRotation(R, done.slice(0, 1))).toBeNull();
  });
  it('has a starter rotation with enough for the upper body and heavy legs', () => {
    const p = PROGRAMS.find((x) => x.rotation)!;
    expect(p.routines.map((r) => r.name)).toEqual(['Upper A', 'Lower A', 'Upper B', 'Lower B', 'Upper C', 'Lower C']);
    const routines = p.routines.map((r) => routine({ items: r.items.map((i) => ({ ...i, id: i.exerciseId })) }));
    for (const r of routines) for (const i of r.items) expect(LIBRARY_BY_ID.has(i.exerciseId), i.exerciseId).toBe(true);
    const week = plannedWeek(routines, LIBRARY_BY_ID, p.daysPerWeek);
    for (const m of ['chest', 'lats', 'upperBack', 'sideDelts', 'biceps', 'triceps'] as const) {
      expect(week[m].total, m).toBeGreaterThanOrEqual(10);
      expect(week[m].total, m).toBeLessThanOrEqual(20);
    }
    for (const m of ['quads', 'hamstrings', 'glutes'] as const) {
      expect(week[m].total, m).toBeGreaterThanOrEqual(6);
      expect(week[m].total, m).toBeLessThanOrEqual(16);
    }
  });
});

describe('jumps and agility', () => {
  const jump = (day: string, sets: number, count: number, extra: Partial<ImpactLog> = {}): ImpactLog => ({
    id: `${day}${sets}${count}`, kind: 'jump', name: 'Landing', day, workoutId: null, sets, count, meters: null, seconds: null, side: null, note: '', at: 0, updatedAt: 0, ...extra,
  });
  const plan: ImpactPlan = { id: 'jump', unit: 'count', startAmount: 40, startDay: '2026-03-02', timesPerWeek: 2, increasePct: 10, note: '', updatedAt: 0 };
  const week = (logs: ImpactLog[], today: string, p: ImpactPlan | null = plan, problem: string | null = null) => impactWeek(logs, 'jump', p, today, 1, problem);

  it('says nothing about how much without the physio’s numbers', () => {
    expect(week([jump('2026-03-03', 100, 10)], '2026-03-04', null)).toMatchObject({ allowed: null, warnings: [], done: { amount: 1000 } });
  });
  it('counts the increase from what was really done', () => {
    expect(week([], '2026-03-04').allowed).toBe(40);
    expect(week([jump('2026-03-03', 4, 10)], '2026-03-10').allowed).toBe(44);
    expect(week([jump('2026-03-03', 1, 10)], '2026-03-10').allowed).toBe(40); // did less, so no increase
    expect(week([jump('2026-03-03', 9, 10)], '2026-03-10').allowed).toBe(44); // did too much: not a new base
    expect(week([jump('2026-03-03', 4, 10)], '2026-03-17').allowed).toBe(44); // one week off
    expect(week([jump('2026-03-03', 4, 10)], '2026-03-24').allowed).toBe(40); // two weeks off
    expect(week([jump('2026-03-03', 4, 10)], '2026-03-10', { ...plan, increasePct: null }).allowed).toBe(40);
  });
  it('warns when it’s over, in amount or in days', () => {
    const logs = ['2026-03-02', '2026-03-03', '2026-03-04'].map((d) => jump(d, 2, 10));
    expect(week(logs, '2026-03-04').warnings).toHaveLength(2);
    expect(week(logs.slice(0, 2), '2026-03-04').warnings).toEqual([]);
  });
  it('never allows more after a problem', () => {
    const logs = [jump('2026-03-03', 4, 10)];
    expect(week(logs, '2026-03-10', plan, 'swelling')).toMatchObject({ allowed: 40 });
    expect(week([jump('2026-03-03', 2, 10)], '2026-03-10', plan, 'swelling').allowed).toBe(20);
  });
  it('counts turns per side', () => {
    const turn = (side: 'left' | 'right' | null, count: number) => jump('2026-03-03', 1, count, { kind: 'turn', side });
    expect(impactWeek([turn('left', 10), turn(null, 5), turn('right', 2)], 'turn', null, '2026-03-04', 1).done).toMatchObject({ left: 15, right: 7, amount: 15 });
  });
});

describe('the day after', () => {
  const check = (day: string, extra = {}) => ({ day, pain: 0, swelling: 'none' as const, givingWay: false, ...extra });
  it('knows a problem, until a later check is fine or a week has gone by', () => {
    expect(problemIn(check('2026-03-01'))).toBeNull();
    expect(problemIn(check('2026-03-01', { pain: 4, swelling: 'mild', givingWay: true }))).toBe('giving way, swelling and pain 4');
    const bad = check('2026-03-01', { givingWay: true });
    expect(openProblem([bad], '2026-03-03')).toEqual({ day: '2026-03-01', text: 'giving way' });
    expect(openProblem([bad, check('2026-03-02')], '2026-03-03')).toBeNull();
    expect(openProblem([bad], '2026-03-08')).toBeNull();
  });
});
