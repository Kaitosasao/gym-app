import type { Table } from 'dexie';
import type { Timestamp } from '@/domain/types';

/**
 * How records change. Every write goes through here, so that:
 *  - each change has a later time than the one before it, also when the clock
 *    was set back and also for an Undo, which counts as a new change;
 *  - a deleted record leaves a small mark behind with only its id and the time.
 *    Without it, another device would bring the record back.
 */

export interface Stamped {
  updatedAt: Timestamp;
  deletedAt?: Timestamp | null;
}

const listeners = new Set<() => void>();
/** Called after every change the user makes, not for what comes in from another device. */
export function onChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
const changed = (): void => listeners.forEach((l) => l());

const keyPath = (table: Table): string => table.schema.primKey.keyPath as string;

export const isDeleted = (row: object | undefined): boolean =>
  row !== undefined && typeof (row as Partial<Stamped>).deletedAt === 'number';

export const nextStamp = (before: object | undefined): Timestamp =>
  Math.max(Date.now(), ((before as Partial<Stamped> | undefined)?.updatedAt ?? 0) + 1);

/** All records that aren't deleted. */
export async function living<T>(table: Table<T, string>): Promise<T[]> {
  return (await table.toArray()).filter((r) => !isDeleted(r as object));
}

export async function getLiving<T>(table: Table<T, string>, id: string): Promise<T | undefined> {
  const row = await table.get(id);
  return isDeleted(row as object | undefined) ? undefined : row;
}

/** Save one record with a fresh time. Returns it as saved. */
export async function put<T extends object>(table: Table<T, string>, row: T): Promise<T> {
  const [saved] = await putAll(table, [row]);
  return saved as T;
}

export async function putAll<T extends object>(table: Table<T, string>, rows: readonly T[]): Promise<T[]> {
  if (rows.length === 0) return [];
  const path = keyPath(table as unknown as Table);
  const before = await table.bulkGet(rows.map((r) => (r as Record<string, unknown>)[path] as string));
  const stamped = rows.map((r, i) => {
    const { deletedAt: _gone, ...rest } = r as Partial<Stamped>;
    return { ...rest, updatedAt: nextStamp(before[i] as object | undefined) } as unknown as T;
  });
  await table.bulkPut(stamped);
  changed();
  return stamped;
}

/** Delete records, leaving marks. Ids that don't exist are skipped. */
export async function removeAll<T extends object>(table: Table<T, string>, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const path = keyPath(table as unknown as Table);
  const before = await table.bulkGet([...ids]);
  const marks = before.flatMap((row, i) => {
    if (row === undefined || isDeleted(row)) return [];
    const at = nextStamp(row);
    return [{ [path]: ids[i], updatedAt: at, deletedAt: at } as unknown as T];
  });
  await table.bulkPut(marks);
  changed();
}

export const remove = <T extends object>(table: Table<T, string>, id: string): Promise<void> => removeAll(table, [id]);
