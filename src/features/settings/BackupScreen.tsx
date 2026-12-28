import { HardDriveDownload, RotateCcw, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { deleteEverything, finishedWorkouts, makeBackup, readBackup, restoreBackup, type Backup, type Counts } from '@/data/backup';
import { askToKeepData } from '@/data/boot';
import { updateSettings } from '@/data/settings';
import { useExercises, usePhotos, useSettings, useWorkouts } from '@/data/stores';
import { wasSignedIn } from '@/data/sync/account';
import { workoutsToCsv } from '@/domain/csv';
import { dayKey, formatDay } from '@/domain/dates';
import { countAllSets } from '@/domain/sessions';
import { attempt, Button, Card, confirm, LinkButton, List, Notice, PickFileButton, Row, SaveFileButton, Screen, Section, Switch, toast } from '@/ui';

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The numbers to compare between two phones, two apps or a file. */
function CountList({ counts, noPhotos }: { counts: Counts; noPhotos?: boolean }) {
  return (
    <List>
      <Row title="Workouts" value={counts.workouts.toLocaleString()} />
      <Row title="Sets" value={counts.sets.toLocaleString()} />
      <Row title="Photos" value={noPhotos ? 'Not in this file' : counts.photos.toLocaleString()} />
    </List>
  );
}

function Restored({ file, phone }: { file: Backup; phone: Counts }) {
  const same = file.workouts === phone.workouts && file.sets === phone.sets && (!file.hasPhotos || file.photos === phone.photos);
  return (
    <Notice
      tone={same ? 'good' : 'stop'}
      title={same ? 'Backup restored' : 'Restored, but the numbers differ'}
      action={<LinkButton to="/" size="s">Go to Today</LinkButton>}
    >
      {same
        ? `Everything in the file is now on this phone: ${count(file.workouts, 'workout', 'workouts')}, ${count(file.sets, 'set', 'sets')} and ${file.hasPhotos ? count(file.photos, 'photo', 'photos') : 'no photos, because the file has none'}.`
        : `The file has ${count(file.workouts, 'workout', 'workouts')}, ${count(file.sets, 'set', 'sets')} and ${count(file.photos, 'photo', 'photos')}. This phone now has ${count(phone.workouts, 'workout', 'workouts')}, ${count(phone.sets, 'set', 'sets')} and ${count(phone.photos, 'photo', 'photos')}. Keep the file and the old app.`}
    </Notice>
  );
}

export function BackupScreen() {
  const settings = useSettings();
  const exercises = useExercises();
  const allPhotos = usePhotos();
  const allWorkouts = useWorkouts();
  const photos = allPhotos?.length ?? 0;
  const workouts = allWorkouts?.length ?? 0;
  const [withPhotos, setWithPhotos] = useState(true);
  const [restored, setRestored] = useState<{ file: Backup; phone: Counts } | null>(null);
  const [kept, setKept] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void askToKeepData().then(setKept);
  }, []);

  const restore = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setBusy(true);
    const backup: Backup | undefined = await attempt('Couldn’t read the file.', () => readBackup(file));
    setBusy(false);
    if (!backup) return;
    const from = backup.createdAt ? ` from ${formatDay(dayKey(backup.createdAt), 'numeric')}` : '';
    const yes = await confirm({
      title: 'Replace everything with this backup?',
      body: (
        <div style={{ display: 'grid', gap: 12 }}>
          <p>The backup{from} has:</p>
          <CountList counts={backup} noPhotos={!backup.hasPhotos} />
          {workouts > 0 && <p>The {count(workouts, 'workout', 'workouts')} on this phone now will be replaced.</p>}
          {!backup.hasPhotos && photos > 0 && <p>Your photos stay: this file has none.</p>}
        </div>
      ),
      action: 'Restore backup',
      danger: workouts > 0,
    });
    if (!yes) return;
    setBusy(true);
    const phone = await attempt('Couldn’t restore the backup.', () => restoreBackup(backup));
    setBusy(false);
    if (phone) setRestored({ file: backup, phone });
  };

  const wipe = async () => {
    if (!(await confirm({ title: 'Delete all your data?', body: `Workouts, routines, measurements, photos, rehab and settings on this phone. Make a backup first if you might want them back.${wasSignedIn() ? ' What’s in your account stays there, and you’ll be signed out here.' : ''}`, action: 'Continue', danger: true }))) return;
    if (!(await confirm({ title: 'Really delete everything?', body: 'This can’t be undone.', action: 'Delete everything', cancel: 'Keep my data', danger: true }))) return;
    const ok = await attempt('Couldn’t delete everything.', async () => (await deleteEverything(), true));
    if (!ok) return;
    window.location.hash = '#/';
    window.location.reload();
  };

  return (
    <Screen title="Backup" back="/settings">
      {allWorkouts && allPhotos && (
        <Section title="On this phone">
          <CountList counts={{ workouts, sets: countAllSets(allWorkouts), photos }} />
        </Section>
      )}
      <Notice tone={settings.lastBackupAt ? 'info' : 'caution'} title={settings.lastBackupAt ? `Last backup: ${formatDay(dayKey(settings.lastBackupAt), 'long')}` : 'No backup yet'}>
        {wasSignedIn() ? 'Syncing isn’t a backup: it also passes on a delete.' : 'Your data is only on this phone.'} Save a backup to Files or iCloud Drive now and then. Deleting the app from your Home Screen deletes the data too.
      </Notice>
      <Section title="Make a backup">
        <Card>
          <p>Everything in one file: {count(workouts, 'workout', 'workouts')}, routines, goals, measurements and rehab.</p>
          {photos > 0 && <Switch label={`Include ${count(photos, 'photo', 'photos')}`} detail="Without them the file is smaller, but it can’t bring your photos back." checked={withPhotos} onChange={setWithPhotos} />}
          <SaveFileButton
            key={String(withPhotos)}
            label="Save backup"
            variant="primary"
            full
            icon={<HardDriveDownload size={18} aria-hidden />}
            make={() => makeBackup(withPhotos)}
            onSaved={() => {
              void attempt('Couldn’t save that.', () => updateSettings({ lastBackupAt: Date.now() }));
              toast('Backup saved.');
            }}
          />
          <p style={{ color: 'var(--ink-2)', fontSize: 'var(--text-small)' }}>The file isn’t locked: anyone who has it can read it. Keep it somewhere private.</p>
        </Card>
      </Section>
      <Section title="Restore">
        {restored && <Restored {...restored} />}
        <Card>
          <p>Choose a backup file. You see what’s in it before anything changes.</p>
          <PickFileButton label="Choose a backup" full busy={busy} icon={<RotateCcw size={18} aria-hidden />} onPick={(f) => void restore(f)} />
          <LinkButton to="/settings/import" full>
            Coming from Strong or Hevy?
          </LinkButton>
        </Card>
      </Section>
      <Section title="For a spreadsheet">
        <Card>
          <p>All your sets as a CSV file for Excel, Numbers or Google Sheets.</p>
          <SaveFileButton
            label="Save as CSV"
            full
            disabled={workouts === 0}
            make={async () => new File([workoutsToCsv(await finishedWorkouts(), exercises, settings.units)], `Workouts ${dayKey()}.csv`, { type: 'text/csv' })}
          />
        </Card>
      </Section>
      {kept === false && <Notice title="Your phone may clean up">Without the app on your Home Screen, the phone can delete data it hasn’t seen used for a while. Add the app to your Home Screen and keep backups.</Notice>}
      <Section title="Start over">
        <Button variant="danger" full icon={<Trash2 size={18} aria-hidden />} onClick={() => void wipe()}>
          Delete all my data
        </Button>
      </Section>
    </Screen>
  );
}
