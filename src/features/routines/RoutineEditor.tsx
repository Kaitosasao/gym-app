import { ArrowDown, ArrowUp, Link2, Plus, Repeat2, Trash2, Unlink2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clearDraft, readDraft, writeDraft } from '@/data/drafts';
import { blankRoutine, saveRoutine } from '@/data/routines';
import { useExercises, useGoals, useRoutines, useSettings } from '@/data/stores';
import { weekdayName, weekOrder } from '@/domain/dates';
import { describeRest, describeTarget } from '@/domain/describe';
import { effortChoices, effortName } from '@/domain/effort';
import { exerciseOr } from '@/domain/exercises';
import { shows } from '@/domain/parts';
import { newRoutineItem, restSecondsFor } from '@/domain/goals';
import { linkable, linkWithNext, moveLinked, partnerOf, supersetText, tidySupersets, unlink } from '@/domain/superset';
import type { Exercise, Id, ProgressionMethod, Routine, RoutineItem } from '@/domain/types';
import { ExercisePicker } from '@/features/exercises/ExercisePicker';
import { madeFor, makeOwnExercise, takeExercises } from '@/features/exercises/ownExercise';
import { attempt, Button, Chips, confirm, EmptyState, goBack, IconButton, List, navigate, Notice, NumberField, Row, Screen, Section, Select, Sheet, Stepper, TextArea, TextField } from '@/ui';
import styles from './Routines.module.css';

export function RoutineEditor({ id }: { id: Id | null }) {
  const known = useRoutines().find((r) => r.id === id);
  const [blank] = useState(() => blankRoutine());
  if (id !== null && !known) {
    return (
      <Screen title="Edit routine" back="/routines">
        <EmptyState title="This routine doesn’t exist any more" />
      </Screen>
    );
  }
  return <Editing key={id ?? 'new'} original={known ?? blank} isNew={!known} />;
}

