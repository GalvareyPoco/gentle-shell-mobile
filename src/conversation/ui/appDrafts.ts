import { AppState } from 'react-native';

import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import { DraftStore } from '../drafts';
import type { PickedImage } from './images';

let store: DraftStore<PickedImage> | null = null;

export function appStorage(): KeyValueStorage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const AsyncStorage = (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage')).default;
    return {
      getItem: (key) => AsyncStorage.getItem(key),
      setItem: (key, value) => AsyncStorage.setItem(key, value),
    };
  } catch {
    return new MemoryStorage();
  }
}

export function appDrafts(): DraftStore<PickedImage> {
  if (store) return store;
  const drafts = new DraftStore<PickedImage>({ storage: appStorage() });
  store = drafts;
  void drafts.load();
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') void drafts.flush();
  });
  return drafts;
}
