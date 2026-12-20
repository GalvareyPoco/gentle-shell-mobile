import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, TextInput, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';

import { useKeyboardLift } from './keyboard';

const MARGIN = 16;

/**
 * The scroll offset that shows a field (`top`, `height` in the content) inside the visible
 * `viewport` with `margin` around it, or null when it already shows.
 */
export function revealOffset({ offset, viewport, top, height, margin }: { offset: number; viewport: number; top: number; height: number; margin: number }): number | null {
  if (!(viewport > 0)) return null;
  const start = Math.max(0, top - margin);
  const end = top + height + margin;
  if (end - start > viewport) return start === offset ? null : start;
  if (end > offset + viewport) return Math.max(0, end - viewport);
  if (start < offset) return start;
  return null;
}

type Measured = { measureLayout?(relativeTo: unknown, onSuccess: (x: number, y: number, width: number, height: number) => void, onFail?: () => void): void };

export function FormScrollView({ children, onLayout, onScroll, scrollEventThrottle, ...rest }: ScrollViewProps) {
  const { lift: overlap, up, ref, onLayout: measure } = useKeyboardLift<ComponentRef<typeof ScrollView>>();
  const offset = useRef(0);
  const [height, setHeight] = useState(0);
  const layout = useCallback(
    (event: LayoutChangeEvent) => {
      setHeight(event.nativeEvent.layout.height);
      measure();
      onLayout?.(event);
    },
    [measure, onLayout],
  );
  const scrolled = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      offset.current = event.nativeEvent.contentOffset.y;
      onScroll?.(event);
    },
    [onScroll],
  );
  useEffect(() => {
    if (!up) return;
    const scroll = ref.current;
    const field = TextInput.State.currentlyFocusedInput() as Measured | null;
    const inner = scroll?.getInnerViewRef?.();
    if (!scroll || !field?.measureLayout || !inner) return;
    // Fails (and does nothing) for a field outside this form.
    field.measureLayout(
      inner,
      (_x, y, _width, fieldHeight) => {
        const target = revealOffset({ offset: offset.current, viewport: height - overlap, top: y, height: fieldHeight, margin: MARGIN });
        if (target != null) scroll.scrollTo({ y: target, animated: true });
      },
      () => undefined,
    );
  }, [up, overlap, height, ref]);
  return (
    <ScrollView ref={ref} onLayout={layout} onScroll={scrolled} scrollEventThrottle={scrollEventThrottle ?? 16} {...rest}>
      {children}
      {overlap > 0 ? <View testID="keyboard-room" style={{ height: overlap }} /> : null}
    </ScrollView>
  );
}
