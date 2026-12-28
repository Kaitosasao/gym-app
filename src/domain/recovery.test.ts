import { describe, expect, it } from 'vitest';
import { entry, set, workout } from '../../tests/fixtures';
import { addDays } from './dates';
import { describeMetric, metricReadiness } from './readiness';
import { sleepAndLifting } from './sleepLift';
import type { HealthDay } from './types';

const day = (d: string, sleepMin: number | null, restingHr: number | null = null): HealthDay => ({ day: d, sleepMin, restingHr, hrvMs: null, source: 'google', updatedAt: 0 });

describe('sleep next to lifting', () => {
  /** `effect` kilos more after a long night, with some ups and downs, on top of steady progress. */
  const make = (n: number, effect: number) => {
    const days = Array.from({ length: n }, (_, i) => addDays('2026-01-01', i * 2));
    const long = (i: number) => (i * 7) % 5 < 2;
    return sleepAndLifting(
      days.map((d, i) => workout(d, [entry('bench', [set(100 + i + (long(i) ? effect : 0) + ((i * 13) % 5) / 2, 5)])])),
      days.map((d, i) => day(d, long(i) ? 480 : 360)),
    );
  };

  it('says nothing with too little data', () => {
    expect(make(12, 10)).toEqual({ workouts: 12, result: null });
    expect(sleepAndLifting([], [])).toEqual({ workouts: 0, result: null });
  });
  it('finds a real difference, also while getting stronger', () => {
    const { result } = make(40, 10);
    expect(result?.clear).toBe(true);
    expect(result!.afterMore).toBeGreaterThan(result!.afterLess);
  });
  it('doesn’t call it clear when there’s none', () => {
    expect(make(40, 0).result?.clear).toBe(false);
  });
});

it('says for each reading what it is compared with', () => {
  const days = Array.from({ length: 20 }, (_, i) => day(addDays('2026-01-01', i), 420, 55 + (i % 2)));
  const at = (extra: HealthDay) => (m: 'sleepMin' | 'restingHr' | 'hrvMs') => describeMetric(metricReadiness([...days, extra], m, extra.day));
  const bad = at(day('2026-01-21', 240, 70));
  expect(bad('sleepMin')).toMatch(/^Well below your usual/);
  expect(bad('restingHr')).toMatch(/^Well above your usual/);
  expect(bad('hrvMs')).toBe('No reading');
});
