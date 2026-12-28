import { navigate } from '@/app/router';
import type { Id } from '@/domain/types';

/**
 * Making an exercise halfway through something else. The screen that asked
 * leaves a note here, the editor adds the new exercise to it, and the screen
 * picks it up when it's back.
 */

interface Asked {
  /** Which workout or routine asked. */
  by: string;
  /** Exercises that were already ticked in the list. */
  chosen: Id[];
  /** The entry or item to replace, or null to add. */
  replace: Id | null;
  made: Id | null;
}

let asked: Asked | null = null;

export function makeOwnExercise(by: string, chosen: Id[], replace: Id | null, name = ''): void {
  asked = { by, chosen, replace, made: null };
  navigate(`/exercises/new?for=${encodeURIComponent(by)}${name ? `&name=${encodeURIComponent(name)}` : ''}`);
}

/** Called by the editor. True if a screen is waiting for this exercise. */
export function deliverExercise(by: string | null, id: Id): boolean {
  if (!asked || by === null || asked.by !== by) return false;
  asked = { ...asked, made: id };
  return true;
}

/** What was made for this screen, without taking it. */
export function madeFor(by: string): { ids: Id[]; replace: Id | null } | null {
  if (!asked || asked.by !== by || asked.made === null) return null;
  const { chosen, made, replace } = asked;
  return { ids: replace ? [made] : [...chosen, made], replace };
}

/** Called by the screen that asked, once it's back. */
export function takeExercises(by: string): { ids: Id[]; replace: Id | null } | null {
  const made = madeFor(by);
  if (made) asked = null;
  return made;
}
