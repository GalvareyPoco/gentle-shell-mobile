import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { loadUpdateModule } from '../../modules/gentle-update';
import { appChats } from '../conversation/ui/appChats';
import { MemoryStorage, type KeyValueStorage } from '../machines/store';
import { getTransport, isDemoTransport } from '../relay';
import { appLocalVoice } from '../voice/local/app';
import { readAppBuild } from './appBuild';
import { AppUpdates, type AppUpdateView } from './appUpdates';
import { AppInstaller, type InstallStep } from './installer';
import { phoneStream } from './latest';
import type { AppRelease } from './appRelease';

let app: AppUpdates | null = null;

function appStorage(): KeyValueStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
  } catch {
    return new MemoryStorage();
  }
}

const workUnderWay = {
  flush: () => appChats().flush(),
  dictating: () => appLocalVoice()?.dictations.inUse() ?? false,
  sending: () => appChats().sending,
};

function phoneUpdates(): AppUpdates {
  const native = loadUpdateModule();
  const build = readAppBuild(native, Platform.OS, isDemoTransport(getTransport()));
  const storage = appStorage();
  const installer = native && build?.release ? new AppInstaller({ native, storage, work: workUnderWay }) : undefined;
  return new AppUpdates({ build, storage, fetcher: phoneStream, installer });
}

export function appUpdates(): AppUpdates {
  app ??= phoneUpdates();
  return app;
}

export function setAppUpdates(updates: AppUpdates | null): void {
  app = updates;
}

export function useAppUpdate(updates: AppUpdates): AppUpdateView {
  return useSyncExternalStore(updates.subscribe, updates.view, updates.view);
}

const nothing = () => undefined;
const NOT_STARTED: InstallStep = { kind: 'none' };

export function useInstallStep({ installer }: AppUpdates, release: AppRelease): InstallStep {
  const step = () => installer?.stepOf(release) ?? NOT_STARTED;
  return useSyncExternalStore(installer?.subscribe ?? (() => nothing), step, step);
}
