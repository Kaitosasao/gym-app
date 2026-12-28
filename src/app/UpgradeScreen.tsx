import type { Dexie } from 'dexie';
import { useState } from 'react';
import { makeBackup } from '@/data/backup';
import { Button, Card, Checkbox, Notice, SaveFileButton } from '@/ui';
import styles from './App.module.css';

/**
 * Shown once, before the data is changed to the way the new version stores it.
 * The rest of the app hasn't loaded yet, so this reads nothing but the old data.
 */
export function UpgradeScreen({ old, workouts, photos, onDone }: { old: Dexie; workouts: number; photos: number; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [without, setWithout] = useState(false);
  const what = [`${workouts} ${workouts === 1 ? 'workout' : 'workouts'}`, photos > 0 ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : ''].filter(Boolean).join(' and ');
  return (
    <main className={styles.upgrade}>
      <h1 className="display">Save a backup first</h1>
      <p>This version stores your data in a new way. It checks and keeps everything, but a copy in Files or iCloud Drive makes sure nothing can go wrong.</p>
      <Card>
        <p>On this phone: {what}.</p>
        <SaveFileButton label="Save backup" variant="primary" full make={() => makeBackup(true, old)} onSaved={() => setSaved(true)} />
      </Card>
      {saved && <Notice tone="good" title="Backup saved">You can continue. If anything goes wrong, nothing is changed and you can try again.</Notice>}
      {!saved && <Checkbox label="Continue without a backup" checked={without} onChange={setWithout} />}
      <Button variant={saved ? 'primary' : 'secondary'} size="l" full disabled={!saved && !without} onClick={onDone}>
        Continue
      </Button>
    </main>
  );
}
