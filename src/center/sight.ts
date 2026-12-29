import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';

import { useLanding } from './landing';
import type { Sight } from './live/ways';
import type { Spot } from './phone/mapLayout';

const LOOKS_MS = 100;
const ALL: Sight = { top: -Infinity, bottom: Infinity };

export function useSight(reduced: boolean) {
  const { page, scrolled, goTo, resized, taken, rests, keepIn } = useLanding(reduced);
  const [seenAt, setSeenAt] = useState(ALL);
  const mapTop = useRef(0);
  const viewport = useRef(0);
  const content = useRef<number | null>(null);
  const settling = useRef<ReturnType<typeof setTimeout>>(undefined);

  const look = useCallback((): Sight => {
    if (!viewport.current) return ALL;
    const top = scrolled.current - mapTop.current;
    return { top, bottom: top + viewport.current };
  }, [scrolled]);
  const settle = useCallback(() => {
    if (content.current !== null) keepIn(Math.max(0, content.current - viewport.current));
    const { top, bottom } = look();
    setSeenAt((was) => (was.top === top && was.bottom === bottom ? was : { top, bottom }));
  }, [look, keepIn]);
  useEffect(() => () => clearTimeout(settling.current), []);
  const rested: typeof rests = (event) => {
    rests(event);
    settle();
  };
  const show = useCallback(
    (spot: Pick<Spot, 'top' | 'height'>, over: number) => {
      const top = mapTop.current + spot.top;
      if (top >= scrolled.current && top + spot.height <= scrolled.current + viewport.current) return;
      goTo(Math.max(0, top - over));
      settle();
    },
    [goTo, scrolled, settle],
  );

  return {
    seenAt,
    look,
    show,
    scroll: {
      scrollViewRef: page,
      onLayout: (event: LayoutChangeEvent) => {
        viewport.current = event.nativeEvent.layout.height;
        settle();
      },
      onContentSizeChange: (_: number, height: number) => {
        content.current = height;
        resized();
        clearTimeout(settling.current);
        settling.current = setTimeout(settle, LOOKS_MS);
      },
      onScroll: rests,
      scrollEventThrottle: LOOKS_MS,
      onScrollBeginDrag: taken,
      onScrollEndDrag: rested,
      onMomentumScrollEnd: rested,
    },
    map: {
      onLayout: (event: LayoutChangeEvent) => {
        mapTop.current = event.nativeEvent.layout.y;
        settle();
      },
    },
  };
}
