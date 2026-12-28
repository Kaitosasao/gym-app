import { LogOut, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLive } from '@/data/live';
import { acceptAccountAddress, beginAccountSignIn, connectRemote, currentAccount, finishAccountSignIn, signOutAccount, type Account } from '@/data/sync/account';
import { runSync } from '@/data/sync/auto';
import { compareCounts, type Compared } from '@/data/sync/engine';
import { type Kind, type ShareGroup } from '@/data/sync/kinds';
import { setShare, syncInfoStore } from '@/data/sync/state';
import { dayKey, formatTime, relativeDayInText } from '@/domain/dates';
import { attempt, Button, Card, confirm, List, Notice, Row, Screen, Section, Switch, TextArea, useToday } from '@/ui';

const NAMES: Partial<Record<Kind, string>> = {
  workouts: 'Workouts',
  routines: 'Routines',
  exercises: 'Your own exercises',
  impactLogs: 'Jumps and agility',
  photos: 'Photos',
  measurements: 'Measurements',
  healthDays: 'Days with health data',
  checkIns: 'Rehab check-ins',
  rehabLimits: 'Rehab limits',
  injuries: 'Injuries',
};

const GROUPS: { group: ShareGroup; label: string; detail: string }[] = [
  { group: 'photos', label: 'Photos', detail: 'Your progress photos, with the pictures' },
  { group: 'body', label: 'Body', detail: 'Body weight and tape measurements' },
  { group: 'health', label: 'Health', detail: 'Sleep, HRV and heart rate' },
  { group: 'rehab', label: 'Injuries and rehab', detail: 'Limits, check-ins, pain and physio numbers. Without this, your limits don’t apply on your other devices.' },
];

/** Signing in, what syncs, and whether both sides have the same. */
export function SyncScreen() {
  const info = useLive(syncInfoStore);
  const today = useToday();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState<Compared[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');

  const sync = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await runSync();
      setCounts(await compareCounts(await connectRemote()));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Syncing didn’t work. Try again.');
    }
    setBusy(false);
  };
  useEffect(() => {
    finishAccountSignIn()
      .then(async (fresh) => setAccount(fresh ?? (await currentAccount())))
      .catch((error: unknown) => {
        setProblem(error instanceof Error ? error.message : 'Signing in didn’t work.');
        setAccount(null);
      });
  }, []);

  if (!info || account === undefined) return <Screen title="Sync" back="/settings"><span /></Screen>;
  const wrong = account !== null && info.accountId !== null && info.accountId !== account.id;

  const share = (group: ShareGroup, on: boolean) =>
    void attempt('Couldn’t save that.', async () => {
      if (!on && info.started && !(await confirm({ title: 'Stop sending this?', body: 'New changes stay on this phone. What was already sent stays in your account.', action: 'Stop sending' }))) return;
      await setShare(group, on);
      if (info.accountId !== null && on) void sync();
    });
  const signOut = async () => {
    if (!(await confirm({ title: 'Sign out?', body: 'This phone stops syncing. Everything on it stays, and so does everything in your account.', action: 'Sign out' }))) return;
    await attempt('Couldn’t sign out.', signOutAccount);
    setAccount(null);
    setCounts(null);
    setProblem(null);
  };
  const paste = () =>
    void attempt('That address didn’t work.', async () => {
      setAccount(await acceptAccountAddress(pasted));
      setPasted('');
      setProblem(null);
    });

  const shown = counts?.filter((c) => NAMES[c.kind] && (c.here > 0 || c.there > 0 || c.kind === 'workouts')) ?? [];
  const equal = counts?.every((c) => c.here === c.there) ?? false;
  const trouble = problem ?? (busy || wrong ? null : (info.trouble?.message ?? null));

  return (
    <Screen title="Sync" back="/settings">
      {account === null && (
        <>
          <Card>
            <p>Keep the same workouts on your phone and your laptop, with a copy in your own account. The app stays just as fast and works without internet: everything is saved here first and sent afterwards.</p>
            <Button variant="primary" full busy={busy} onClick={() => void attempt('Couldn’t start signing in.', beginAccountSignIn)}>Sign in with Google</Button>
            <p>This only tells the app who you are. It gives no access to your mail, files or Fitbit data.</p>
          </Card>
          {trouble && <Notice tone="caution" title="Not syncing">{trouble}</Notice>}
          <Section title="Came back in Safari instead of the app?">
            <Card>
              <p>Copy the whole address from Safari and paste it here within a few minutes.</p>
              <TextArea label="Address from Safari" value={pasted} onChange={setPasted} rows={2} />
              <Button disabled={!pasted.trim()} onClick={paste}>Use this address</Button>
            </Card>
          </Section>
        </>
      )}

      {wrong && (
        <Notice tone="stop" title="This is another account" action={<Button size="s" onClick={() => void signOut()}>Sign out</Button>}>
          The data on this phone belongs to the account you used before. Sign in with that one. To use this phone for someone else, first make a backup and then delete all data, under Backup.
        </Notice>
      )}

      {account && !wrong && (
        <>
          <Card>
            <p>Signed in as <b>{account.email}</b></p>
            {info.accountId === null ? (
              <p>Nothing has been sent yet. The first time, everything on this phone is sent before anything is changed here.</p>
            ) : (
              <p>{info.lastSyncAt ? `Last synced ${relativeDayInText(dayKey(info.lastSyncAt), today)} at ${formatTime(info.lastSyncAt)}.` : 'The first sync isn’t finished yet.'}</p>
            )}
            <Button variant="primary" full busy={busy} icon={<RefreshCw size={18} aria-hidden />} onClick={() => void sync()}>
              {info.accountId === null ? 'Start syncing' : 'Sync now'}
            </Button>
            {info.accountId !== null && <p>It also syncs by itself when you open the app and after you change something. A running workout is sent when you finish it.</p>}
          </Card>
          {trouble && <Notice tone="caution" title="Syncing is waiting">{trouble}</Notice>}
          {info.waiting.length > 0 && <Notice>{info.waiting.length === 1 ? 'One photo' : `${info.waiting.length} photos`} couldn’t be downloaded yet. The app tries again at the next sync.</Notice>}
          {counts && !trouble && (
            <Section title={equal ? 'The same on both sides' : 'Not the same yet'} hint="This phone, then your account.">
              <List>{shown.map((c) => <Row key={c.kind} title={NAMES[c.kind]} value={`${c.here.toLocaleString()} · ${c.there.toLocaleString()}`} />)}</List>
            </Section>
          )}
          <Section title="What to sync" hint="Your account is on a server. These are more private, so they stay on this phone until you switch them on.">
            <Card>
              <p>Workouts, routines, exercises, goals and settings always sync.</p>
              {GROUPS.map((g) => <Switch key={g.group} label={g.label} detail={g.detail} checked={info.share[g.group]} disabled={busy} onChange={(on) => share(g.group, on)} />)}
            </Card>
          </Section>
          <Notice title="Keep making backups">Syncing also passes on a delete. A backup file is the only way back from a mistake.</Notice>
          <Button full icon={<LogOut size={18} aria-hidden />} onClick={() => void signOut()}>Sign out</Button>
        </>
      )}
    </Screen>
  );
}
