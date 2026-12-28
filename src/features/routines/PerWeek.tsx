import { updateSettings } from '@/data/settings';
import { useSettings } from '@/data/stores';
import { attempt, Select } from '@/ui';

/** How often the user wants to train. Used on Today and to work out weekly sets. */
export function PerWeekSelect() {
  const { workoutsPerWeek } = useSettings();
  return (
    <Select
      label="Workouts per week"
      value={workoutsPerWeek === null ? '' : String(workoutsPerWeek)}
      onChange={(v) => void attempt('Couldn’t save that.', () => updateSettings({ workoutsPerWeek: v === '' ? null : Number(v) }))}
      options={[{ value: '', label: 'As planned in my routines' }, ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))]}
    />
  );
}
