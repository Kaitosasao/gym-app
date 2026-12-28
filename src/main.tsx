import '@/ui/tokens.css';
import '@/ui/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { navigate } from '@/app/router';
import { App } from '@/app/App';
import { StartError } from '@/app/StartError';
import { UpgradeScreen } from '@/app/UpgradeScreen';
import { watchForUpdates } from '@/app/updates';
import { followTextSize, watchKeyboard } from '@/app/viewport';
import { askToKeepData, openData, watchConnection } from '@/data/boot';
import { receiveAccountSignIn } from '@/data/sync/account';
import { watchSync } from '@/data/sync/auto';
import { oldData } from '@/data/upgrade';
import { receiveKeptSignIn } from '@/features/health/keeper';
import { autoSyncHealth } from '@/features/health/sync';
import { receiveSignIn } from '@/features/health/signIn';

const root = createRoot(document.getElementById('app') as HTMLElement);

async function start(): Promise<void> {
  followTextSize();
  watchKeyboard();
  // Signing in ends with an answer in the address. Take it out before anything else reads it.
  if (receiveAccountSignIn()) navigate('/settings/sync', { replace: true });
  else if (!receiveKeptSignIn()) receiveSignIn();
  watchForUpdates();
  await askForBackup();
  await openData();
  if (import.meta.env.DEV) {
    const { installDevTools } = await import('../tools/devTools.ts');
    installDevTools();
  }
  watchConnection();
  void askToKeepData();
  watchSync();
  const health = () => document.visibilityState === 'visible' && void autoSyncHealth();
  document.addEventListener('visibilitychange', health);
  health();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

/** Data from the version before this one: ask for a backup before it's changed. */
async function askForBackup(): Promise<void> {
  const old = await oldData();
  if (!old) return;
  try {
    const workouts = await old.table('workouts').count();
    const photos = await old.table('photos').count();
    if (workouts + photos === 0) return;
    await new Promise<void>((done) => root.render(<UpgradeScreen old={old} workouts={workouts} photos={photos} onDone={done} />));
    root.render(null);
  } finally {
    old.close();
  }
}

start().catch((error: unknown) => {
  console.error('The app could not start', error);
  root.render(<StartError error={error} />);
});
