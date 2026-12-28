import { useState } from 'react';
import { checkForUpdate } from '@/app/updates';
import { APP_NAME } from '@/config';
import { syncAvailable } from '@/data/sync/account';
import { DISCLAIMER } from '@/features/rehab/Disclaimer';
import { Button, Card, Screen, Section, toast } from '@/ui';

export function AboutScreen() {
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    await checkForUpdate(true).catch(() => undefined);
    setBusy(false);
    toast('Checked. If there’s a new version, it shows up at the top of Settings.');
  };
  return (
    <Screen title={`About ${APP_NAME}`} back="/settings">
      <Section title="Privacy">
        <Card>
          <p>Everything you log is saved in this app on this phone. There are no ads and there’s no tracking.</p>
          {syncAvailable ? (
            <>
              <p>Syncing is off until you sign in. Then your workouts, routines, exercises, goals and settings also go to your own account on a server. Photos, body, health and rehab only go there if you switch each one on. Only you can read your account’s data in the app. Whoever runs the server can reach what’s stored on it.</p>
              <p>If you connect Fitbit data, it goes straight from Google to this phone. The server only keeps the key that asks for it, and deletes it when you disconnect.</p>
            </>
          ) : (
            <p>If you connect Fitbit data, this phone asks Google for it directly. Nobody else sees it.</p>
          )}
        </Card>
      </Section>
      <Section title="Not medical advice">
        <Card>
          <p>{DISCLAIMER}</p>
        </Card>
      </Section>
      <Section title="How the numbers work">
        <Card>
          <p><b>Weekly sets.</b> A set counts as one for the muscles it trains directly and half for the ones that help. Warm-ups don’t count.</p>
          <p><b>Estimated max.</b> Weight × (1 + reps ÷ 30), only for sets of up to 10 reps.</p>
          <p><b>Suggestions.</b> Based on your last sessions, your goal and how hard you rated the sets. The reason is always shown.</p>
        </Card>
      </Section>
      <Section title="Version">
        <Card>
          <p>{__BUILD_TIME__}</p>
          <Button busy={busy} onClick={() => void check()}>Check for a new version</Button>
          <a href="./licences.txt" target="_blank" rel="noreferrer">Licences of the open-source parts</a>
        </Card>
      </Section>
    </Screen>
  );
}
