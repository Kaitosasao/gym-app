import { exerciseOr } from './exercises';
import { newId } from './ids';
import type { Exercise, Id, Workout, WorkoutEntry } from './types';

/**
 * A superset is two exercises right after each other that share a `superset`
 * id: one set of each, then rest. The same rules work for the exercises in a
 * routine and in a workout. Two next to each other is the whole rule, so
 * everything that changes a list tidies it afterwards.
 */

export interface Linked {
  id: Id;
  superset?: Id | null;
}

/** Drops links that lost their other half. A third one with the same id stays out. */
export function tidySupersets<T extends Linked>(list: readonly T[]): T[] {
  let first = 0;
  const pairs = new Set<number>();
  while (first < list.length - 1) {
    const id = list[first]?.superset;
    if (id && id === list[first + 1]?.superset) {
      pairs.add(first).add(first + 1);
      first += 2;
    } else first += 1;
  }
  return list.map((x, i) => (!x.superset || pairs.has(i) ? x : { ...x, superset: null }));
}

export function partnerOf<T extends Linked>(list: readonly T[], id: Id): T | null {
  const own = list.find((x) => x.id === id);
  return (own?.superset && list.find((x) => x.id !== id && x.superset === own.superset)) || null;
}

/** The one below, if the two can still be linked. */
export function linkable<T extends Linked>(list: readonly T[], id: Id): T | null {
  const at = list.findIndex((x) => x.id === id);
  const next = list[at + 1];
  return at >= 0 && next && !list[at]?.superset && !next.superset ? next : null;
}

export function linkWithNext<T extends Linked>(list: readonly T[], id: Id): T[] {
  const next = linkable(list, id);
  if (!next) return [...list];
  const superset = newId();
  return list.map((x) => (x.id === id || x.id === next.id ? { ...x, superset } : x));
}

export function unlink<T extends Linked>(list: readonly T[], id: Id): T[] {
  const superset = list.find((x) => x.id === id)?.superset;
  return superset ? list.map((x) => (x.superset === superset ? { ...x, superset: null } : x)) : [...list];
}

/** One place up or down. A superset moves as one, and others step over it as one. */
export function moveLinked<T extends Linked>(list: readonly T[], id: Id, by: 1 | -1): T[] {
  const blocks: T[][] = [];
  for (const x of tidySupersets(list)) {
    const last = blocks.at(-1);
    if (x.superset && last?.[0]?.superset === x.superset) last.push(x);
    else blocks.push([x]);
  }
  const from = blocks.findIndex((b) => b.some((x) => x.id === id));
  const block = blocks[from];
  if (!block) return [...list];
  const inside = block.findIndex((x) => x.id === id) + by;
  if (inside >= 0 && inside < block.length) block.reverse();
  else if (blocks[from + by]) {
    blocks.splice(from, 1);
    blocks.splice(from + by, 0, block);
  }
  return blocks.flat();
}

/** "Superset with Row", or nothing. */
export function supersetText(
  list: readonly (Linked & { exerciseId: Id })[],
  id: Id,
  exercises: ReadonlyMap<Id, Exercise>,
): string {
  const other = partnerOf(list, id);
  return other ? `Superset with ${exerciseOr(exercises, other.exerciseId).name}` : '';
}

// ------------------------------------------------------- during a workout

/** Sets done, with a left and right pair as one, and drop sets not apart. */
const rounds = (e: WorkoutEntry): number =>
  e.sets.filter((s) => s.kind === 'working' && s.side !== 'left' && s.completedAt !== null).length;
const hasOpen = (e: WorkoutEntry): boolean => e.sets.some((s) => s.completedAt === null);

/**
 * The other half of a superset, if its set comes now, without rest. Only when
 * it's exactly one set behind: someone doing all sets of one exercise first
 * does want their rest.
 */
export function straightOnTo(workout: Workout, entryId: Id): WorkoutEntry | null {
  const own = workout.entries.find((e) => e.id === entryId);
  const partner = partnerOf(workout.entries, entryId);
  return own && partner && hasOpen(partner) && rounds(partner) === rounds(own) - 1 ? partner : null;
}

/** Which exercise comes after a set of this one. */
export function nextEntry(workout: Workout, entryId: Id | null): WorkoutEntry | null {
  const from = Math.max(0, workout.entries.findIndex((e) => e.id === entryId));
  const own = workout.entries[from];
  const partner = own && partnerOf(workout.entries, own.id);
  if (partner && (hasOpen(own) || hasOpen(partner))) {
    const pair = workout.entries.filter((e) => (e === own || e === partner) && hasOpen(e));
    return pair.reduce((a, b) => (rounds(b) < rounds(a) ? b : a));
  }
  return [...workout.entries.slice(from), ...workout.entries.slice(0, from)].find(hasOpen) ?? null;
}