function Editing({ original, isNew }: { original: Routine; isNew: boolean }) {
  const exercises = useExercises();
  const goals = useGoals();
  const { weekStartsOn } = useSettings();
  const key = isNew ? 'routine:new' : `routine:${original.id}`;
  const [kept] = useState(() => {
    const d = readDraft<Routine>(key)?.value;
    return d && Array.isArray(d.items) ? d : null;
  });
  const [showKept, setShowKept] = useState(() => kept !== null && madeFor(key) === null);
  const [draft, setDraft] = useState(() => {
    const start = kept ?? original;
    // An exercise that was just made for this routine.
    const made = madeFor(key);
    if (!made) return start;
    const fresh = made.ids.map((id) => newRoutineItem(exerciseOr(exercises, id), goals));
    return {
      ...start,
      items: made.replace ? start.items.map((i) => (i.id === made.replace ? { ...(fresh[0] as RoutineItem), superset: i.superset ?? null } : i)) : [...start.items, ...fresh],
    };
  });
  useEffect(() => void takeExercises(key), [key]);
  const closed = useRef(false);
  const [picking, setPicking] = useState<'add' | Id | null>(null);
  const [editing, setEditing] = useState<Id | null>(null);
  const [busy, setBusy] = useState(false);
  const change = (c: Partial<Routine>) => setDraft((d) => ({ ...d, ...c }));
  const setItem = (id: Id, c: Partial<RoutineItem>) =>
    setDraft((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...c } : i)) }));
  const move = (id: Id, by: 1 | -1) => change({ items: moveLinked(draft.items, id, by) });
  // Kept on every change, so closing the app or going back loses nothing.
  useEffect(() => {
    if (draft === original || closed.current) return;
    writeDraft(key, {
      value: draft,
      title: isNew ? 'A routine you were making' : `Edits to ${original.name}`,
      path: isNew ? '/routines/new' : `/routines/${original.id}/edit`,
    });
  }, [draft, original, key, isNew]);
  const leave = () => {
    closed.current = true;
    clearDraft(key);
  };

  const open = draft.items.find((i) => i.id === editing);

  const save = async () => {
    setBusy(true);
    const saved = await attempt('Couldn’t save the routine.', () =>
      saveRoutine({ ...draft, name: draft.name.trim() || 'My routine', note: draft.note.trim() }),
    );
    setBusy(false);
    if (!saved) return;
    leave();
    if (isNew) navigate(`/routines/${saved.id}`, { replace: true });
    else goBack(`/routines/${saved.id}`);
  };
  const cancel = async () => {
    if (draft !== original && !(await confirm({ title: 'Throw away your changes?', action: 'Throw away', danger: true }))) return;
    leave();
    goBack('/routines');
  };

  return (
    <Screen
      title={isNew ? 'New routine' : 'Edit routine'}
      heading={<h1 className={styles.bar}>{isNew ? 'New routine' : 'Edit routine'}</h1>}
      footer={
        <div className={styles.footer}>
          <Button full onClick={() => void cancel()}>
            Cancel
          </Button>
          <Button variant="primary" full busy={busy} disabled={draft.items.length === 0} onClick={() => void save()}>
            Save
          </Button>
        </div>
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
              <Button
                size="s"
                onClick={() => {
                  clearDraft(key);
                  setDraft(original);
                  setShowKept(false);
                }}
              >
                Start over
              </Button>
            </>
          }
        >
          Nothing is final until you tap Save.
        </Notice>
      )}
      <TextField label="Name" value={draft.name} placeholder="Upper body" onChange={(name) => change({ name })} />
      <Section title="Days" hint="Optional. The routine shows up on Today on these days.">
        <Chips
          wrap
          label="Days"
          options={weekOrder(weekStartsOn).map((d) => ({ value: d, label: weekdayName(d), name: weekdayName(d, 'long') }))}
          isOn={(d) => draft.weekdays.includes(d)}
          onToggle={(d) =>
            change({ weekdays: draft.weekdays.includes(d) ? draft.weekdays.filter((x) => x !== d) : [...draft.weekdays, d].sort() })
          }
        />
      </Section>
      <Section title="Exercises" hint={draft.items.length > 0 ? 'Tap one to change its sets, reps and rest.' : undefined}>
        {draft.items.length > 0 && (
          <List>
            {draft.items.map((item, i) => {
              const name = exerciseOr(exercises, item.exerciseId).name;
              return (
                <Row
                  key={item.id}
                  title={name}
                  detail={[describeTarget(item), supersetText(draft.items, item.id, exercises)].filter(Boolean).join(' · ')}
                  onClick={() => setEditing(item.id)}
                  trailing={
                    <>
                      <IconButton label={`Move ${name} up`} disabled={i === 0} onClick={() => move(item.id, -1)}>
                        <ArrowUp size={18} aria-hidden />
                      </IconButton>
                      <IconButton label={`Move ${name} down`} disabled={i === draft.items.length - 1} onClick={() => move(item.id, 1)}>
                        <ArrowDown size={18} aria-hidden />
                      </IconButton>
                    </>
                  }
                />
              );
            })}
          </List>
        )}
        <Button full icon={<Plus size={18} aria-hidden />} onClick={() => setPicking('add')}>
          Add exercises
        </Button>
      </Section>
      <TextArea label="Note" value={draft.note} onChange={(note) => change({ note })} rows={2} />

      <ExercisePicker
        open={picking !== null}
        multiple={picking === 'add'}
        already={draft.items.map((i) => i.exerciseId)}
        onClose={() => setPicking(null)}
        onMakeOwn={(chosen, name) => makeOwnExercise(key, chosen, picking === 'add' ? null : picking, name)}
        onPick={(ids) => {
          const fresh = ids.map((id) => newRoutineItem(exerciseOr(exercises, id), goals));
          if (picking === 'add') change({ items: [...draft.items, ...fresh] });
          else change({ items: draft.items.map((i) => (i.id === picking ? { ...(fresh[0] as RoutineItem), superset: i.superset ?? null } : i)) });
        }}
      />
      {open && (
        <ItemSheet
          key={open.id}
          item={open}
          exercise={exerciseOr(exercises, open.exerciseId)}
          usualRest={restSecondsFor(exerciseOr(exercises, open.exerciseId), goals)}
          superset={supersetText(draft.items, open.id, exercises)}
          below={linkable(draft.items, open.id) && exerciseOr(exercises, linkable(draft.items, open.id)?.exerciseId ?? '').name}
          onLink={() => change({ items: partnerOf(draft.items, open.id) ? unlink(draft.items, open.id) : linkWithNext(draft.items, open.id) })}
          onChange={(c) => setItem(open.id, c)}
          onReplace={() => {
            setEditing(null);
            setPicking(open.id);
          }}
          onRemove={() => {
            setEditing(null);
            change({ items: tidySupersets(draft.items.filter((i) => i.id !== open.id)) });
          }}
          onClose={() => {
            // Typed the wrong way round: swap instead of complaining.
            if (open.repMin !== null && open.repMax !== null && open.repMin > open.repMax) {
              setItem(open.id, { repMin: open.repMax, repMax: open.repMin });
            }
            setEditing(null);
          }}
        />
      )}
    </Screen>
  );
}

