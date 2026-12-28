import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useExercises, useImpactLogs, useImpactPlans, useSettings } from '@/data/stores';
import { exerciseOr } from '@/domain/exercises';
import { amountText, describeImpact, IMPACT_NAMES, impactWeek, trainsLegs } from '@/domain/impact';
import type { ImpactKind, ImpactLog, Workout } from '@/domain/types';
import { Button, Card, List, Row, Section } from '@/ui';
import { ProblemNotice } from './DayCheck';
import { LogSheet } from './ImpactSheets';
import { useProblem } from './problem';

/** Jumps and agility at the start of a leg day: what's left this week, and one button to log. */
export function WorkoutImpact({ workout }: { workout: Workout }) {
  const logs = useImpactLogs();
  const plans = useImpactPlans();
  const exercises = useExercises();
  const problem = useProblem();
  const { weekStartsOn } = useSettings();
  const [open, setOpen] = useState<{ log?: ImpactLog; kind?: ImpactKind } | null>(null);
  const legs = workout.entries.filter((e) => trainsLegs(exerciseOr(exercises, e.exerciseId))).length;
  if (!logs || !plans || legs === 0 || legs * 2 < workout.entries.length) return problem && legs > 0 ? <ProblemNotice /> : null;
  if (plans.length + logs.length === 0) return <ProblemNotice />;
  const mine = logs.filter((l) => l.workoutId === workout.id);
  return (
    <>
      <ProblemNotice />
      <Section title="First: jumps and agility">
        <Card>
          {plans.map((p) => {
            const w = impactWeek(logs, p.id, p, workout.day, weekStartsOn, problem?.text ?? null);
            const left = Math.max(0, (w.allowed ?? 0) - w.done.amount);
            return <p key={p.id}><b>{IMPACT_NAMES[p.id]}:</b> {left > 0 ? `up to ${amountText(left, p.id, p.unit)} left this week` : 'this week’s amount is done'}.</p>;
          })}
          <Button full icon={<Plus size={18} aria-hidden />} onClick={() => setOpen(plans[0] ? { kind: plans[0].id } : {})}>Log it</Button>
        </Card>
        {mine.length > 0 && <List>{mine.map((l) => <Row key={l.id} title={`${l.name}: ${describeImpact(l)}`} onClick={() => setOpen({ log: l })} />)}</List>}
      </Section>
      {open && <LogSheet {...(open.log ? { known: open.log } : {})} {...(open.kind ? { kind: open.kind } : {})} workoutId={workout.id} onClose={() => setOpen(null)} />}
    </>
  );
}
