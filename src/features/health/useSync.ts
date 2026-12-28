import { useState } from 'react';
import { updateSettings } from '@/data/settings';
import { snapshot } from '@/data/live';
import { settingsStore } from '@/data/stores';
import { toast } from '@/ui';
import { beginKeptSignIn, canKeep, finishKeptSignIn, freshToken, isKept, NotSetUp } from './keeper';
import { beginSignIn } from './signIn';
import { autoProblem, SignInNeeded, syncHealth } from './sync';

/** One button for everything: signs in when needed, then gets the data. */
export function useSync() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(autoProblem);

  const attemptIt = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      if (!(error instanceof SignInNeeded)) console.error('Getting Fitbit data failed', error);
      setProblem(error instanceof Error ? error.message : 'That didn’t work. Try again.');
    }
    setBusy(false);
  };
  const get = async () => {
    const r = await syncHealth();
    if (r.problems.length > 0) setProblem(r.problems.join(' '));
    else toast(r.days === 0 && r.workouts === 0 ? 'Nothing new from Google.' : 'Fitbit data is up to date.');
  };
  const fetchNow = () => attemptIt(get);
  const connect = () => attemptIt(beginKeptSignIn);
  /** After coming back from Google in the way that lasts. */
  const finish = () =>
    attemptIt(async () => {
      const clientId = await finishKeptSignIn();
      if (clientId === null) return;
      await updateSettings({ googleClientId: clientId });
      await get();
    });
  const run = () =>
    void attemptIt(async () => {
      if ((await freshToken()) !== null) return await get();
      const { googleClientId } = snapshot(settingsStore);
      try {
        if (canKeep()) return await beginKeptSignIn();
      } catch (error) {
        if (!(error instanceof NotSetUp) || googleClientId === '') throw error;
      }
      if (googleClientId) beginSignIn(googleClientId);
    });
  return { busy, problem, setProblem, run, fetchNow, connect, finish, kept: isKept() };
}
