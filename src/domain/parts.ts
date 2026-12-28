import { APP_PARTS, type AppPart, type Settings } from './types';

/** What each switch hides. Data that's already there always stays. */
export const PART_TEXT: Record<AppPart, { name: string; detail: string }> = {
  health: { name: 'Fitbit and health', detail: 'Sleep, HRV, resting heart rate and heart rate in workouts' },
  reports: { name: 'Reports', detail: 'The monthly report and training next to recovery' },
  muscleGoals: { name: 'Goals per single muscle', detail: 'Goals for upper body, core and legs always stay' },
  tape: { name: 'Tape measure and photos', detail: 'Body weight always stays' },
  effort: { name: 'Effort after each set', detail: 'How many reps you had left' },
  easySets: { name: 'Easiest set that still counts', detail: 'A setting for your weekly sets' },
  setExtras: { name: 'More kinds of sets', detail: 'Supersets, drop sets, left and right apart, and how to add weight' },
  ideas: { name: 'Worth training next', detail: 'Ideas for muscles that are behind' },
};

export const shows = (settings: Pick<Settings, 'hidden'>, part: AppPart): boolean => !settings.hidden.includes(part);
export const isSimple = (settings: Pick<Settings, 'hidden'>): boolean => settings.hidden.length === APP_PARTS.length;
export const hiddenWith = (settings: Pick<Settings, 'hidden'>, part: AppPart, show: boolean): AppPart[] =>
  APP_PARTS.filter((p) => (p === part ? !show : settings.hidden.includes(p)));
