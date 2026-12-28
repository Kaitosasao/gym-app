import { HeartHandshake } from 'lucide-react';
import { useState } from 'react';
import { saveDayCheck } from '@/data/joints';
import { useDayChecks, useExercises, useImpactLogs, useImpactPlans, useInjuries, usePlans, useWorkouts } from '@/data/stores';
import { addDays, dayKey, relativeDayInText } from '@/domain/dates';
import { exerciseOr } from '@/domain/exercises';
import { problemIn, trainsLegs } from '@/domain/impact';
import type { DayCheck, Severity } from '@/domain/types';
import { DISCLAIMER } from '@/features/rehab/Disclaimer';
import { attempt, Button, Card, goBack, List, Notice, Row, ScaleField, Screen, Segmented, Switch, TextField, toast, useToday } from '@/ui';
import styles from './Joints.module.css';
import { useProblem } from './problem';

const LEVELS: { value: Severity; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'mild', label: 'Mild' }, { value: 'moderate', label: 'Some' }, { value: 'severe', label: 'Severe' },
];

/** How did the joint take yesterday? Works without a rehab plan. */
export function DayCheckScreen() {
  const checks = useDayChecks();
  const today = useToday();
  if (!checks) return <Screen title="The day after" back="/"><span /></Screen>;
  return <Form key={today} known={checks.find((c) => c.day === today)} />;
}

function Form({ known }: { known: DayCheck | undefined }) {
  const day = dayKey();
  const [d, setD] = useState<DayCheck>(known ?? { id: day, day, pain: null, swelling: null, givingWay: null, note: '', updatedAt: 0 });
  const [busy, setBusy] = useState(false);
  const change = (c: Partial<DayCheck>) => setD((old) => ({ ...old, ...c }));
  const problem = problemIn(d);
  const ready = d.pain !== null && d.swelling !== null;
  const save = async () => {
    setBusy(true);
    const ok = await attempt('Couldn’t save that.', async () => (await saveDayCheck({ ...d, givingWay: d.givingWay ?? false, note: d.note.trim() }), true));
    setBusy(false);
    if (!ok) return;
    goBack('/');
    toast(problem ? 'Saved. The app won’t suggest doing more for now.' : 'Saved.');
  };
  return (
    <Screen title="The day after" back="/" footer={<Button variant="primary" size="l" full busy={busy} disabled={!ready} onClick={() => void save()}>{ready ? 'Save' : 'Choose pain and swelling'}</Button>}>
      <p>How did the joint take your last training?</p>
      <Card>
        <ScaleField label="Pain now" low="None" high="Worst" value={d.pain} onChange={(pain) => change({ pain })} />
        <div>
          <p className={styles.label}>Swelling</p>
          <Segmented<Severity | ''> label="Swelling" value={d.swelling ?? ''} onChange={(v) => v && change({ swelling: v })} options={LEVELS} />
        </div>
        <Switch label="It gave way" detail="The joint buckled or didn’t hold you" checked={d.givingWay ?? false} onChange={(givingWay) => change({ givingWay })} />
        <TextField label="Note (optional)" value={d.note} onChange={(note) => change({ note })} maxLength={300} />
      </Card>
      {problem && (
        <Notice tone="stop" title="Ask your physio before you do more">
          You report {problem}. Until a check without problems, or for a week, the app doesn’t suggest more weight for your legs or more jumps and agility.
        </Notice>
      )}
      <p className={styles.quiet}>{DISCLAIMER}</p>
    </Screen>
  );
}

/** Shown wherever something could be made harder. */
export function ProblemNotice() {
  const problem = useProblem();
  const today = useToday();
  if (!problem) return null;
  return (
    <Notice tone="stop" title="Don’t do more for now">
      You reported {problem.text} {relativeDayInText(problem.day, today)}. Ask your physio what you can do.
    </Notice>
  );
}

/** On Today, the day after leg training or jumps, for people who mind a joint. */
export function DayCheckRow({ ask = false }: { ask?: boolean }) {
  const checks = useDayChecks();
  const logs = useImpactLogs();
  const plans = useImpactPlans();
  const injuries = useInjuries();
  const rehab = usePlans();
  const workouts = useWorkouts();
  const exercises = useExercises();
  const today = useToday();
  if (!checks || !logs || !plans || !injuries || !workouts) return null;
  const done = checks.find((c) => c.day === today);
  if (ask) {
    // A rehab plan has its own check-in.
    if (rehab.some((p) => p.status === 'active') || done) return null;
    if (plans.length + injuries.length + logs.length === 0) return null;
    const yesterday = addDays(today, -1);
    const legs = workouts.some((w) => w.day === yesterday && w.entries.some((e) => trainsLegs(exerciseOr(exercises, e.exerciseId))));
    if (!legs && !logs.some((l) => l.day === yesterday)) return null;
  }
  return (
    <List>
      <Row to="/check" icon={<HeartHandshake size={20} />} title={done ? 'Change today’s check' : ask ? 'How is it after yesterday?' : 'How does the joint feel?'} detail="Pain, swelling and giving way" />
    </List>
  );
}
