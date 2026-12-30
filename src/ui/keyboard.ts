import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, Keyboard, LayoutAnimation, useWindowDimensions, type AppStateStatus, type View, type KeyboardEvent, type KeyboardEventName, type KeyboardMetrics, type ViewStyle } from 'react-native';
import { KeyboardState, makeMutable, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';

export type LiftShape = { padding: number } | { ride: { edge: number; room: number; share: number } };

interface Measured<T> {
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

export function useKeyboardLift<T = ComponentRef<typeof View>>(): KeyboardLift<T>;
export function useKeyboardLift<T = ComponentRef<typeof View>>(options: { animate: LiftShape }): AnimatedKeyboardLift<T>;
export function useKeyboardLift<T = ComponentRef<typeof View>>(options?: { animate: LiftShape }): KeyboardLift<T> | AnimatedKeyboardLift<T> {
  const measured = useMeasuredLift<T>();
  if (!options) return { lift: measured.overlap, up: topOf(measured.keyboard) != null, ref: measured.ref, onLayout: measured.onLayout };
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

type ScreenKeyboard = { is: 'up'; top: number | null; shown: 'here' | 'before' | 'away' } | { is: 'down' | 'leftOver' | 'away' };

const HIDDEN = { here: { is: 'down' }, before: { is: 'leftOver' }, away: { is: 'away' } } as const;

let knownOnlyFromBefore = false;
let screens = 0;
const frameMoved = makeMutable(true);
let seeing: { remove(): void }[] = [];

export function screenBegins(): void {
  knownOnlyFromBefore = true;
  if (screens++ > 0) frameMoved.value = false;
  seeing.forEach((sub) => sub.remove());
  seeing = MOVES.map((name) =>
    Keyboard.addListener(name, (event: KeyboardEvent) => {
      if (keyboardTop(event?.endCoordinates) != null) knownOnlyFromBefore = false;
    }),
  );
}

function upNow(shown: 'before' | 'away'): ScreenKeyboard | null {
  return !knownOnlyFromBefore && Keyboard.isVisible() ? { is: 'up', top: keyboardTop(Keyboard.metrics()), shown } : null;
}

const onArrival = (): ScreenKeyboard => upNow('before') ?? HIDDEN.before;

const onForeground = (active: boolean): ScreenKeyboard => (active ? upNow('away') : null) ?? HIDDEN.away;

function onShown(was: ScreenKeyboard, top: number | null): ScreenKeyboard {
  if (top != null) return { is: 'up', top, shown: 'here' };
  return was.is === 'up' ? { ...was, top } : was;
}

const onHidden = (was: ScreenKeyboard): ScreenKeyboard => (was.is === 'up' ? HIDDEN[was.shown] : was);

function sinceDrawn(was: ScreenKeyboard): ScreenKeyboard {
  const now = upNow('before');
  if (!now) return onHidden(was);
  return sameKeyboard(was, now) ? was : onShown(was, topOf(now));
}

const topOf = (keyboard: ScreenKeyboard): number | null => (keyboard.is === 'up' ? keyboard.top : null);

function sameKeyboard(a: ScreenKeyboard, b: ScreenKeyboard): boolean {
  if (a.is === 'up' && b.is === 'up') return a.top === b.top && a.shown === b.shown;
  return a.is === b.is;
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

function useScreenKeyboard(onMoved: () => void): ScreenKeyboard {
  const [keyboard, setKeyboard] = useState(onArrival);
  const current = useRef(keyboard);
  useEffect(() => {
    const become = (next: ScreenKeyboard, event?: KeyboardEvent) => {
      const was = current.current;
      if (sameKeyboard(was, next)) return;
      current.current = next;
      if (event && event.duration > 0 && topOf(was) !== topOf(next)) LayoutAnimation.configureNext({ duration: event.duration, update: { duration: event.duration, type: LayoutAnimation.Types.keyboard } });
      setKeyboard(next);
    };
    const subs = [
      ...MOVES.map((name) =>
        Keyboard.addListener(name, (event: KeyboardEvent) => {
          become(onShown(current.current, keyboardTop(event?.endCoordinates)), event);
          onMoved();
        }),
      ),
      ...HIDES.map((name) => Keyboard.addListener(name, (event: KeyboardEvent) => become(onHidden(current.current), event))),
    ];
    const stop = watchForeground((active) => {
      become(onForeground(active));
      if (active) onMoved();
    });
    become(sinceDrawn(current.current));
    return () => {
      subs.forEach((sub) => sub.remove());
      stop();
    };
  }, [onMoved]);
  return keyboard;
}

interface MeasuredLift<T> extends Measured<T> {
  keyboard: ScreenKeyboard;
  overlap: number;
  below: number;
}

function useMeasuredLift<T>(): MeasuredLift<T> {
  const ref = useRef<T | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const measure = useCallback(() => {
    (ref.current as { measureInWindow?(callback: (x: number, y: number, width: number, height: number) => void): void } | null)?.measureInWindow?.((_x, y, _width, height) => {
      if (!Number.isFinite(y) || !(height > 0)) return;
      setBox((was) => (was && was.y === y && was.height === height ? was : { y, height }));
    });
  }, []);
  const keyboard = useScreenKeyboard(measure);
  const window = useWindowDimensions();
  const overlap = overlapOf(box ?? { y: 0, height: window.height }, topOf(keyboard));
  const below = box ? Math.max(0, Math.round(window.height - (box.y + box.height))) : 0;
  return { keyboard, overlap, below, ref, onLayout: measure };
}

function shaped(lift: number, height: number, rides: boolean, padding: number, edge: number, room: number, share: number) {
  'worklet';
  if (rides) return { bottom: edge + lift, maxHeight: Math.max(MIN_RIDE, Math.min(height * share, height - lift - room - edge)) };
  return { paddingBottom: Math.max(padding, lift) };
}

function useAnimatedLift<T>({ keyboard: { is }, overlap, below }: MeasuredLift<T>, shape: LiftShape): LiftStyle {
  const reanimated = useAnimatedKeyboard();
  const { height } = useWindowDimensions();
  const ride = 'ride' in shape ? shape.ride : null;
  const padding = 'padding' in shape ? shape.padding : 0;
  const edge = ride?.edge ?? 0;
  const room = ride?.room ?? 0;
  const share = ride?.share ?? 0;
  const rides = ride != null;
  useAnimatedReaction(
    () => reanimated.height.value,
    (now, was) => {
      if (was !== null && was !== now) frameMoved.value = true;
    },
    [reanimated],
  );
  const following = useAnimatedStyle(() => {
    const stale = is === 'away' || !frameMoved.value || (is === 'leftOver' && reanimated.state.value === KeyboardState.OPEN);
    const frame = stale ? 0 : reanimated.height.value;
    return shaped(frame > 0 ? Math.max(0, frame - below) : overlap, height, rides, padding, edge, room, share);
  }, [is, overlap, below, height, rides, padding, edge, room, share]);
  const resting = useMemo(() => shaped(overlap, height, rides, padding, edge, room, share), [overlap, height, rides, padding, edge, room, share]);
  return useMemo(() => (is === 'away' ? [following, resting] : following), [is, following, resting]);
}
