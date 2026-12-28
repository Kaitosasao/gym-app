import { newId } from '@/domain/ids';
import type { Id, Program, Routine, RoutineItem } from '@/domain/types';
import { db, withDatabase } from './db';
import { getLiving, isDeleted, put, putAll, remove } from './write';

/** An empty routine, not saved yet. */
export function blankRoutine(name = '', items: RoutineItem[] = []): Routine {
  const now = Date.now();
  return {
    id: newId(),
    name,
    note: '',
    items,
    weekdays: [],
    order: 0,
    programId: null,
    createdAt: now,
    updatedAt: now,
  };
}

const nextOrder = async (): Promise<number> => ((await db.routines.orderBy('order').last())?.order ?? -1) + 1;

/** Save a routine. New ones go to the end of the list. */
export async function saveRoutine(routine: Routine): Promise<Routine> {
  return await withDatabase(() =>
    db.transaction('rw', db.routines, async () => {
      const known = await getLiving(db.routines, routine.id);
      return await put(db.routines, { ...routine, order: known?.order ?? (await nextOrder()) });
    }),
  );
}

/** Delete a routine. Workouts done with it stay. Returns a function for Undo. */
export async function deleteRoutine(id: Id): Promise<(() => Promise<void>) | null> {
  const removed = await withDatabase(() =>
    db.transaction('rw', db.routines, async () => {
      const routine = await getLiving(db.routines, id);
      if (routine) await remove(db.routines, id);
      return routine ?? null;
    }),
  );
  if (!removed) return null;
  return async () => {
    await withDatabase(() => db.transaction('rw', db.routines, () => put(db.routines, removed)));
  };
}

export async function duplicateRoutine(routine: Routine): Promise<Routine> {
  return await saveRoutine({
    ...blankRoutine(`${routine.name} copy`),
    note: routine.note,
    items: routine.items.map((i) => ({ ...i, id: newId() })),
  });
}

/** Put routines in this order. */
export async function reorderRoutines(ids: readonly Id[]): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.routines, async () => {
      const rows = await db.routines.bulkGet([...ids]);
      await putAll(
        db.routines,
        rows.flatMap((r, order) => (r && !isDeleted(r) && r.order !== order ? [{ ...r, order }] : [])),
      );
    }),
  );
}

/** Copy a starter plan into the user's own routines, ready to change. */
export async function addProgram(program: Program): Promise<Routine[]> {
  return await withDatabase(() =>
    db.transaction('rw', db.routines, async () => {
      const first = await nextOrder();
      const now = Date.now();
      const added = program.routines.map(
        (r, i): Routine => ({
          id: newId(),
          name: r.name,
          note: '',
          items: r.items.map((item) => ({ ...item, id: newId() })),
          weekdays: r.weekdays,
          order: first + i,
          programId: program.id,
          createdAt: now,
          updatedAt: now,
        }),
      );
      return await putAll(db.routines, added);
    }),
  );
}
