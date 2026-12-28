import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { loadUpdateModule } from '../../modules/gentle-update';
import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { getTransport, isDemoTransport } from '../relay';
import { readAppBuild } from './appBuild';
import { AppUpdates, type AppUpdateView } from './appUpdates';
import { phoneStream } from './latest';

let app: AppUpdates | null = null;

function appStorage(): KeyValueStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    return new MemoryStorage();
  }
}

export function appUpdates(): AppUpdates {
  app ??= new AppUpdates({
    build: readAppBuild(loadUpdateModule(), Platform.OS, isDemoTransport(getTransport())),
    storage: appStorage(),
    fetcher: phoneStream,
  });
  return app;
}

export function setAppUpdates(updates: AppUpdates | null): void {
  app = updates;
}

export function useAppUpdate(updates: AppUpdates): AppUpdateView {
  return useSyncExternalStore(updates.subscribe, updates.view, updates.view);
}
