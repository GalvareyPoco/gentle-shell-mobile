import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { G, Path } from 'react-native-svg';

import { useT } from '../i18n';
import { colors, type } from '../theme';
import { usePower } from '../theme/power';
import { themed, useTheme } from '../theme/store';
import type { HydrationClock, WaterPlay } from './clock';
import { cardRise, cardShown, DROP, DROPS, dropAt, dropPlace, DURATION, fadeAt, filledAt, GLASS_COLS, GLASS_DOT, GLASS_ROWS, LANDINGS, ripplePath, splashAt, spritePath, sprayPath, waterColors } from './drops';
import { useWaterPlay } from './index';
import { labelKey } from './reminder';

const AG = Animated.createAnimatedComponent(G);
const APath = Animated.createAnimatedComponent(Path);

/** A path that draws nothing (Android's SVG wants some path data). */
const NOTHING = 'M0 0';

type Water = ReturnType<typeof waterColors>;

export function WaterReminderLayer({ clock }: { clock: HydrationClock }) {
  const play = useWaterPlay(clock);
  const reduced = useReducedMotion();
  const power = usePower();
  if (!play) return null;
  return <Show key={play.run} play={play} still={reduced || power === 'saving'} />;
}

function Show({ play, still }: { play: WaterPlay; still: boolean }) {
  useTheme();
  const t = useT();
  const window = useWindowDimensions();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const timeline = useSharedValue(0);
  useEffect(() => {
    timeline.value = withTiming(1, { duration: DURATION, easing: Easing.linear });
    return () => cancelAnimation(timeline);
  }, [timeline]);
  const { width, height } = size ?? window;
  const water = waterColors(colors.info);
  return (
    <View
      testID="water-reminder"
      pointerEvents="none"
      focusable={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
      onLayout={(e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {still ? null : <Rain t={timeline} width={width} height={height} water={water} />}
      <Card t={timeline} still={still} water={water} title={t('hydration.card.title')} body={`${t('hydration.card.body.prefix')} ${t(labelKey(play.everyMinutes))}.`} />
    </View>
  );
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function Rain({ t, width, height, water }: { t: SharedValue<number>; width: number; height: number; water: Water }) {
  return (
    <View testID="water-rain" style={StyleSheet.absoluteFill}>
      {range(DROPS).map((i) => (
        <Drop key={i} i={i} t={t} width={width} height={height} water={water} />
      ))}
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {range(DROPS).map((i) => (
          <Splash key={i} i={i} t={t} width={width} height={height} water={water} />
        ))}
      </Svg>
    </View>
  );
}

function Drop({ i, t, width, height, water }: { i: number; t: SharedValue<number>; width: number; height: number; water: Water }) {
  const { x, dot } = dropPlace(i, width, height);
  const [w, h] = [DROP[0].length * dot, DROP.length * dot];
  const paths = useMemo(() => ({ body: spritePath(DROP, '#', dot), glint: spritePath(DROP, 'o', dot) }), [dot]);
  const style = useAnimatedStyle(() => {
    const at = dropAt(i, t.value, width, height);
    if (!at) return { opacity: 0, transform: [{ translateY: -h - 40 }] };
    return { opacity: fadeAt(t.value), transform: [{ translateY: at.y - h / 2 }] };
  });
  return (
    <Animated.View testID="water-drop" style={[{ position: 'absolute', left: x - w / 2, top: 0, width: w, height: h, opacity: 0 }, style]}>
      <Svg width={w} height={h}>
        <Path d={paths.body} fill={water.body} />
        <Path d={paths.glint} fill={water.glint} />
      </Svg>
    </Animated.View>
  );
}

function Splash({ i, t, width, height, water }: { i: number; t: SharedValue<number>; width: number; height: number; water: Water }) {
  const ripple = useAnimatedProps(() => {
    const at = splashAt(i, t.value, width, height);
    if (!at) return { d: NOTHING, opacity: 0 };
    return { d: ripplePath(at.x, at.floor, at.s), opacity: (1 - at.s) * fadeAt(t.value) * 0.8 };
  });
  const spray = useAnimatedProps(() => {
    const at = splashAt(i, t.value, width, height);
    if (!at) return { d: NOTHING, opacity: 0 };
    return { d: sprayPath(at.x, at.floor, at.s, at.dot), opacity: (1 - at.s) * fadeAt(t.value) };
  });
  return (
    <>
      <APath d={NOTHING} fill={water.glint} opacity={0} animatedProps={ripple} />
      <APath d={NOTHING} fill={water.body} opacity={0} animatedProps={spray} />
    </>
  );
}

function Card({ t, still, water, title, body }: { t: SharedValue<number>; still: boolean; water: Water; title: string; body: string }) {
  useTheme();
  const style = useAnimatedStyle(() => ({ opacity: cardShown(t.value), transform: [{ translateY: still ? 0 : cardRise(t.value) }] }));
  return (
    <View style={[StyleSheet.absoluteFill, styles.center]}>
      <Animated.View testID="water-card" style={[styles.card, { opacity: 0 }, style]}>
        <Glass t={t} still={still} water={water} />
        <View style={styles.words}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.body}>{body}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

function rowEnds(row: number): [number, number] {
  const taper = Math.floor((row * 2) / GLASS_ROWS);
  return [taper, GLASS_COLS - 1 - taper];
}

const cell = (col: number, row: number) => {
  const side = GLASS_DOT * 0.9;
  return `M${col * GLASS_DOT} ${row * GLASS_DOT}h${side}v${side}h${-side}Z`;
};

function wallPath(): string {
  let d = '';
  for (let row = 0; row < GLASS_ROWS; row++) {
    const [first, last] = rowEnds(row);
    if (row === GLASS_ROWS - 1) for (let col = first; col <= last; col++) d += cell(col, row);
    else d += cell(first, row) + cell(last, row);
  }
  return d;
}

function waterRowPath(fromBottom: number): string {
  const row = GLASS_ROWS - 1 - fromBottom;
  const [first, last] = rowEnds(row);
  let d = '';
  for (let col = first + 1; col < last; col++) d += cell(col, row);
  return d;
}

const WATER_ROWS = range(GLASS_ROWS - 2).map((i) => ({ fromBottom: i + 1, d: waterRowPath(i + 1) }));
const WALL = wallPath();

function Glass({ t, still, water }: { t: SharedValue<number>; still: boolean; water: Water }) {
  useTheme();
  return (
    <Svg width={GLASS_COLS * GLASS_DOT} height={GLASS_ROWS * GLASS_DOT}>
      <Path d={WALL} fill={colors.fg} fillOpacity={0.55} />
      {WATER_ROWS.map(({ fromBottom, d }) =>
        still ? (
          <G key={fromBottom} testID="water-glass-row" opacity={1}>
            <Path d={d} fill={fromBottom === GLASS_ROWS - 2 ? water.glint : water.body} />
          </G>
        ) : (
          <WaterRow key={fromBottom} fromBottom={fromBottom} d={d} t={t} water={water} />
        ),
      )}
    </Svg>
  );
}

function WaterRow({ fromBottom, d, t, water }: { fromBottom: number; d: string; t: SharedValue<number>; water: Water }) {
  const landings = LANDINGS;
  const row = useAnimatedProps(() => ({ opacity: filledAt(t.value, landings) >= fromBottom ? 1 : 0 }));
  const top = useAnimatedProps(() => ({ opacity: filledAt(t.value, landings) === fromBottom ? 1 : 0 }));
  return (
    <AG testID="water-glass-row" opacity={0} animatedProps={row}>
      <Path d={d} fill={water.body} />
      <APath d={d} fill={water.glint} opacity={0} animatedProps={top} />
    </AG>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    center: { alignItems: 'center', justifyContent: 'center', padding: 16 },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 20,
      paddingHorizontal: 24,
      paddingVertical: 20,
      borderRadius: 16,
      backgroundColor: colors.popover,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      shadowColor: '#000000',
      shadowOpacity: 0.25,
      shadowOffset: { width: 0, height: 25 },
      shadowRadius: 25,
      elevation: 16,
      maxWidth: '100%',
    },
    words: { gap: 4, flexShrink: 1 },
    title: { color: colors.fg, fontSize: (type.body * 18) / 14, fontWeight: '600' },
    body: { color: colors.muted, fontSize: type.body },
  }),
);
