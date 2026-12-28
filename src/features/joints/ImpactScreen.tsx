import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useImpactLogs, useImpactPlans, useSettings } from '@/data/stores';
import { formatDay, relativeDay } from '@/domain/dates';
import { amountText, defaultUnit, describeImpact, IMPACT_KINDS, IMPACT_NAMES, impactWeek } from '@/domain/impact';
import type { ImpactKind, ImpactLog } from '@/domain/types';
import { Button, Card, EmptyState, List, Notice, ProgressBar, Row, Screen, Section, useToday } from '@/ui';
import { DayCheckRow, ProblemNotice } from './DayCheck';
import { LogSheet, PlanSheet } from './ImpactSheets';
import styles from './Joints.module.css';
import { useProblem } from './problem';

/** Jumps, sprints and turns, apart from lifting: this week next to last week. */
export function ImpactScreen() {
  const logs = useImpactLogs();
  const plans = useImpactPlans();
  const { weekStartsOn } = useSettings();
  const today = useToday();
  const problem = useProblem();
  const [open, setOpen] = useState<{ log?: ImpactLog; kind?: ImpactKind } | null>(null);
  const [planning, setPlanning] = useState<ImpactKind | null>(null);
  if (!logs || !plans) return <Screen title="Jumps and agility" back="/body"><span /></Screen>;
  const recent = [...logs].reverse().slice(0, 30);
  return (
    <Screen
      title="Jumps and agility"
      back="/body"
      footer={<Button variant="primary" size="l" full icon={<Plus size={20} aria-hidden />} onClick={() => setOpen({})}>Log jumps or agility</Button>}
    >
      <p>These load your joints in another way than weights, so they’re counted apart. Do them first, before you lift with your legs.</p>
      <ProblemNotice />
      <DayCheckRow />
      {IMPACT_KINDS.map((kind) => {
        const plan = plans.find((p) => p.id === kind) ?? null;
        const unit = plan?.unit ?? defaultUnit(kind);
        const w = impactWeek(logs, kind, plan, today, weekStartsOn, problem?.text ?? null);
        const text = (n: number) => amountText(n, kind, unit);
        return (
          <Section key={kind} title={IMPACT_NAMES[kind]}>
            <Card>
              <p><b>{text(w.done.amount)}</b> this week, on {w.done.days} {w.done.days === 1 ? 'day' : 'days'}</p>
              {w.allowed !== null && <ProgressBar value={w.done.amount / Math.max(w.allowed, 1)} label={`${text(w.done.amount)} of ${text(w.allowed)}`} />}
              <p className={styles.quiet}>Last week: {text(w.before.amount)}, on {w.before.days} {w.before.days === 1 ? 'day' : 'days'}.{kind === 'turn' && w.done.left !== w.done.right ? ` This week left ${w.done.left}, right ${w.done.right}.` : ''}</p>
              {w.allowed !== null && <p>Up to <b>{text(w.allowed)}</b> this week{plan?.timesPerWeek ? `, on ${plan.timesPerWeek} ${plan.timesPerWeek === 1 ? 'day' : 'days'}` : ''}. {w.why}</p>}
              {w.warnings.map((x) => <Notice key={x} tone="stop">{x}</Notice>)}
              {plan?.note && <p className={styles.quiet}>{plan.note}</p>}
              <Button onClick={() => setPlanning(kind)}>{plan ? 'Change your physio’s numbers' : 'Fill in your physio’s numbers'}</Button>
            </Card>
          </Section>
        );
      })}
      <Section title="Logged">
        {recent.length === 0 ? <EmptyState title="Nothing logged yet" /> : (
          <List>
            {recent.map((l) => <Row key={l.id} title={`${l.name}: ${describeImpact(l)}`} detail={[relativeDay(l.day, today) || formatDay(l.day), l.note].filter(Boolean).join(' · ')} onClick={() => setOpen({ log: l })} />)}
          </List>
        )}
      </Section>
      {open && <LogSheet {...(open.log ? { known: open.log } : {})} onClose={() => setOpen(null)} />}
      {planning && <PlanSheet kind={planning} known={plans.find((p) => p.id === planning) ?? null} onClose={() => setPlanning(null)} />}
    </Screen>
  );
}
