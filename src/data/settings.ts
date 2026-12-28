import { defaultSettings } from '@/domain/settings';
import { withTimes } from '@/domain/merge';
import type { Settings } from '@/domain/types';
import { db, withDatabase } from './db';
import { settingsStore } from './stores';
import { put } from './write';

/** Change one or more settings. */
export async function updateSettings(
  change: Partial<Omit<Settings, 'id'>> | ((settings: Settings) => Settings),
): Promise<Settings> {
  const saved = await withDatabase(() =>
    db.transaction('rw', db.settings, async () => {
      const before: Settings = { ...defaultSettings(), ...(await db.settings.get('app')) };
      const next = typeof change === 'function' ? change(before) : { ...before, ...change };
      if (next === before) return before;
      return await put(db.settings, withTimes(before, { ...next, id: 'app' }));
    }),
  );
  settingsStore.set(saved);
  return saved;
}
