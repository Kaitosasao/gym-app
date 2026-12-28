import { describe, expect, it } from 'vitest';
import { entry, phase, plan, set, workout } from '../../tests/fixtures';
import { keepDeviceSettings, keepPrivateParts, mergeFields, mergeHealthDay, mergeLimit, mergePlan, newest, withoutPrivateParts, withTimes } from './merge';
import { defaultSettings } from './settings';
import type { HealthDay, LimitRecord, RehabLimit } from './types';

const limit = (value: number | null, extra: Partial<RehabLimit> = {}): RehabLimit => ({
  id: 'l', type: 'maxLoad', exerciseId: 'legpress', muscle: null, value, note: '', createdAt: 1, ...extra,
});
const rec = (value: number, rev: number, updatedAt: number, extra: Partial<LimitRecord> = {}): LimitRecord => ({
  id: 'x', planId: 'p', phaseId: 'f', order: 0, limit: limit(value), rev, unsure: false, updatedAt, ...extra,
});

describe('limits changed on two devices', () => {
  it('keeps the clinician’s “you may do more now”, although it’s looser', () => {
    // The laptop still has the old 40 kg, and even has a newer time on it.
    expect(mergeLimit(rec(60, 2, 100), rec(40, 1, 999)).record).toMatchObject({ rev: 2, limit: { value: 60 }, unsure: false });
    expect(mergeLimit(rec(40, 1, 999), rec(60, 2, 100)).record).toMatchObject({ rev: 2, limit: { value: 60 } });
  });
  it('takes the stricter one when both changed the same version, until the user looked', () => {
    for (const [a, b] of [[rec(60, 2, 100), rec(30, 2, 50)], [rec(30, 2, 50), rec(60, 2, 100)]] as const) {
      const m = mergeLimit(a, b).record;
      expect(m).toMatchObject({ limit: { value: 30 }, unsure: true, updatedAt: 100 });
      // The user confirms 60 after all: that's a new version, so it sticks.
      expect(mergeLimit({ ...m, limit: limit(60), rev: 3, unsure: false }, m).record).toMatchObject({ limit: { value: 60 }, unsure: false });
    }
  });
  it('brings a limit back when it was removed here but changed there', () => {
    expect(mergeLimit({ ...rec(40, 2, 9), deletedAt: 9 }, rec(30, 2, 5)).record).toMatchObject({ limit: { value: 30 }, unsure: true });
    expect(mergeLimit({ ...rec(40, 3, 9), deletedAt: 9 }, rec(30, 2, 50)).record.deletedAt).toBe(9);
  });
  it('keeps both when neither is clearly stricter, the same way on both devices', () => {
    const a = rec(40, 2, 5);
    const b = rec(0, 2, 6, { limit: limit(8, { type: 'maxReps' }) });
    const one = mergeLimit(a, b);
    expect(one).toEqual(mergeLimit(b, a));
    expect([one.record.limit.type, one.extra!.limit.type].sort()).toEqual(['maxLoad', 'maxReps']);
    expect(one.extra!.id).not.toBe(one.record.id);
  });
  it('is the strict one of everything else in a plan too', () => {
    const base = plan({ phases: [phase({ id: 'a', painStop: 4, selfProgress: true, approvedOn: '2026-01-01' }), phase({ id: 'b' })] });
    const mine = { ...base, rev: 2, currentPhaseId: 'b', updatedAt: 10 };
    const theirs = { ...base, rev: 2, currentPhaseId: 'a', updatedAt: 20, phases: base.phases.map((p) => ({ ...p, painStop: 3, selfProgress: false })) };
    const m = mergePlan(mine, theirs);
    expect(m).toEqual(mergePlan(theirs, mine));
    expect(m).toMatchObject({ currentPhaseId: 'a', unsure: true });
    expect(m.phases[0]).toMatchObject({ painStop: 3, selfProgress: false });
    expect(mergePlan({ ...mine, rev: 3 }, theirs)).toMatchObject({ currentPhaseId: 'b' });
  });
});

describe('other records', () => {
  it('takes the newest, and the same one everywhere at the same moment', () => {
    const a = { v: 1, updatedAt: 5 };
    const b = { v: 2, updatedAt: 5 };
    expect(newest(a, b)).toEqual(newest(b, a));
    expect(newest(a, { v: 3, updatedAt: 6 }).v).toBe(3);
  });

  it('merges settings per field and leaves what’s about this phone alone', () => {
    const start = { ...defaultSettings(), updatedAt: 1 };
    const phone = { ...withTimes(start, { ...start, workoutsPerWeek: 4, name: 'A' }, 100), updatedAt: 100 };
    const laptop = { ...withTimes(start, { ...start, idleMinutes: 20, name: 'B' }, 200), updatedAt: 200 };
    const merged = keepDeviceSettings(mergeFields(phone, laptop), phone);
    expect(merged).toMatchObject({ workoutsPerWeek: 4, idleMinutes: 20, name: 'A' });
    // A new phone with only starting values changes nothing, however new it is.
    expect(mergeFields(phone, { ...start, updatedAt: 999 }).workoutsPerWeek).toBe(4);
  });

  it('lets a typed-in day win from the watch and fills its gaps', () => {
    const day = (d: Partial<HealthDay>): HealthDay => ({ day: '2026-01-01', restingHr: null, hrvMs: null, sleepMin: null, source: 'google', updatedAt: 1, ...d });
    const typed = day({ restingHr: 50, source: 'manual' });
    const watch = day({ restingHr: 60, hrvMs: 40, updatedAt: 9 });
    expect(mergeHealthDay(typed, watch)).toMatchObject({ restingHr: 50, hrvMs: 40, source: 'manual' });
    expect(mergeHealthDay(watch, typed)).toMatchObject({ restingHr: 50, hrvMs: 40 });
  });

  it('never sends heart rate or pain unless that’s on, and never loses them here', () => {
    const w = workout('2026-01-01', [entry('bench', [{ ...set(60, 8), pain: 3, heart: { peak: 140, after60: null }, limitWarnings: ['over'] }])]);
    w.painAfter = 2;
    const sent = withoutPrivateParts(w, { health: false, rehab: false });
    expect(sent.entries[0]!.sets[0]).toMatchObject({ pain: null, heart: null, limitWarnings: [] });
    expect(sent.painAfter).toBeNull();
    expect(keepPrivateParts(sent, w, ['health', 'rehab'])).toEqual(w);
    expect(withoutPrivateParts(w, { health: true, rehab: true })).toBe(w);
    // Taken out on purpose somewhere else: then it goes here too.
    expect(keepPrivateParts(sent, w, [])).toEqual(sent);
  });
});
