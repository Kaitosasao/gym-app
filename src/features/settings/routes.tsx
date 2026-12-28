import type { RouteDefinition } from '@/app/router';
import { AboutScreen } from './AboutScreen';
import { BackupScreen } from './BackupScreen';
import { ImportScreen } from './ImportScreen';
import { syncAvailable } from '@/data/sync/account';
import { SettingsScreen } from './SettingsScreen';
import { SyncScreen } from './SyncScreen';

export const settingsRoutes: RouteDefinition[] = [
  { pattern: '/settings', screen: () => <SettingsScreen /> },
  { pattern: '/settings/backup', screen: () => <BackupScreen /> },
  { pattern: '/settings/import', screen: () => <ImportScreen /> },
  ...(syncAvailable ? [{ pattern: '/settings/sync', screen: () => <SyncScreen /> }] : []),
  { pattern: '/settings/about', screen: () => <AboutScreen /> },
];
