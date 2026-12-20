import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

import { cover } from './covers';

export function useBackClose(onClose: () => void, active = true): void {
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
    const uncover = cover();
    return () => {
      sub.remove();
      uncover();
    };
  }, [active]);
}
