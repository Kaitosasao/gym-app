import { sameWeight } from './units';

export interface PlateLoad {
  /** Plates for one side of the bar, heaviest first, in kg. */
  perSide: number[];
  /** Weight that can't be made with the plates on hand, both sides together. */
  missingKg: number;
  /** The target is lighter than the bar itself. */
  belowBar: boolean;
}

const NOISE_KG = 0.005;
const keyOf = (kg: number) => Math.round(kg * 100);

interface Step {
  kg: number;
  plate: number;
  from: Step | null;
}

/** Everything one side of the bar can hold up to a weight, each with the fewest plates. */
function sideLoads(platesKg: readonly number[], upToKg: number): Map<number, Step> {
  const plates = [...new Set(platesKg.filter((p) => p > 0))].sort((a, b) => b - a);
  const start: Step = { kg: 0, plate: 0, from: null };
  const found = new Map<number, Step>([[0, start]]);
  let edge = [start];
  while (edge.length > 0) {
    const next: Step[] = [];
    for (const from of edge) {
      for (const plate of plates) {
        const kg = from.kg + plate;
        const key = keyOf(kg);
        if (kg > upToKg + NOISE_KG || found.has(key)) continue;
        const step = { kg, plate, from };
        found.set(key, step);
        next.push(step);
      }
    }
    edge = next;
  }
  return found;
}

/**
 * The closest weight that fits on the bar, or null if there is none in that
 * direction (nothing is lighter than the empty bar).
 */
export function closestLoad(
  targetKg: number,
  barKg: number,
  platesKg: readonly number[],
  direction: 'down' | 'nearest' | 'up',
): number | null {
  const side = (targetKg - barKg) / 2;
  if (side < -NOISE_KG) return direction === 'down' ? null : barKg;
  const loads = [...sideLoads(platesKg, side + Math.max(0, ...platesKg)).values()].map((s) => s.kg);
  const below = Math.max(...loads.filter((kg) => kg <= side + NOISE_KG));
  const above = Math.min(...loads.filter((kg) => kg >= side - NOISE_KG));
  const best =
    direction === 'down' || !Number.isFinite(above)
      ? below
      : direction === 'up' || above - side < side - below
        ? above
        : below;
  return barKg + best * 2;
}

/** Plates to put on each side of the bar, using as few as possible. */
export function platesFor(targetKg: number, barKg: number, platesKg: readonly number[]): PlateLoad {
  const side = (targetKg - barKg) / 2;
  if (side < -NOISE_KG) return { perSide: [], missingKg: 0, belowBar: true };
  let best: Step | null = null;
  for (const s of sideLoads(platesKg, side).values()) if (best === null || s.kg > best.kg) best = s;
  const perSide: number[] = [];
  for (let s = best; s?.from; s = s.from) perSide.push(s.plate);
  const missing = side - (best?.kg ?? 0);
  return {
    perSide: perSide.sort((a, b) => b - a),
    missingKg: sameWeight(missing, 0) ? 0 : Math.max(0, missing * 2),
    belowBar: false,
  };
}
