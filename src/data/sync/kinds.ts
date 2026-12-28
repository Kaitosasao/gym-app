import type { TableName } from '../db';

/**
 * What syncs, in groups the user can switch on. Training always does. The other
 * groups are more private, so each is off until the user turns it on.
 */

export const SHARE_GROUPS = ['photos', 'body', 'health', 'rehab'] as const;
export type ShareGroup = (typeof SHARE_GROUPS)[number];
export type Share = Record<ShareGroup, boolean>;
export const NOTHING_SHARED: Share = { photos: false, body: false, health: false, rehab: false };

export type Kind = Exclude<TableName, 'photoData' | 'suggestionLog'>;

/** In the order they're sent: what others point to comes first. */
export const KIND_GROUP: Record<Kind, 'training' | ShareGroup> = {
  settings: 'training',
  exercises: 'training',
  exercisePrefs: 'training',
  goals: 'training',
  routines: 'training',
  workouts: 'training',
  impactLogs: 'training',
  measurements: 'body',
  photos: 'photos',
  healthDays: 'health',
  workoutHearts: 'health',
  rehabPlans: 'rehab',
  rehabLimits: 'rehab',
  checkIns: 'rehab',
  rehabFlags: 'rehab',
  milestones: 'rehab',
  reviews: 'rehab',
  audit: 'rehab',
  injuries: 'rehab',
  dayChecks: 'rehab',
  impactPlans: 'rehab',
};

export const KINDS = Object.keys(KIND_GROUP) as Kind[];
export const kindsFor = (share: Share): Kind[] => KINDS.filter((k) => KIND_GROUP[k] === 'training' || share[KIND_GROUP[k] as ShareGroup]);

/** Records that carry a version number, see LimitRecord. */
export const VERSIONED: ReadonlySet<Kind> = new Set(['rehabPlans', 'rehabLimits']);
