import type { SettingsPageId } from '../screens/settingsPages';

export type ScreenRoute =
  | { name: 'Terminals'; machineId: string; cwd?: string }
  | { name: 'Terminal'; machineId: string; terminal?: string; cwd?: string }
  | { name: 'Files'; machineId: string; path?: string }
  | { name: 'File'; machineId: string; path: string; line?: number }
  | { name: 'Git'; machineId: string; cwd?: string }
  | { name: 'Bots'; machineId: string }
  | { name: 'Bot'; machineId: string; botId: string }
  | { name: 'Memory'; machineId: string; cwd?: string }
  | { name: 'SettingsPage'; page: SettingsPageId }
  | { name: 'ScanMachine' }
  | { name: 'Profiles'; machineId?: string; sessionId?: string }
  | { name: 'Providers'; machineId?: string; provider?: string };

export type OpenScreen = (route: ScreenRoute) => void;
