import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import { cover } from './covers';

export function useBackFolds(onClose: () => void, active = true): void {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close.current();
      return true;
    });
    return () => sub.remove();
  }, [active]);
}

export function useBackClose(onClose: () => void, active = true): void {
  useBackFolds(onClose, active);
  useEffect(() => (active ? cover() : undefined), [active]);
}
