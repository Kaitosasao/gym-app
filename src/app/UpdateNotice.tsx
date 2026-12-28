import { useActiveWorkout } from '@/data/stores';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/feedback';
import { applyUpdate, useUpdateReady } from './updates';

/** A new version starts only on a tap, and never in the middle of a workout. */
export function UpdateNotice() {
  const ready = useUpdateReady();
  const active = useActiveWorkout();
  if (!ready) return null;
  if (active) return <Notice title="A new version is ready">You can start it once your workout is finished.</Notice>;
  return (
    <Notice
      tone="good"
      title="A new version is ready"
      action={
        <Button size="s" variant="primary" onClick={applyUpdate}>
          Update now
        </Button>
      }
    >
      Takes a second. Your data stays.
    </Notice>
  );
}
