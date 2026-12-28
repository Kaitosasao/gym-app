import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { updateSettings } from '@/data/settings';
import { useExercises, useGoals, useRoutines, useSettings, useWorkouts } from '@/data/stores';
import { relativeDayInText } from '@/domain/dates';
import { weeklyTarget } from '@/domain/goals';
import { listMuscles } from '@/domain/attention';
import { musclesIn, REGION_NAMES, REGIONS } from '@/domain/muscles';
import { plannedWeek, rotationRoutines, upNext, wantedPerWeek, weeksPerRound } from '@/domain/rotation';
import { MUSCLES, type Id } from '@/domain/types';
import { formatNumber } from '@/domain/units';
import { volumeStatus } from '@/domain/volume';
import { MuscleLine } from '@/features/progress/parts';
import { attempt, Button, Card, EmptyState, IconButton, LinkButton, List, MenuSheet, Notice, Row, Screen, Section, Select, Tag } from '@/ui';
import { PerWeekSelect } from './PerWeek';

/** Which routines follow each other, which one is next, and what week that gives. */
export function RotationScreen() {
  const settings = useSettings();
  const routines = useRoutines();
  const exercises = useExercises();
  const goals = useGoals();
  const workouts = useWorkouts();
  const [adding, setAdding] = useState(false);
  const rotation = rotationRoutines(settings, routines);
  const next = upNext(settings, routines);
  const perWeek = wantedPerWeek(settings, routines);
  const week = useMemo(() => plannedWeek(rotation, exercises, perWeek ?? 0), [rotation, exercises, perWeek]);

  const save = (ids: Id[]) =>
    void attempt('Couldn’t save the rotation.', () =>
      updateSettings((s) => ({
        ...s,
        rotation: ids,
        rotationNext: s.rotationNext !== null && ids.includes(s.rotationNext) ? s.rotationNext : ids.length === 0 ? null : (upNext(s, routines.filter((r) => ids.includes(r.id)))?.id ?? ids[0] ?? null),
      })),
    );
  const ids = rotation.map((r) => r.id);
  const move = (index: number, by: 1 | -1) => {
    const list = [...ids];
    const [id] = list.splice(index, 1);
    list.splice(index + by, 0, id as Id);
    save(list);
  };
  const others = routines.filter((r) => !ids.includes(r.id));
  const target = Object.fromEntries(MUSCLES.map((m) => [m, weeklyTarget(goals[m])]));
  const low = MUSCLES.filter((m) => volumeStatus(week[m].total, target[m] ?? null) === 'under');
  const high = MUSCLES.filter((m) => volumeStatus(week[m].total, target[m] ?? null) === 'over');

  return (
    <Screen title="Rotation" back="/routines">
      <p>These routines follow each other, whatever the day of the week. Finish or skip the next one, and the one after it is up.</p>
      {rotation.length === 0 ? (
        <EmptyState title="No rotation yet" action={routines.length > 0 ? <Button variant="primary" onClick={() => save(routines.map((r) => r.id))}>Use all my routines</Button> : <LinkButton to="/programs" variant="primary">See ready-made programs</LinkButton>}>
          {routines.length > 0 ? 'Start with all of them, then take out what doesn’t belong.' : 'Add routines first, or start from a ready-made rotation.'}
        </EmptyState>
      ) : (
        <Section title={`${rotation.length} in a row`}>
          <List>
            {rotation.map((r, i) => {
              const last = workouts?.find((w) => w.routineId === r.id);
              return (
                <Row
                  key={r.id}
                  title={<>{r.name} {r.id === next?.id && <Tag>Next</Tag>}</>}
                  detail={last ? `Done ${relativeDayInText(last.day)}` : 'Not done yet'}
                  trailing={
                    <>
                      <IconButton label={`Move ${r.name} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={20} aria-hidden /></IconButton>
                      <IconButton label={`Move ${r.name} down`} disabled={i === rotation.length - 1} onClick={() => move(i, 1)}><ArrowDown size={20} aria-hidden /></IconButton>
                      <IconButton label={`Take ${r.name} out`} onClick={() => save(ids.filter((x) => x !== r.id))}><X size={20} aria-hidden /></IconButton>
                    </>
                  }
                />
              );
            })}
          </List>
        </Section>
      )}
      {others.length > 0 && rotation.length > 0 && <Button full icon={<Plus size={18} aria-hidden />} onClick={() => setAdding(true)}>Add a routine</Button>}
      {rotation.length > 0 && next && (
        <Card>
          <Select label="Up next" value={next.id} onChange={(rotationNext) => void attempt('Couldn’t save that.', () => updateSettings({ rotationNext }))} options={rotation.map((r) => ({ value: r.id, label: r.name }))} />
          <PerWeekSelect />
          {perWeek !== null && <p>A full round takes about {formatNumber(weeksPerRound(rotation.length, perWeek), 1)} {weeksPerRound(rotation.length, perWeek) === 1 ? 'week' : 'weeks'}.</p>}
        </Card>
      )}
      {rotation.length > 0 && perWeek === null && <Notice title="How often do you train?">Choose it above to see how many sets a week each muscle gets.</Notice>}
      {rotation.length > 0 && perWeek !== null && (
        <Section title="Sets this gives in an average week" hint="Before you’ve trained any of it. Exercises where a muscle only helps count half.">
          <Card>
            {low.length === 0 && high.length === 0 && <p>Every muscle with a goal is on target.</p>}
            {low.length > 0 && <p><b>Under your goal:</b> {listMuscles(low)}.</p>}
            {high.length > 0 && <p><b>Over your goal:</b> {listMuscles(high)}.</p>}
            {REGIONS.map((region) => {
              const shown = musclesIn(region).filter((m) => week[m].total > 0 || (target[m]?.min ?? 0) > 0);
              return (
                shown.length > 0 && (
                  <div key={region}>
                    <h3>{REGION_NAMES[region]}</h3>
                    {shown.map((m) => <MuscleLine key={m} muscle={m} sets={week[m].total} target={target[m] ?? null} />)}
                  </div>
                )
              );
            })}
          </Card>
        </Section>
      )}
      <MenuSheet open={adding} onClose={() => setAdding(false)} title="Add to the rotation" items={others.map((r) => ({ label: r.name, onSelect: () => save([...ids, r.id]) }))} />
    </Screen>
  );
}
