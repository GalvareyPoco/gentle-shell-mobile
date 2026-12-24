import { memo, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { colors } from '../../../theme';
import { themed, useTheme } from '../../../theme/store';
import { LEVEL_HISTORY, type LevelSource } from '../../../voice/levels';

export type WaveformPhase = 'starting' | 'listening' | 'settling';

export const MAX_BARS = LEVEL_HISTORY;
export const WAVEFORM_HEIGHT = 28;

const BAR = 3;
const GAP = 3;
const DOT = BAR / WAVEFORM_HEIGHT;
const DOT_OPACITY = 0.45;
const FADED_SHARE = 0.35;

const SAMPLE = { duration: 100, easing: Easing.out(Easing.quad) };
const SETTLE = { duration: 400, easing: Easing.inOut(Easing.quad) };
const LAP_MS = 1800;
const WAVELENGTH = 18;
const SETTLING_REACH = 0.5;

const ROOM_NOISE = 0.15;
const SPEECH_SPAN = 0.65;

export function loudness(level: number): number {
  return Math.min(1, Math.max(0, (level - ROOM_NOISE) / SPEECH_SPAN)) ** 0.8;
}

export function barCount(width: number): number {
  return Math.max(0, Math.min(MAX_BARS, Math.floor((width + GAP) / (BAR + GAP))));
}

function toBars(history: readonly number[]): number[] {
  return [...Array.from({ length: MAX_BARS - history.length }, () => 0), ...history.map(loudness)];
}

interface Motion {
  from: SharedValue<number[]>;
  to: SharedValue<number[]>;
  progress: SharedValue<number>;
  sway: SharedValue<number>;
  lap: SharedValue<number>;
}

function useWaveform(levels: LevelSource, phase: WaveformPhase): Motion {
  const still = useReducedMotion();
  const samples = useSharedValue<number[]>(toBars([]));
  const from = useSharedValue<number[]>(toBars([]));
  const to = useSharedValue<number[]>(toBars([]));
  const progress = useSharedValue(1);
  const sway = useSharedValue(0);
  const lap = useSharedValue(0);

  useAnimatedReaction(
    () => samples.get(),
    (next, previous) => {
      if (previous === null || next === previous) return;
      const start = from.get();
      const done = progress.get();
      from.set(to.get().map((end, i) => start[i]! + (end - start[i]!) * done));
      to.set(next);
      progress.set(0);
      progress.set(withTiming(1, SAMPLE));
    },
  );

  useEffect(() => {
    if (still) return;
    if (phase === 'settling') {
      lap.set(0);
      lap.set(withRepeat(withTiming(1, { duration: LAP_MS, easing: Easing.linear }), -1, false));
      sway.set(withTiming(1, SETTLE));
      return () => {
        cancelAnimation(lap);
        cancelAnimation(sway);
      };
    }
    const draw = () => samples.set(toBars(levels.get()));
    sway.set(0);
    draw();
    return phase === 'listening' ? levels.subscribe(draw) : undefined;
  }, [still, phase, levels, samples, sway, lap]);

  useEffect(() => () => cancelAnimation(progress), [progress]);

  return { from, to, progress, sway, lap };
}

const Bar = memo(function Bar({ age, fade, color, motion }: { age: number; fade: number; color: string; motion: Motion }) {
  const { from, to, progress, sway, lap } = motion;
  const at = MAX_BARS - 1 - age;
  const animated = useAnimatedStyle(() => {
    const start = from.get()[at]!;
    const voice = start + (to.get()[at]! - start) * progress.get();
    const crest = 0.5 + 0.5 * Math.sin(2 * Math.PI * (lap.get() - age / WAVELENGTH));
    const level = voice + (crest * crest * SETTLING_REACH - voice) * sway.get();
    return {
      opacity: fade * Math.min(1, level * 4),
      transform: [{ scaleY: DOT + level * (1 - DOT) }],
    };
  });
  return (
    <View style={styles.slot}>
      <View style={[styles.dot, { backgroundColor: color, opacity: DOT_OPACITY * fade }]} />
      <Animated.View testID="voice-bar" style={[styles.bar, { backgroundColor: color }, animated]} />
    </View>
  );
});

export const VoiceWaveform = memo(function VoiceWaveform({ levels, phase }: { levels: LevelSource; phase: WaveformPhase }) {
  useTheme();
  const { from, to, progress, sway, lap } = useWaveform(levels, phase);
  const [motion] = useState<Motion>(() => ({ from, to, progress, sway, lap }));
  const [count, setCount] = useState(0);
  return (
    <View
      testID="voice-waveform"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      onLayout={(e) => setCount(barCount(e.nativeEvent.layout.width))}
      style={styles.row}
    >
      {Array.from({ length: count }, (_, i) => {
        const age = count - 1 - i;
        return <Bar key={age} age={age} fade={Math.min(1, (i + 1) / (count * FADED_SHARE))} color={colors.petal} motion={motion} />;
      })}
    </View>
  );
});

const styles = themed(() => StyleSheet.create({
  row: { flex: 1, minWidth: 0, height: WAVEFORM_HEIGHT, flexDirection: 'row', justifyContent: 'flex-end', gap: GAP, overflow: 'hidden' },
  slot: { width: BAR, height: WAVEFORM_HEIGHT, justifyContent: 'center' },
  dot: { width: BAR, height: BAR, borderRadius: BAR / 2 },
  bar: { position: 'absolute', width: BAR, height: WAVEFORM_HEIGHT, borderRadius: BAR / 2 },
}));
