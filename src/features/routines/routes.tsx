import type { RouteDefinition } from '@/app/router';
import { ProgramScreen, ProgramsScreen } from './Programs';
import { RoutineEditor } from './RoutineEditor';
import { RoutineScreen } from './RoutineScreen';
import { RotationScreen } from './RotationScreen';
import { RoutinesScreen } from './RoutinesScreen';

export const routineRoutes: RouteDefinition[] = [
  { pattern: '/routines', screen: () => <RoutinesScreen /> },
  { pattern: '/routines/new', screen: () => <RoutineEditor id={null} />, bare: true },
  { pattern: '/routines/rotation', screen: () => <RotationScreen /> },
  { pattern: '/routines/:id', screen: ({ id = '' }) => <RoutineScreen id={id} /> },
  { pattern: '/routines/:id/edit', screen: ({ id = '' }) => <RoutineEditor id={id} />, bare: true },
  { pattern: '/programs', screen: () => <ProgramsScreen /> },
  { pattern: '/programs/:id', screen: ({ id = '' }) => <ProgramScreen id={id} /> },
];
