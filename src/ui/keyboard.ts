// Neither iOS nor Android resizes the window for the soft keyboard here, so boxes lift themselves
// by how far they reach below its top.

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, Keyboard, LayoutAnimation, useWindowDimensions, type AppStateStatus, type View, type KeyboardEvent, type KeyboardEventName, type KeyboardMetrics, type ViewStyle } from 'react-native';
import { useAnimatedKeyboard, useAnimatedStyle } from 'react-native-reanimated';

export type LiftShape = { padding: number } | { ride: { edge: number; room: number; share: number } };

interface Measured<T> {
  /** Put on the box to measure (its frame must not depend on the lift). */
  ref: RefObject<T | null>;
  onLayout(): void;
}

export interface KeyboardLift<T> extends Measured<T> {
  lift: number;
  up: boolean;
}

export type LiftStyle = ReturnType<typeof useAnimatedStyle> | readonly [ReturnType<typeof useAnimatedStyle>, ViewStyle];

export interface AnimatedKeyboardLift<T> extends Measured<T> {
  style: LiftStyle;
}

/** How much of a box (`ref`, `onLayout`) the soft keyboard covers right now. */
export function useKeyboardLift<T = ComponentRef<typeof View>>(): KeyboardLift<T>;
export function useKeyboardLift<T = ComponentRef<typeof View>>(options: { animate: LiftShape }): AnimatedKeyboardLift<T>;
export function useKeyboardLift<T = ComponentRef<typeof View>>(options?: { animate: LiftShape }): KeyboardLift<T> | AnimatedKeyboardLift<T> {
  const measured = useMeasuredLift<T>();
  if (!options) return { lift: measured.overlap, up: measured.top != null, ref: measured.ref, onLayout: measured.onLayout };
  // Fixed per component (see above), so the hooks run in the same order on every render.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const style = useAnimatedLift(measured, options.animate);
  return { style, ref: measured.ref, onLayout: measured.onLayout };
}

interface Box {
  y: number;
  height: number;
}

function keyboardTop(metrics: KeyboardMetrics | null | undefined): number | null {
  if (!metrics || !(metrics.height > 0) || !(metrics.width > 0)) return null;
  return metrics.screenY;
}

function overlapOf(box: Box, top: number | null): number {
  if (top == null) return 0;
  return Math.max(0, Math.round(box.y + box.height - top));
}

const MOVES: KeyboardEventName[] = ['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidShow', 'keyboardDidChangeFrame'];
const HIDES: KeyboardEventName[] = ['keyboardWillHide', 'keyboardDidHide'];
const MIN_RIDE = 160;

function keyboardTopNow(): number | null {
  return Keyboard.isVisible() ? keyboardTop(Keyboard.metrics()) : null;
}

function watchForeground(onChange: (active: boolean) => void): () => void {
  let was: boolean | null = null;
  const sub = AppState.addEventListener?.('change', (state: AppStateStatus) => {
    const active = state === 'active';
    if (active === was) return;
    was = active;
    onChange(active);
  });
  return () => sub?.remove();
}

interface MeasuredLift<T> extends Measured<T> {
  overlap: number;
  top: number | null;
  below: number;
}

