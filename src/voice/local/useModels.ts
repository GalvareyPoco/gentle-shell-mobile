import { useCallback, useEffect, useSyncExternalStore } from 'react';

import type { ModelsSnapshot } from '../models/store';
import type { LocalVoice } from './app';

export function useModels(voice: LocalVoice | null): ModelsSnapshot | null {
  const subscribe = useCallback((listener: () => void) => voice?.store.subscribe(listener) ?? (() => undefined), [voice]);
  const read = () => voice?.store.get() ?? null;
  useEffect(() => {
    void voice?.store.resolveSelected();
  }, [voice]);
  return useSyncExternalStore(subscribe, read, read);
}
