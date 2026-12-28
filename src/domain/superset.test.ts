import { describe, expect, it } from 'vitest';
import { ALL, context, entry, item, routine, set, workout } from '../../tests/fixtures';
import { NO_RULES } from './rehab';
import { linkable, linkWithNext, moveLinked, nextEntry, partnerOf, straightOnTo, tidySupersets, unlink } from './superset';
import type { Workout } from './types';
import { completeSet, differsFromRoutine, finishWorkout, itemsFromWorkout, moveEntry, removeEntry, replaceEntry, startWorkout } from './workoutOps';

const list = (...ids: string[]) => ids.map((x) => ({ id: x.charAt(0), superset: x.slice(1) || null }));
const names = (l: readonly { id: string; superset?: string | null }[]) => l.map((x) => `${x.id}${x.superset ?? ''}`).join(' ');

describe('links', () => {
  it('only keeps two next to each other', () => {
    expect(names(tidySupersets(list('a1', 'b1', 'c1', 'd2', 'e', 'f2')))).toBe('a1 b1 c d e f');
    expect(names(tidySupersets(list('a1', 'b1', 'c2', 'd2')))).toBe('a1 b1 c2 d2');
  });
  it('links with the next one and lets go again', () => {
    const linked = linkWithNext(list('a', 'b', 'c'), 'a');
    expect(partnerOf(linked, 'a')?.id).toBe('b');
    expect(partnerOf(linked, 'c')).toBeNull();
    expect(linkable(linked, 'b')).toBeNull();
    expect(linkable(linked, 'c')).toBeNull();
    expect(names(unlink(linked, 'b'))).toBe('a b c');
  });
  it('moves as one, and swaps inside', () => {
    const l = list('a', 'b1', 'c1', 'd', 'e2', 'f2');
    expect(names(moveLinked(l, 'b', -1))).toBe('b1 c1 a d e2 f2');
    expect(names(moveLinked(l, 'b', 1))).toBe('a c1 b1 d e2 f2');
    expect(names(moveLinked(l, 'd', 1))).toBe('a b1 c1 e2 f2 d');
    expect(names(moveLinked(l, 'a', -1))).toBe(names(l));
  });
});

describe('in a workout', () => {
  const options = { now: 1000, units: 'metric' as const, rules: NO_RULES, restSec: 90 };
  const values = { weightKg: 20, reps: 10, seconds: null, meters: null };
  const plan = routine({
    items: [item({ exerciseId: 'bench', sets: 2, superset: 's' }), item({ exerciseId: 'curl', sets: 2, superset: 's' }), item({ exerciseId: 'squat', sets: 1 })],
  });
  const start = () => startWorkout({ name: 'A', routine: plan, now: 0 }, context());
  const tick = (w: Workout, e: number, s: number) => completeSet(w, w.entries[e]!.id, w.entries[e]!.sets[s]!.id, values, options);

  it('rests only after both, whichever comes first', () => {
    for (const [first, second] of [[0, 1], [1, 0]] as const) {
      let w = tick(start(), first, 0);
      expect(w.rest).toBeNull();
      expect(straightOnTo(w, w.entries[first]!.id)?.id).toBe(w.entries[second]!.id);
      w = tick(w, second, 0);
      expect(w.rest?.endsAt).toBe(91_000);
      expect(nextEntry(w, w.rest!.entryId)?.id).toBe(w.entries[0]!.id);
      w = tick(tick(w, first, 1), second, 1);
      expect(w.rest).not.toBeNull();
      expect(nextEntry(w, w.rest!.entryId)?.exerciseId).toBe('squat');
    }
  });
  it('still rests when all sets of one are done first, or the other has none left', () => {
    const w = tick(tick(start(), 0, 0), 0, 1);
    expect(w.rest).not.toBeNull();
    const short = { ...start() };
    short.entries = short.entries.map((e, i) => (i === 1 ? { ...e, sets: [] } : e));
    expect(tick(short, 0, 0).rest).not.toBeNull();
  });
  it('rests after a warm-up as before: not at all', () => {
    const w = start();
    w.entries[0]!.sets[0]!.kind = 'warmup';
    expect(tick(w, 0, 0).rest).toBeNull();
    expect(straightOnTo(tick(w, 0, 0), w.entries[0]!.id)).toBeNull();
  });
  it('survives moving, swapping and finishing, and goes when one half goes', () => {
    const w = start();
    const [bench, curl] = w.entries;
    expect(moveEntry(w, curl!.id, 1).entries.map((e) => e.exerciseId)).toEqual(['squat', 'bench', 'curl']);
    expect(removeEntry(w, bench!.id).entries.map((e) => e.superset)).toEqual([null, null]);
    for (const [index, other] of [[0, 1], [1, 0]] as const) {
      const next = replaceEntry(tick(w, index, 0), w.entries[index]!.id, entry('pullup', [set(null, 5, { completedAt: null })]));
      const fresh = next.entries.find((e) => e.exerciseId === 'pullup')!;
      expect(partnerOf(next.entries, fresh.id)?.id).toBe(w.entries[other]!.id);
      expect(next.entries).toHaveLength(4);
    }
    const both = finishWorkout(tick(tick(w, 0, 0), 1, 0), 5000);
    expect(partnerOf(both.entries, bench!.id)?.id).toBe(curl!.id);
    expect(finishWorkout(tick(w, 0, 0), 5000).entries[0]!.superset).toBeNull();
  });
  it('goes into a routine, and counts as a change', () => {
    const w = start();
    expect(differsFromRoutine(w, plan)).toBe(false);
    expect(differsFromRoutine({ ...w, entries: unlink(w.entries, w.entries[0]!.id) }, plan)).toBe(true);
    const items = itemsFromWorkout(w);
    expect(partnerOf(items, items[0]!.id)?.exerciseId).toBe('curl');
  });
  it('reads workouts from before there were supersets', () => {
    const old = workout('2026-01-01', ALL.slice(0, 2).map((e) => entry(e.id, [set(1, 1, { completedAt: null })])));
    expect(partnerOf(old.entries, old.entries[0]!.id)).toBeNull();
    expect(moveEntry(old, old.entries[0]!.id, 1).entries[0]!.exerciseId).toBe('squat');
  });
});
