import { Plus } from 'lucide-react';
import { useState } from 'react';
import { deleteInjury, saveInjury } from '@/data/joints';
import { useInjuries, useSettings } from '@/data/stores';
import { dayKey, formatDay } from '@/domain/dates';
import { newId } from '@/domain/ids';
import type { Injury, Side } from '@/domain/types';
import { attempt, Button, Card, DateField, EmptyState, LinkButton, List, Notice, Row, Screen, Segmented, Sheet, TextArea, TextField, toast } from '@/ui';
import styles from './Joints.module.css';

/** What to mind, in the user's own words. No plan needed. */
export function InjuriesScreen() {
  const injuries = useInjuries();
  const { rehabEnabled } = useSettings();
  const [editing, setEditing] = useState<Injury | null>(null);
  const blank = (): Injury => ({ id: newId(), name: '', side: null, sinceDay: null, note: '', updatedAt: 0 });
  return (
    <Screen title="Injuries" back="/body" footer={<Button variant="primary" size="l" full icon={<Plus size={20} aria-hidden />} onClick={() => setEditing(blank())}>Add an injury</Button>}>
      <p>Write down what you’re recovering from and what your physio said. It’s a note for yourself.</p>
      {injuries?.length === 0 && <EmptyState title="Nothing written down" />}
      {injuries && injuries.length > 0 && (
        <List>
          {injuries.map((i) => (
            <Row
              key={i.id}
              title={i.name}
              detail={<><span>{[i.side === null ? '' : i.side === 'left' ? 'Left' : 'Right', i.sinceDay ? `since ${formatDay(i.sinceDay, 'medium')}` : ''].filter(Boolean).join(', ')}</span>{i.note && <span className={styles.text}>{(i.side || i.sinceDay) && '\n'}{i.note}</span>}</>}
              onClick={() => setEditing(i)}
            />
          ))}
        </List>
      )}
      <Notice title="What the app does with this">
        It asks how the joint feels the day after leg training. If you report a problem, it doesn’t suggest going up. It doesn’t work out limits from it: type those in yourself.
      </Notice>
      <Card>
        <p>Did your physio give you limits or numbers?</p>
        <LinkButton to="/impact" full>Jumps and agility</LinkButton>
        <LinkButton to={rehabEnabled ? '/rehab' : '/settings'} full>{rehabEnabled ? 'Weight and rep limits (rehab)' : 'Turn on rehab in Settings'}</LinkButton>
        <p className={styles.quiet}>For a weight you never want to go over in one exercise, open that exercise and fill in “Never more than”.</p>
      </Card>
      {editing && <Editor key={editing.id} injury={editing} isNew={!injuries?.some((i) => i.id === editing.id)} onClose={() => setEditing(null)} />}
    </Screen>
  );
}

function Editor({ injury, isNew, onClose }: { injury: Injury; isNew: boolean; onClose: () => void }) {
  const [d, setD] = useState(injury);
  const change = (c: Partial<Injury>) => setD((old) => ({ ...old, ...c }));
  const save = async () => {
    const ok = await attempt('Couldn’t save that.', async () => (await saveInjury({ ...d, name: d.name.trim(), note: d.note.trim() }), true));
    if (ok) onClose();
  };
  const remove = async () => {
    const undo = await attempt('Couldn’t delete that.', () => deleteInjury(d.id));
    onClose();
    if (undo) toast('Deleted.', { action: { label: 'Undo', run: () => void attempt('Couldn’t bring it back.', undo) } });
  };
  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? 'Add an injury' : 'Change'}
      footer={
        <>
          <Button variant="primary" size="l" full disabled={!d.name.trim()} onClick={() => void save()}>Save</Button>
          {!isNew && <Button variant="danger" full onClick={() => void remove()}>Delete</Button>}
        </>
      }
    >
      <div className={styles.form}>
        <TextField label="What is it?" value={d.name} onChange={(name) => change({ name })} maxLength={80} placeholder="For example: sprained ankle" />
        <div>
          <p className={styles.label}>Side</p>
          <Segmented<Side | 'none'> label="Side" value={d.side ?? 'none'} onChange={(s) => change({ side: s === 'none' ? null : s })} options={[{ value: 'none', label: 'Not one side' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} />
        </div>
        <DateField label="Since (optional)" value={d.sinceDay ?? ''} max={dayKey()} onChange={(day) => change({ sinceDay: day || null })} />
        <TextArea label="What should you mind?" value={d.note} onChange={(note) => change({ note })} maxLength={2000} rows={5} placeholder="What your physio said, what hurts, what to build up slowly" />
      </div>
    </Sheet>
  );
}
