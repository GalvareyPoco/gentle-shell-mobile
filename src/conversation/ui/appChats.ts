import { AppState } from 'react-native';

import { MemoryStorage, type KeyValueStorage } from '../../machines/store';
import { ChatWorks } from '../chatWork';
import type { PickedImage } from './images';

let app: ChatWorks<PickedImage> | null = null;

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

export function appChats(): ChatWorks<PickedImage> {
  if (app) return app;
  const chats = new ChatWorks<PickedImage>({ storage: appStorage() });
  app = chats;
  void chats.load();
  AppState.addEventListener('change', (state) => {
    if (state !== 'active') void chats.flush();
  });
  return chats;
}
