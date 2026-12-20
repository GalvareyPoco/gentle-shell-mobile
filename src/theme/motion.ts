import { Easing } from 'react-native-reanimated';

export function springCurve(t: number): number {
  'worklet';
  const x = Math.min(1, Math.max(0, t));
  const c1 = 0.7;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

export const motion = {
  /** 220 ms, ease-out-quint, a 6 px rise. */
  appear: { duration: 220, rise: 6, easing: Easing.bezier(0.22, 1, 0.36, 1) },
  /** A row fades in only within 300 ms of first showing. */
  appearWindow: 300,
  /** 340 ms on the spring, 12 px rise: screens, dialogs, menus, islands, sheets. */
  popIn: { duration: 340, rise: 12, easing: springCurve },
  /** 300 ms, the content fading in on the spring. */
  popoverIn: { duration: 300 },
  scrim: { duration: 220 },
  sheetRise: { duration: 260, rise: 28, easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
  fade: { duration: 180, easing: Easing.out(Easing.ease) },
  spinner: { period: 800 },
  /** Opacity 0.35..1.0 over 1400 ms. */
  pulse: { min: 0.35, max: 1, period: 1400 },
  shimmer: { period: 2000 },
  /** A streak round the action button, one lap every 2400 ms, 3 px outside it. */
  orbit: { period: 2400, gap: 3 },
  /** The composer's focus pulse swells 6 px over 460 ms on a sine. */
  focusPulse: { duration: 460, reach: 6 },
  /** The task island's unfold. */
  todoMorph: { duration: 360 },
} as const;
