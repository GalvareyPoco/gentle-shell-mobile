import { useLayoutEffect, useMemo, useRef } from 'react';

const SERIES_MS = 500;
const LIFT_MS = 100;

interface Touch {
  on: string;
  first: boolean;
  ended: number | null;
}

export type Pressed = 'yes' | 'again' | 'changed';

export function usePress(on: string) {
  const drawn = useRef<{ on: string | null; at: number }>({ on: null, at: 0 });
  const touch = useRef<Touch | null>(null);
  const last = useRef(0);
  useLayoutEffect(() => {
    if (drawn.current.on !== on) drawn.current = { on, at: Date.now() };
  }, [on]);
  return useMemo(
    () => ({
      down() {
        const now = Date.now();
        touch.current = { on: drawn.current.on ?? '', first: now - last.current >= SERIES_MS && now - drawn.current.at >= SERIES_MS, ended: null };
        last.current = now;
      },
      up() {
        if (touch.current) touch.current.ended = Date.now();
      },
      cancel() {
        touch.current = null;
      },
      take(): Pressed {
        const began = touch.current;
        touch.current = null;
        if (!began || (began.ended !== null && Date.now() - began.ended > LIFT_MS)) return 'yes';
        if (!began.first) return 'again';
        return began.on === drawn.current.on ? 'yes' : 'changed';
      },
    }),
    [],
  );
}
