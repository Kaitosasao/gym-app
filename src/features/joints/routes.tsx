import type { RouteDefinition } from '@/app/router';
import { DayCheckScreen } from './DayCheck';
import { ImpactScreen } from './ImpactScreen';
import { InjuriesScreen } from './InjuriesScreen';

export const jointRoutes: RouteDefinition[] = [
  { pattern: '/impact', screen: () => <ImpactScreen /> },
  { pattern: '/check', screen: () => <DayCheckScreen /> },
  { pattern: '/injuries', screen: () => <InjuriesScreen /> },
];
