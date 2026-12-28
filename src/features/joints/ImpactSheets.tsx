import { useState } from 'react';
import { deleteImpactLog, deleteImpactPlan, saveImpactLog, saveImpactPlan } from '@/data/joints';
import { useImpactLogs, useImpactPlans, useSettings } from '@/data/stores';
import { dayKey } from '@/domain/dates';
import { defaultUnit, IMPACT_NAMES, impactWeek } from '@/domain/impact';
import { newId } from '@/domain/ids';
import type { ImpactKind, ImpactLog, ImpactPlan, ImpactUnit, Side } from '@/domain/types';
import { attempt, Button, confirm, DateField, Notice, NumberField, Segmented, Sheet, TextField, toast } from '@/ui';
import styles from './Joints.module.css';
import { useProblem } from './problem';

const EXAMPLE: Record<ImpactKind, string> = { jump: 'Two-leg landing', sprint: 'Straight sprint', turn: 'Turn on the outside leg' };

/** Write down jumps, sprints or turns. Warns before saving when it's over the physio's plan. */
export function LogSheet({ known, kind: first, workoutId = null, onClose }: { known?: ImpactLog; kind?: ImpactKind; workoutId?: string | null; onClose: () => void }) {
  const logs = useImpactLogs() ?? [];
  const plans = useImpactPlans() ?? [];
  const { weekStartsOn } = useSettings();
  const problem = useProblem();
  const lastOf = (k: ImpactKind) => logs.filter((l) => l.kind === k).at(-1);
  const fresh = (kind: ImpactKind): ImpactLog => {
    const last = lastOf(kind);
    return {
      id: newId(), kind, name: last?.name ?? '', day: dayKey(), workoutId, sets: last?.sets ?? 3, count: last?.count ?? null,
      meters: last?.meters ?? null, seconds: last?.seconds ?? null, side: null, note: '', at: Date.now(), updatedAt: 0,
    };
  };
  const [d, setD] = useState<ImpactLog>(() => known ?? fresh(first ?? 'jump'));
  const [busy, setBusy] = useState(false);
  const change = (c: Partial<ImpactLog>) => setD((old) => ({ ...old, ...c }));
  const sprint = d.kind === 'sprint';
  const ready = d.sets > 0 && (sprint ? (d.meters ?? 0) > 0 || (d.seconds ?? 0) > 0 : (d.count ?? 0) > 0);
  const plan = plans.find((p) => p.id === d.kind) ?? null;
  const clean: ImpactLog = { ...d, name: d.name.trim() || EXAMPLE[d.kind], note: d.note.trim(), ...(sprint ? { count: null } : { meters: null, seconds: null }) };
  const week = ready ? impactWeek([...logs.filter((l) => l.id !== d.id), clean], d.kind, plan, d.day, weekStartsOn, problem?.text ?? null) : null;

  const save = async () => {
    setBusy(true);
    const ok = await attempt('Couldn’t save that.', async () => (await saveImpactLog(clean), true));
    setBusy(false);
    if (ok) onClose();
  };
  const remove = async () => {
    const undo = await attempt('Couldn’t delete that.', () => deleteImpactLog(d.id));
    onClose();
    if (undo) toast('Deleted.', { action: { label: 'Undo', run: () => void attempt('Couldn’t bring it back.', undo) } });
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={known ? 'Change' : 'Log jumps or agility'}
      footer={
        <>
          <Button variant="primary" size="l" full busy={busy} disabled={!ready} onClick={() => void save()}>{week && week.warnings.length > 0 ? 'Save anyway' : 'Save'}</Button>
          {known && <Button variant="danger" full onClick={() => void remove()}>Delete</Button>}
        </>
      }
    >
      <div className={styles.form}>
        {!known && (
          <Segmented<ImpactKind> label="What did you do?" value={d.kind} onChange={(k) => setD({ ...fresh(k), day: d.day })} options={(['jump', 'sprint', 'turn'] as const).map((k) => ({ value: k, label: IMPACT_NAMES[k] }))} />
        )}
        <TextField label="Name" value={d.name} placeholder={EXAMPLE[d.kind]} onChange={(name) => change({ name })} maxLength={60} />
        {sprint ? (
          <>
            <NumberField label="How many?" whole min={1} max={99} value={d.sets} onChange={(n) => change({ sets: n ?? 0 })} />
            <div className={styles.pair}>
              <NumberField label="Distance each" unit="m" min={0} max={9999} value={d.meters} onChange={(meters) => change({ meters })} />
              <NumberField label="Or time each" unit="s" min={0} max={9999} value={d.seconds} onChange={(seconds) => change({ seconds })} />
            </div>
          </>
        ) : (
          <div className={styles.pair}>
            <NumberField label="Sets" whole min={1} max={99} value={d.sets} onChange={(n) => change({ sets: n ?? 0 })} />
            <NumberField label={d.kind === 'turn' ? 'Turns per set' : 'Jumps per set'} whole min={0} max={999} value={d.count} onChange={(count) => change({ count })} />
          </div>
        )}
        {d.kind !== 'sprint' && (
          <div>
            <p className={styles.label}>Which side?</p>
            <Segmented<Side | 'both'> label="Which side?" value={d.side ?? 'both'} onChange={(s) => change({ side: s === 'both' ? null : s })} options={[{ value: 'both', label: d.kind === 'turn' ? 'Each side' : 'Both legs' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
          </div>
        )}
        {week?.warnings.map((w) => <Notice key={w} tone="stop" title="More than your physio’s plan">{w} Ask your physio before you do more.</Notice>)}
        {ready && plan?.unit === 'meters' && d.meters === null && sprint && <Notice tone="caution">Your physio’s plan counts metres, so fill in the distance to have it counted.</Notice>}
        {ready && plan?.unit === 'seconds' && d.seconds === null && sprint && <Notice tone="caution">Your physio’s plan counts seconds, so fill in the time to have it counted.</Notice>}
        <DateField label="Day" value={d.day} max={dayKey()} onChange={(day) => day && change({ day })} />
        <TextField label="Note (optional)" value={d.note} onChange={(note) => change({ note })} maxLength={200} />
      </div>
    </Sheet>
  );
}

/** What the physio said about building up. Everything starts empty on purpose. */
export function PlanSheet({ kind, known, onClose }: { kind: ImpactKind; known: ImpactPlan | null; onClose: () => void }) {
  const [unit, setUnit] = useState<ImpactUnit>(known?.unit ?? defaultUnit(kind));
  const [startAmount, setStart] = useState<number | null>(known?.startAmount ?? null);
  const [startDay, setDay] = useState(known?.startDay ?? dayKey());
  const [times, setTimes] = useState<number | null>(known?.timesPerWeek ?? null);
  const [increase, setIncrease] = useState<number | null>(known?.increasePct ?? null);
  const [note, setNote] = useState(known?.note ?? '');
  const looser =
    known !== null &&
    ((startAmount ?? 0) > known.startAmount ||
      (known.timesPerWeek !== null && (times === null || times > known.timesPerWeek)) ||
      (increase ?? 0) > (known.increasePct ?? 0) ||
      unit !== known.unit);
  const save = async () => {
    if (startAmount === null) return;
    if (looser && !(await confirm({ title: 'Did your physio agree?', body: 'This allows more than before.', action: 'Yes, they agreed', cancel: 'No, leave it' }))) return;
    const ok = await attempt('Couldn’t save that.', async () => (await saveImpactPlan({ id: kind, unit, startAmount, startDay, timesPerWeek: times, increasePct: increase, note: note.trim(), updatedAt: 0 }), true));
    if (ok) onClose();
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Delete these numbers?', body: 'The app then no longer warns you when you do too much.', action: 'Delete', danger: true }))) return;
    await attempt('Couldn’t delete that.', () => deleteImpactPlan(kind));
    onClose();
  };
  const what = unit === 'meters' ? 'm' : unit === 'seconds' ? 's' : kind === 'turn' ? 'turns' : 'jumps';
  return (
    <Sheet
      open
      onClose={onClose}
      title={`${IMPACT_NAMES[kind]}: your physio’s numbers`}
      footer={
        <>
          <Button variant="primary" size="l" full disabled={startAmount === null || startAmount <= 0} onClick={() => void save()}>Save</Button>
          {known && <Button variant="danger" full onClick={() => void remove()}>Delete</Button>}
        </>
      }
    >
      <div className={styles.form}>
        <p>Only fill in what your physio told you. The app doesn’t suggest numbers itself.</p>
        {kind === 'sprint' && <Segmented<ImpactUnit> label="Count in" value={unit} onChange={setUnit} options={[{ value: 'meters', label: 'Metres' }, { value: 'seconds', label: 'Seconds' }]} />}
        <NumberField label={kind === 'turn' ? 'Per side in the first week' : 'In total in the first week'} unit={what} whole min={1} max={99999} value={startAmount} onChange={setStart} />
        <DateField label="First week starts" value={startDay} onChange={(d) => d && setDay(d)} />
        <NumberField label="Days per week, at most" whole min={1} max={7} value={times} onChange={setTimes} />
        <NumberField label="More each week, at most" unit="%" min={0} max={100} value={increase} onChange={setIncrease} hint="Empty means it stays the same. It counts from what you really did, not from weeks you missed." />
        <TextField label="Note (optional)" value={note} onChange={setNote} maxLength={300} />
      </div>
    </Sheet>
  );
}
