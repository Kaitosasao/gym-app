import { useEffect, useMemo, useRef, useState } from 'react';
import { goBack, navigate, useLocation } from '@/app/router';
import { clearDraft, readDraft, writeDraft } from '@/data/drafts';
import { snapshot } from '@/data/live';
import { exercisesStore, routinesStore, useWorkouts, workoutsStore } from '@/data/stores';
import { advanceRotation, saveWorkout, timeOfDayName } from '@/data/workouts';
import { addDays, dayKey, timeInputValue } from '@/domain/dates';
import { newId } from '@/domain/ids';
import { countOpenSets, isDone } from '@/domain/sessions';
import type { DayKey, Id, Workout } from '@/domain/types';
import { buildEntry, movedTo } from '@/domain/workoutOps';
import { attempt, Button, confirm, DateField, EmptyState, Notice, NumberField, Screen, Select, TextArea, TextField, TimeField, toast } from '@/ui';
import { contextBefore, useDraftLog } from './log';
import { useEditor } from './useEditor';
import styles from './Summary.module.css';

/** Change a workout from the past. Nothing is saved until the user says so. */
export function EditScreen({ id }: { id: Id }) {
  const workouts = useWorkouts();
  const workout = workouts?.find((w) => w.id === id);
  if (!workout) {
    return (
      <Screen title="Edit workout" back="/history">
        {workouts && <EmptyState title="This workout doesn’t exist any more" />}
      </Screen>
    );
  }
  return <Editing key={workout.id} original={workout} isNew={false} />;
}

/** Write down a workout that was done without the app. */
export function PastWorkoutScreen() {
  const [blank] = useState(blankWorkout);
  const loaded = useWorkouts();
  if (!loaded) return <Screen title="Log a past workout" back="/history">{null}</Screen>;
  return <Editing original={blank} isNew />;
}

/** Yesterday at six in the evening, an hour long. The user changes what's different. */
function blankWorkout(): Workout {
  const now = Date.now();
  const at = new Date(now);
  at.setDate(at.getDate() - 1);
  at.setHours(18, 0, 0, 0);
  const startedAt = at.getTime();
  return {
    id: newId(),
    name: '',
    status: 'done',
    day: addDays(dayKey(now), -1),
    startedAt,
    endedAt: startedAt + 3_600_000,
    routineId: null,
    source: 'app',
    importKey: null,
    note: '',
    entries: [],
    painAfter: null,
    rest: null,
    exerciseIds: [],
    updatedAt: now,
  };
}

interface Kept {
  workout: Workout;
  minutes: number | null;
}

const lengthOf = (w: Workout) => Math.round(((w.endedAt ?? w.startedAt) - w.startedAt) / 60_000);
/** Nothing typed or ticked yet, so its numbers may still be worked out again. */
const untouched = (w: Workout) =>
  w.entries.every((e) =>
    e.sets.every((s) => !isDone(s) && s.weightKg === null && s.reps === null && s.seconds === null && s.meters === null),
  );

