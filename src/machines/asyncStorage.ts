import AsyncStorage from '@react-native-async-storage/async-storage';

import type { KeyValueStorage } from './store';

export const appStorage: KeyValueStorage = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
};