function useMeasuredLift<T>(): MeasuredLift<T> {
  const ref = useRef<T | null>(null);
  const [top, setTopState] = useState<number | null>(keyboardTopNow);
  const current = useRef(top);
  const [box, setBox] = useState<Box | null>(null);
  const measure = useCallback(() => {
    (ref.current as { measureInWindow?(callback: (x: number, y: number, width: number, height: number) => void): void } | null)?.measureInWindow?.((_x, y, _width, height) => {
      if (!Number.isFinite(y) || !(height > 0)) return;
      setBox((was) => (was && was.y === y && was.height === height ? was : { y, height }));
    });
  }, []);
  useEffect(() => {
    const animate = (event: KeyboardEvent | undefined) => {
      // iOS: move with the keyboard, as KeyboardAvoidingView does.
      if (event && event.duration > 0) LayoutAnimation.configureNext({ duration: event.duration, update: { duration: event.duration, type: LayoutAnimation.Types.keyboard } });
    };
    const setTop = (next: number | null, event: KeyboardEvent | undefined) => {
      if (current.current === next) return;
      current.current = next;
      animate(event);
      setTopState(next);
    };
    const subs = [
      ...MOVES.map((name) =>
        Keyboard.addListener(name, (event: KeyboardEvent) => {
          setTop(keyboardTop(event?.endCoordinates), event);
          measure();
        }),
      ),
      ...HIDES.map((name) => Keyboard.addListener(name, (event: KeyboardEvent) => setTop(null, event))),
    ];
    // Away: forget the frame (no hide arrives while in the background). Back: only a keyboard really up lifts.
    const stop = watchForeground((active) => {
      setTop(active ? keyboardTopNow() : null, undefined);
      if (active) measure();
    });
    return () => {
      subs.forEach((sub) => sub.remove());
      stop();
    };
  }, [measure]);
  const window = useWindowDimensions();
  const overlap = overlapOf(box ?? { y: 0, height: window.height }, top);
  const below = box ? Math.max(0, Math.round(window.height - (box.y + box.height))) : 0;
  return { overlap, top, below, ref, onLayout: measure };
}

/**
 * Reanimated's frame is not trusted while the app is away, nor after a return with the keyboard
 * down, until a keyboard shows again (the frame may still hold the old height).
 */
function useFrameTrusted(): boolean {
  const [live, setLive] = useState(true);
  useEffect(() => {
    // Back from the background and no keyboard shown since.
    let resumed = false;
    const shows = MOVES.map((name) =>
      Keyboard.addListener(name, (event: KeyboardEvent) => {
        if (keyboardTop(event?.endCoordinates) == null) return;
        resumed = false;
        setLive(true);
      }),
    );
    const hides = HIDES.map((name) =>
      Keyboard.addListener(name, () => {
        if (resumed) setLive(false);
      }),
    );
    const stop = watchForeground((active) => {
      resumed = active;
      setLive(active && Keyboard.isVisible());
    });
    return () => {
      [...shows, ...hides].forEach((sub) => sub.remove());
      stop();
    };
  }, []);
  return live;
}

/** A lift as `shape` wants it (`rides`: the ride's numbers in `edge`, `room`, `share`; else the `padding` floor). */
function shaped(lift: number, height: number, rides: boolean, padding: number, edge: number, room: number, share: number) {
  'worklet';
  if (rides) return { bottom: edge + lift, maxHeight: Math.max(MIN_RIDE, Math.min(height * share, height - lift - room - edge)) };
  return { paddingBottom: Math.max(padding, lift) };
}

/**
 * Reanimated's frame while trusted and reporting a keyboard, else the measured overlap; shaped by
 * `shape`.
 */
function useAnimatedLift<T>({ overlap, below }: MeasuredLift<T>, shape: LiftShape): LiftStyle {
  const keyboard = useAnimatedKeyboard();
  const trusted = useFrameTrusted();
  const { height } = useWindowDimensions();
  const ride = 'ride' in shape ? shape.ride : null;
  const padding = 'padding' in shape ? shape.padding : 0;
  const edge = ride?.edge ?? 0;
  const room = ride?.room ?? 0;
  const share = ride?.share ?? 0;
  const rides = ride != null;
  const following = useAnimatedStyle(() => {
    const frame = trusted ? keyboard.height.value : 0;
    return shaped(frame > 0 ? Math.max(0, frame - below) : overlap, height, rides, padding, edge, room, share);
  }, [trusted, overlap, below, height, rides, padding, edge, room, share]);
  const resting = useMemo(() => shaped(overlap, height, rides, padding, edge, room, share), [overlap, height, rides, padding, edge, room, share]);
  return useMemo(() => (trusted ? following : [following, resting]), [trusted, following, resting]);
}
