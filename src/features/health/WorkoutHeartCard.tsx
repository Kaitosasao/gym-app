import { useMemo } from 'react';
import { HeartChart } from '@/charts';
import { loadWorkoutHeart } from '@/data/health';
import { useSettings } from '@/data/stores';
import { shows } from '@/domain/parts';
import { Live, useLive } from '@/data/live';
import { workoutMinutes } from '@/domain/sessions';
import type { Workout } from '@/domain/types';
import { Card, Section, Stat, StatRow } from '@/ui';

/** Why there's nothing to show, for someone who did connect a watch. */
export function whyNoHeart(workout: Workout, lastSyncAt: number | null, now = Date.now()): string {
  if (workout.endedAt === null || workout.endedAt <= workout.startedAt) return 'No heart rate: this workout has no length, so the app doesn’t know which part of the day to look at.';
  if (workout.startedAt < now - 30 * 86_400_000) return 'No heart rate. The app only looks back 30 days.';
  if (lastSyncAt === null || lastSyncAt < workout.endedAt) return 'No heart rate yet. The app hasn’t got new Fitbit data since this workout. Open the Fitbit app first, so your watch can send it.';
  return 'No heart rate from the watch for this workout. Maybe you weren’t wearing it, or it hasn’t sent it to Google yet. The app looks again later.';
}

/** Heart rate during a workout, as information only. */
export function WorkoutHeartCard({ workout }: { workout: Workout }) {
  const store = useMemo(() => new Live(() => loadWorkoutHeart(workout.id)), [workout.id]);
  const heart = useLive(store);
  const settings = useSettings();
  if (!shows(settings, 'health') || heart === undefined) return null;
  if (heart === null || heart.points.length < 2) {
    if (settings.googleClientId === '') return null;
    return (
      <Section title="Heart rate">
        <Card><p>{whyNoHeart(workout, settings.lastHealthSyncAt)}</p></Card>
      </Section>
    );
  }
  const sets = workout.entries.flatMap((e) => e.sets);
  const drops = sets.flatMap((s) => (s.heart && s.heart.after60 !== null ? [s.heart.peak - s.heart.after60] : []));
  const times = workout.source === 'app' ? sets.flatMap((s) => (s.completedAt === null ? [] : [s.completedAt - workout.startedAt])) : [];
  return (
    <Section title="Heart rate" hint="From the watch. Wrist sensors slip during lifting, so take it as a rough idea. It can’t tell how close to failure you were.">
      <Card>
        <StatRow>
          <Stat label="Average" value={heart.average} unit="bpm" />
          <Stat label="Highest" value={heart.max} unit="bpm" />
          {drops.length >= 3 && <Stat label="Drop after 1 min" value={Math.round(drops.reduce((a, b) => a + b, 0) / drops.length)} unit="bpm" />}
        </StatRow>
        <HeartChart points={heart.points} setTimes={times} minutes={workoutMinutes(workout)} />
      </Card>
    </Section>
  );
}