const RESTS = [0, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300];

function ItemSheet({
  item,
  exercise,
  usualRest,
  superset,
  below,
  onLink,
  onChange,
  onReplace,
  onRemove,
  onClose,
}: {
  item: RoutineItem;
  exercise: Exercise;
  usualRest: number;
  superset: string;
  /** The next exercise, if this one can be linked to it. */
  below: string | null;
  onLink: () => void;
  onChange: (change: Partial<RoutineItem>) => void;
  onReplace: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const settings = useSettings();
  const { effortScale } = settings;
  const timed = exercise.metric === 'time' || exercise.metric === 'cardio';
  const rests = [...new Set([...RESTS, ...(item.restSec === null ? [] : [item.restSec])])].sort((a, b) => a - b);
  return (
    <Sheet
      open
      onClose={onClose}
      title={exercise.name}
      footer={
        <Button variant="primary" size="l" full onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className={styles.sheet}>
        <Stepper label="Sets" value={item.sets} min={1} max={20} onChange={(sets) => onChange({ sets })} />
        {timed ? (
          <NumberField label="Time per set" unit="seconds" whole max={36000} value={item.seconds} onChange={(seconds) => onChange({ seconds })} />
        ) : (
          <div className={styles.two}>
            <NumberField label="Reps from" whole min={1} max={999} value={item.repMin} onChange={(repMin) => onChange({ repMin })} />
            <NumberField label="to" whole min={1} max={999} value={item.repMax} onChange={(repMax) => onChange({ repMax })} />
          </div>
        )}
        <Select
          label={superset ? 'Rest after both' : 'Rest after each set'}
          value={item.restSec === null ? 'usual' : String(item.restSec)}
          onChange={(v) => onChange({ restSec: v === 'usual' ? null : Number(v) })}
          options={[
            { value: 'usual', label: `Usual (${describeRest(usualRest)})` },
            ...rests.map((s) => ({ value: String(s), label: describeRest(s) })),
          ]}
        />
        {(superset || (below && shows(settings, 'setExtras'))) && (
          <div>
            <Button full icon={superset ? <Unlink2 size={18} aria-hidden /> : <Link2 size={18} aria-hidden />} onClick={onLink}>
              {superset ? 'Undo superset' : `Superset with ${below}`}
            </Button>
            <p className={styles.small}>{superset ? `${superset}. One set of each, then rest. The longest rest of the two counts.` : 'One set of each, then rest.'}</p>
          </div>
        )}
        {!timed && (
          <>
            {(item.method !== null || shows(settings, 'setExtras')) && <Select
              label="How to get stronger"
              value={item.method ?? 'goal'}
              onChange={(v) => onChange({ method: v === 'goal' ? null : (v as ProgressionMethod) })}
              options={[
                { value: 'goal', label: 'Follow my goal' },
                { value: 'repRange', label: 'More reps first, then more weight' },
                { value: 'linear', label: 'More weight every time' },
                { value: 'manual', label: 'I decide myself' },
              ]}
            />}
            {(item.targetRpe !== null || shows(settings, 'effort')) && <Select
              label={`Target effort (${effortName(effortScale)})`}
              value={item.targetRpe === null ? 'none' : String(item.targetRpe)}
              onChange={(v) => onChange({ targetRpe: v === 'none' ? null : Number(v) })}
              options={[
                { value: 'none', label: 'None' },
                ...effortChoices(effortScale).map((c) => ({ value: String(c.rpe), label: `${c.label}: ${c.hint}` })),
              ]}
            />}
          </>
        )}
        <TextArea label="Note" value={item.note} onChange={(note) => onChange({ note })} rows={2} />
        <div className={styles.two}>
          <Button icon={<Repeat2 size={18} aria-hidden />} onClick={onReplace}>
            Replace
          </Button>
          <Button variant="danger" icon={<Trash2 size={18} aria-hidden />} onClick={onRemove}>
            Remove
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
