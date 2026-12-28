import { addProgram, blankRoutine } from '@/data/routines';
import { updateSettings } from '@/data/settings';
import { useExercises, useGoals, usePlans, useRoutines, useSettings } from '@/data/stores';
import { weekdayName } from '@/domain/dates';
import { describeTarget } from '@/domain/describe';
import { exerciseOr } from '@/domain/exercises';
import { rulesForExercise } from '@/domain/rehab';
import { weeklyTarget } from '@/domain/goals';
import { plannedWeek } from '@/domain/rotation';
import { MUSCLES, type Id } from '@/domain/types';
import { MuscleLine } from '@/features/progress/parts';
import { PROGRAMS } from '@/library/programs';
import { attempt, Button, Card, confirm, EmptyState, List, navigate, Notice, Row, Screen, Section, toast } from '@/ui';

export function ProgramsScreen() {
  return (
    <Screen title="Programs" back="/routines">
      <p>Adding one copies its routines to your list. After that they’re yours to change.</p>
      <List>
        {PROGRAMS.map((p) => (
          <Row key={p.id} to={`/programs/${p.id}`} title={p.name} detail={p.summary} />
        ))}
      </List>
    </Screen>
  );
}

export function ProgramScreen({ id }: { id: Id }) {
  const program = PROGRAMS.find((p) => p.id === id);
  const routines = useRoutines();
  const exercises = useExercises();
  const plans = usePlans();
  const goals = useGoals();
  const settings = useSettings();
  if (!program) {
    return (
      <Screen title="Program" back="/programs">
        <EmptyState title="Program not found" />
      </Screen>
    );
  }
  const week = plannedWeek(
    program.routines.map((r) => ({ ...blankRoutine(r.name), items: r.items.map((i) => ({ ...i, id: i.exerciseId })) })),
    exercises,
    program.daysPerWeek,
  );
  const names = [
    ...new Set(
      program.routines
        .flatMap((r) => r.items)
        .map((i) => exerciseOr(exercises, i.exerciseId))
        .filter((e) => rulesForExercise(e, plans).blocked !== null)
        .map((e) => e.name),
    ),
  ];
  const add = async () => {
    if (
      routines.some((r) => r.programId === id) &&
      !(await confirm({ title: 'Add it again?', body: 'You already have routines from this program.', action: 'Add again' }))
    ) {
      return;
    }
    const added = await attempt('Couldn’t add the program.', () => addProgram(program));
    if (!added) return;
    if (program.rotation) {
      const fresh = added.map((r) => r.id);
      const replace =
        settings.rotation.length === 0 ||
        (await confirm({ title: 'Make this your rotation?', body: 'Your routines now follow each other in another order. Those stay in your list either way.', action: 'Use this one', cancel: 'Keep mine' }));
      if (replace) {
        await attempt('Couldn’t save the rotation.', () =>
          updateSettings((s) => ({ ...s, rotation: fresh, rotationNext: fresh[0] ?? null, workoutsPerWeek: s.workoutsPerWeek ?? program.daysPerWeek })),
        );
      }
    }
    navigate(program.rotation ? '/routines/rotation' : '/routines');
    toast(`${added.length} routines added.`);
  };
  return (
    <Screen
      title={program.name}
      back="/programs"
      footer={
        <Button variant="primary" size="l" full onClick={() => void add()}>
          Add to my routines
        </Button>
      }
    >
      <p>{program.summary}</p>
      {names.length > 0 && (
        <Notice tone="stop" title="Your rehab plan blocks part of this">
          {names.join(', ')}. Swap these after adding the program.
        </Notice>
      )}
      {program.rotation && (
        <Notice title="Before you add it">
          This is a starting point made for this app, not a plan from a coach or physio. Change whatever doesn’t fit you. If you’re coming back from an injury, go through the leg days with your physio first.
        </Notice>
      )}
      {program.rotation && (
        <Section title={`Sets in an average week, at ${program.daysPerWeek} workouts`}>
          <Card>
            {MUSCLES.filter((m) => week[m].total >= 1).map((m) => <MuscleLine key={m} muscle={m} sets={week[m].total} target={weeklyTarget(goals[m])} />)}
          </Card>
        </Section>
      )}
      {program.routines.map((r) => (
        <Section key={r.name} title={[r.name, r.weekdays.map((d) => weekdayName(d)).join(', ')].filter(Boolean).join(' · ')}>
          <List>
            {r.items.map((i, n) => (
              <Row key={n} title={exerciseOr(exercises, i.exerciseId).name} value={describeTarget(i)} />
            ))}
          </List>
        </Section>
      ))}
    </Screen>
  );
}
