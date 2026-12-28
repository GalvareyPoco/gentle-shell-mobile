import { Easing } from 'react-native-reanimated';

export function springCurve(t: number): number {
  'worklet';
  const x = Math.min(1, Math.max(0, t));
  const c1 = 0.7;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

export const motion = {
  appear: { duration: 220, rise: 6, easing: Easing.bezier(0.22, 1, 0.36, 1) },
  appearWindow: 300,
  popIn: { duration: 340, rise: 12, easing: springCurve },
  popoverIn: { duration: 300 },
  scrim: { duration: 220 },
  sheetRise: { duration: 260, rise: 28, easing: Easing.bezier(0.2, 0.8, 0.2, 1) },
  fade: { duration: 180, easing: Easing.out(Easing.ease) },
  spinner: { period: 800 },
  pulse: { min: 0.35, max: 1, period: 1400 },
  shimmer: { period: 2000 },
  orbit: { period: 2400, gap: 3 },
  focusPulse: { duration: 460, reach: 6 },
  todoMorph: { duration: 360 },
} as const;