function Editing({ original, isNew }: { original: Workout; isNew: boolean }) {
  const key = isNew ? 'workout:new' : `workout:${original.id}`;
  const path = isNew ? '/log-past' : `/history/${original.id}/edit`;
  const [kept] = useState(() => readDraft<Kept>(key)?.value ?? null);
  const start = kept?.workout.entries ? kept.workout : original;
  const [showKept, setShowKept] = useState(kept !== null);
  const { log, draft } = useDraftLog(start, isNew);
  const { list, pad } = useEditor(draft, log, key);
  const [minutes, setMinutes] = useState<number | null>(kept ? kept.minutes : lengthOf(original));
  const asked = useLocation().query.get('routine');
  const back = isNew ? '/history' : `/history/${original.id}`;
  const dirty = draft !== original || minutes !== lengthOf(original);
  const closed = useRef(false);

  // Kept on every change, so closing the app or going back loses nothing.
  useEffect(() => {
    if (!dirty || closed.current) return;
    writeDraft<Kept>(key, {
      value: { workout: draft, minutes },
      title: isNew ? 'A past workout you were logging' : `Edits to ${original.name}`,
      path,
    });
  }, [dirty, draft, minutes, key, path, isNew, original.name]);

  /** The day decides which earlier workouts count, so fill the numbers in again. */
  const refill = async (routineId: Id | null) => {
    const current = log.current();
    if (!isNew || !current || !untouched(current)) return;
    const routine = snapshot(routinesStore).find((r) => r.id === routineId);
    const items = routine?.items ?? [];
    const ids = routine ? items.map((i) => i.exerciseId) : current.entries.map((e) => e.exerciseId);
    const context = await contextBefore(ids, current.startedAt, current.day);
    const exercises = snapshot(exercisesStore);
    const entries = ids.flatMap((id, i) => {
      const exercise = exercises.get(id);
      return exercise ? [buildEntry(exercise, items[i] ?? null, context)] : [];
    });
    await log.change((w) => ({ ...w, entries, routineId: routine?.id ?? null, name: routine?.name ?? w.name }));
  };

  const move = (day: DayKey, time: string) =>
    void log
      .change((w) => {
        const to = movedTo(w, day, time);
        const shift = to.startedAt - w.startedAt;
        return {
          ...w,
          ...to,
          endedAt: w.endedAt === null ? null : w.endedAt + shift,
          entries: w.entries.map((e) => ({
            ...e,
            sets: e.sets.map((s) => (s.completedAt === null ? s : { ...s, completedAt: s.completedAt + shift })),
          })),
        };
      })
      .then(() => refill(log.current()?.routineId ?? null));

  const routines = useMemo(() => snapshot(routinesStore), []);
  const filled = useRef(false);
  useEffect(() => {
    if (!isNew || !asked || kept || filled.current) return;
    filled.current = true;
    void refill(asked);
  });

  const leave = () => {
    closed.current = true;
    clearDraft(key);
  };

  const save = async () => {
    if (draft.startedAt > Date.now()) {
      toast('That’s in the future. Check the date and time.');
      return;
    }
    const open = countOpenSets(draft);
    const done = draft.entries.map((e) => ({ ...e, sets: e.sets.filter(isDone) })).filter((e) => e.sets.length > 0);
    if (done.length === 0) {
      toast(isNew ? 'Tick at least one set first.' : 'Tick at least one set, or delete the workout instead.');
      return;
    }
    if (
      open > 0 &&
      !(await confirm({
        title: 'Some sets aren’t ticked',
        body: `${open} ${open === 1 ? 'set' : 'sets'} without a tick won’t be saved.`,
        action: 'Save the rest',
      }))
    ) {
      return;
    }
    const saved = await attempt('Couldn’t save the workout.', () =>
      saveWorkout({
        ...draft,
        name: draft.name.trim() || (isNew ? timeOfDayName(draft.startedAt) : original.name),
        entries: isNew ? done.map((e) => ({ ...e, suggestions: [] })) : done,
        endedAt: draft.startedAt + (minutes ?? 0) * 60_000,
        rest: null,
      }),
    );
    if (saved) {
      if (isNew && !snapshot(workoutsStore).some((w) => w.startedAt > saved.startedAt)) await advanceRotation(saved);
      leave();
      if (isNew) navigate(`/history/${saved.id}`, { replace: true });
      else goBack(back);
      toast('Workout saved.');
    }
  };

  const cancel = async () => {
    if (dirty && !(await confirm({ title: 'Throw away your changes?', action: 'Throw away', danger: true }))) return;
    leave();
    goBack(back);
  };

  const startOver = async () => {
    leave();
    await log.change(() => original);
    setMinutes(lengthOf(original));
    setShowKept(false);
    closed.current = false;
  };

  const title = isNew ? 'Log a past workout' : 'Edit workout';
  return (
    <Screen
      title={title}
      heading={<h1 className={styles.barTitle}>{title}</h1>}
      actions={
        <Button variant="primary" size="s" onClick={() => void save()}>
          Save
        </Button>
      }
      footer={
        pad ?? (
          <Button full onClick={() => void cancel()}>
            Cancel
          </Button>
        )
      }
    >
      {showKept && (
        <Notice
          title="Your unsaved changes are still here"
          action={
            <>
              <Button size="s" variant="primary" onClick={() => setShowKept(false)}>
                Carry on
              </Button>
              <Button size="s" onClick={() => void startOver()}>
                Start over
              </Button>
            </>
          }
        >
          Nothing is final until you tap Save.
        </Notice>
      )}
      {isNew && routines.length > 0 && untouched(draft) && (
        <Select
          label="Which routine?"
          value={draft.routineId ?? ''}
          onChange={(id) => (id ? void refill(id) : void log.change((w) => ({ ...w, routineId: null, name: '', entries: [] })))}
          options={[{ value: '', label: 'None, I’ll add exercises' }, ...routines.map((r) => ({ value: r.id, label: r.name }))]}
          hint="The numbers come from your workouts before that day."
        />
      )}
      <TextField
        label="Name"
        value={draft.name}
        placeholder={timeOfDayName(draft.startedAt)}
        onChange={(name) => void log.change((w) => ({ ...w, name }))}
      />
      <div className={styles.when}>
        <DateField label="Date" value={draft.day} max={dayKey()} onChange={(d) => d && move(d, timeInputValue(draft.startedAt))} />
        <TimeField label="Started" value={timeInputValue(draft.startedAt)} onChange={(t) => t && move(draft.day, t)} />
        <NumberField label="Length" unit="min" whole max={1440} value={minutes} onChange={setMinutes} />
      </div>
      {list}
      <TextArea label="Workout note" value={draft.note} onChange={(note) => void log.change((w) => ({ ...w, note }))} />
    </Screen>
  );
}
