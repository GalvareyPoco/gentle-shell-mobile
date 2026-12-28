import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';

import { systemClock, type Clock, type TimerHandle } from '../relay/clock';

export const IDLE_MS = 120_000;

export function useIdleRest(clock: Clock = systemClock): { idle: boolean; touched(): void } {
  const [idle, setIdle] = useState(false);
  const last = useRef(clock.now());
  const timer = useRef<TimerHandle | null>(null);
  const check = useCallback(
    function check() {
      const left = last.current + IDLE_MS - clock.now();
      if (left > 0) timer.current = clock.setTimeout(check, left);
      else {
        timer.current = null;
        setIdle(true);
      }
    },
    [clock],
  );
  const touched = useCallback(() => {
    last.current = clock.now();
    setIdle(false);
    if (timer.current === null) timer.current = clock.setTimeout(check, IDLE_MS);
  }, [check, clock]);
  useEffect(() => {
    timer.current = clock.setTimeout(check, IDLE_MS);
    const keys = Keyboard.addListener('keyboardDidShow', touched);
    return () => {
      if (timer.current !== null) clock.clearTimeout(timer.current);
      timer.current = null;
      keys?.remove();
    };
  }, [check, touched, clock]);
  return { idle, touched };
}
