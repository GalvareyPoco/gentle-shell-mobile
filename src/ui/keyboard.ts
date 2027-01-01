import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { AppState, Keyboard, LayoutAnimation, useWindowDimensions, type AppStateStatus, type View, type KeyboardEvent, type KeyboardEventName, type KeyboardMetrics, type ViewStyle } from 'react-native';
import { KeyboardState, makeMutable, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle } from 'react-native-reanimated';

import { after, firstDrawn, madeAgain, movesViews, noKeyboards, takesFrame, topOf, worthHearing, type Happening, type Remembered, type SeenKeyboard } from './keyboardModel';

export type LiftShape = { padding: number } | { ride: { edge: number; room: number; share: number; rest: number } };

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

interface Watcher {
  changed(keyboard: SeenKeyboard): void;
  moved(): void;
}

let keyboards = noKeyboards<Watcher>();
const frameMoved = makeMutable(true);
let hearing: { remove(): void }[] = [];

export function screenBegins(): void {
  stopHearing();
  happens({ it: 'begins' });
  if (madeAgain(keyboards)) frameMoved.value = false;
}

const remembered = (): Remembered => ({ visible: Keyboard.isVisible(), top: keyboardTop(Keyboard.metrics()) });

function happens(event: Happening<Watcher>, duration = 0): void {
  const was = keyboards;
  keyboards = after(was, event);
  const redrawn = [...keyboards.views].flatMap(([view, { keyboard }]) => {
    const drawn = was.views.get(view)?.keyboard;
    return drawn && drawn !== keyboard ? [{ view, drawn, keyboard }] : [];
  });
  if (duration > 0 && redrawn.some(({ drawn, keyboard }) => topOf(drawn) !== topOf(keyboard))) LayoutAnimation.configureNext({ duration, update: { duration, type: LayoutAnimation.Types.keyboard } });
  redrawn.forEach(({ view, keyboard }) => view.changed(keyboard));
  [...keyboards.views.keys()].filter((view) => movesViews(was, event, view)).forEach((view) => view.moved());
  if (!worthHearing(keyboards)) stopHearing();
  else if (hearing.length === 0) hearing = hear();
}

function hear(): { remove(): void }[] {
  const app = AppState.addEventListener?.('change', (state: AppStateStatus) => happens(state === 'active' ? { it: 'returns', remembered: remembered() } : { it: 'goes' }));
  return [
    ...MOVES.map((name) => Keyboard.addListener(name, (event: KeyboardEvent) => happens({ it: 'shows', top: keyboardTop(event?.endCoordinates) }, event?.duration))),
    ...HIDES.map((name) => Keyboard.addListener(name, (event: KeyboardEvent) => happens({ it: 'hides' }, event?.duration))),
    ...(app ? [app] : []),
  ];
}

function stopHearing(): void {
  hearing.forEach((sub) => sub.remove());
  hearing = [];
}

function watchKeyboard(view: Watcher, drawn: SeenKeyboard): () => void {
  happens({ it: 'comes', view, drawn, remembered: remembered() });
  const now = keyboards.views.get(view)?.keyboard;
  if (now && now !== drawn) view.changed(now);
  return () => happens({ it: 'leaves', view });
}

function useSeenKeyboard(moved: () => void): SeenKeyboard {
  const [keyboard, setKeyboard] = useState(() => firstDrawn(keyboards, remembered()));
  const drawn = useRef(keyboard);
  useEffect(() => {
    const changed = (next: SeenKeyboard) => {
      drawn.current = next;
      setKeyboard(next);
    };
    return watchKeyboard({ changed, moved }, drawn.current);
  }, [moved]);
  return keyboard;
}

interface MeasuredLift<T> extends Measured<T> {
  keyboard: SeenKeyboard;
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
  const keyboard = useSeenKeyboard(measure);
  const window = useWindowDimensions();
  const overlap = overlapOf(box ?? { y: 0, height: window.height }, topOf(keyboard));
  const below = box ? Math.max(0, Math.round(window.height - (box.y + box.height))) : 0;
  return { keyboard, overlap, below, ref, onLayout: measure };
}

function shaped(lifted: number, height: number, rides: boolean, padding: number, edge: number, room: number, share: number) {
  'worklet';
  const lift = Math.max(padding, lifted);
  if (rides) return { bottom: edge + lift, maxHeight: Math.max(MIN_RIDE, Math.min(height * share, height - lift - room - edge)) };
  return { paddingBottom: lift };
}

function useAnimatedLift<T>({ keyboard: { is }, overlap, below }: MeasuredLift<T>, shape: LiftShape): LiftStyle {
  const reanimated = useAnimatedKeyboard();
  const { height } = useWindowDimensions();
  const ride = 'ride' in shape ? shape.ride : null;
  const padding = 'padding' in shape ? shape.padding : shape.ride.rest;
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
    const frame = takesFrame(is, frameMoved.value, reanimated.state.value === KeyboardState.OPEN) ? reanimated.height.value : 0;
    return shaped(frame > 0 ? Math.max(0, frame - below) : overlap, height, rides, padding, edge, room, share);
  }, [is, overlap, below, height, rides, padding, edge, room, share]);
  const resting = useMemo(() => shaped(overlap, height, rides, padding, edge, room, share), [overlap, height, rides, padding, edge, room, share]);
  return useMemo(() => (is === 'away' ? [following, resting] : following), [is, following, resting]);
}
