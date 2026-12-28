import type { Id, Measurement, Photo } from '@/domain/types';
import { db, withDatabase } from './db';
import { getLiving, put, putAll, remove } from './write';

export async function saveMeasurements(measurements: readonly Measurement[]): Promise<void> {
  await withDatabase(() => db.transaction('rw', db.measurements, () => putAll(db.measurements, measurements)));
}

/** Returns a function for Undo. */
export async function deleteMeasurement(id: Id): Promise<(() => Promise<void>) | null> {
  const removed = await withDatabase(() => getLiving(db.measurements, id));
  if (!removed) return null;
  await withDatabase(() => db.transaction('rw', db.measurements, () => remove(db.measurements, id)));
  return async () => {
    await withDatabase(() => db.transaction('rw', db.measurements, () => put(db.measurements, removed)));
  };
}

/** Save a photo: its details with a small preview, and the full image. */
export async function savePhoto(photo: Photo, bytes: ArrayBuffer): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.photos, db.photoData, async () => {
      await put(db.photos, photo);
      await db.photoData.put({ id: photo.id, bytes });
    }),
  );
}

/** Change the day, angle, note or picked muscles of a photo. */
export async function updatePhoto(
  id: Id,
  change: Partial<Pick<Photo, 'day' | 'angle' | 'note' | 'bringUp'>>,
): Promise<void> {
  await withDatabase(() =>
    db.transaction('rw', db.photos, async () => {
      const before = await getLiving(db.photos, id);
      if (before) await put(db.photos, { ...before, ...change });
    }),
  );
}

export async function loadPhotoBytes(id: Id): Promise<ArrayBuffer | null> {
  return (await withDatabase(() => db.photoData.get(id)))?.bytes ?? null;
}

/** Returns a function for Undo. */
export async function deletePhoto(id: Id): Promise<(() => Promise<void>) | null> {
  const removed = await withDatabase(() =>
    db.transaction('rw', db.photos, db.photoData, async () => {
      const photo = await getLiving(db.photos, id);
      const data = await db.photoData.get(id);
      await remove(db.photos, id);
      // The picture itself is really gone; only the mark stays.
      await db.photoData.delete(id);
      return photo ? { photo, data } : null;
    }),
  );
  if (!removed) return null;
  return async () => {
    await withDatabase(() =>
      db.transaction('rw', db.photos, db.photoData, async () => {
        await put(db.photos, removed.photo);
        if (removed.data) await db.photoData.put(removed.data);
      }),
    );
  };
}
