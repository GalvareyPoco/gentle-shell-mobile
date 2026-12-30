import { useCallback, useRef, type ComponentRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

const LANDS_MS = 800;

export function useLanding(reduced: boolean) {
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolled = useRef(0);
  const going = useRef<{ y: number; until: number } | null>(null);
  const goTo = useCallback(
    (y: number) => {
      scrolled.current = y;
      going.current = { y, until: Date.now() + LANDS_MS };
      page.current?.scrollTo?.({ y, animated: !reduced });
    },
    [reduced],
  );
  const resized = useCallback(() => {
    const to = going.current;
    if (!to || Date.now() > to.until) return;
    scrolled.current = to.y;
    page.current?.scrollTo?.({ y: to.y, animated: false });
  }, []);
  const taken = useCallback(() => {
    going.current = null;
  }, []);
  const rests = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolled.current = event.nativeEvent.contentOffset.y;
  }, []);
  const keepIn = useCallback((most: number) => {
    scrolled.current = Math.min(scrolled.current, most);
  }, []);
  return { page, scrolled, goTo, resized, taken, rests, keepIn };
}
