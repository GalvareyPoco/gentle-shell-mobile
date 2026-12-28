import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { themed, useTheme } from '../../theme/store';
import { tracks } from '../live/moves';
import { messageColor } from '../live/names';
import { QUINT, type At } from '../live/stage';
import { ARRIVAL, type Message } from '../live/traffic';
import { dashesOf, HEAD, twoLines, type Arrow } from '../live/ways';
import type { MapLayout } from './mapLayout';

const WIDE = 2;
const THICK = 4;
const TILE = 330;
const LETTERS = 9;
const REACH = 22;

export interface ArrowsProps {
  arrows: readonly Arrow[];
  at: At;
  still: boolean;
  fresh(since: number): boolean;
  dimmed(arrow: Arrow): number;
}

export function Arrows({ arrows, at, still, fresh, dimmed }: ArrowsProps) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {arrows.map((arrow) =>
        still && arrow.leaving ? null : (
          <ArrowLine key={arrow.id} arrow={arrow} from={at(tracks.y(arrow.from.key))} to={at(tracks.y(arrow.to.key))} still={still} settled={still || !fresh(arrow.since)} strength={dimmed(arrow)} />
        ),
      )}
    </View>
  );
}

interface ArrowLineProps {
  arrow: Arrow;
  from: SharedValue<number>;
  to: SharedValue<number>;
  still: boolean;
  settled: boolean;
  strength: number;
}

const ArrowLine = memo(function ArrowLine({ arrow, from, to, still, settled, strength }: ArrowLineProps) {
  useTheme();
  const { way, leaving, words, message } = arrow;
  const color = messageColor(message);
  const [[left, y1], [x], [, y2]] = way;
  const outOfFrom = y1 - arrow.from.top;
  const intoTo = y2 - arrow.to.top;
  const wide = x - left;
  const long = Math.abs(y2 - y1);
  const up = y2 < y1;
  const [drawn, setDrawn] = useState(long);
  if (drawn < long) setDrawn(long);

  const [starts] = useState(settled && !leaving ? 1 : 0);
  const came = useSharedValue(starts);
  useEffect(() => {
    const goal = leaving ? 0 : 1;
    came.value = still ? goal : withTiming(goal, { duration: ARRIVAL, easing: leaving ? Easing.linear : QUINT });
  }, [came, leaving, still]);

  const leaves = useAnimatedStyle(() => ({ opacity: came.value * strength, transform: [{ translateY: from.value + outOfFrom - THICK / 2 }] }));
  const runs = useAnimatedStyle(() => {
    const [one, other] = [from.value + outOfFrom, to.value + intoTo];
    return { opacity: came.value * strength, height: Math.abs(other - one), transform: [{ translateY: Math.min(one, other) }] };
  });
  const enters = useAnimatedStyle(() => ({ opacity: came.value * strength, transform: [{ translateY: to.value + intoTo - HEAD / 2 }] }));
  const wordsUnder = words ? words.top - arrow.to.top : 0;
  const says = useAnimatedStyle(() => ({ opacity: came.value * strength, transform: [{ translateY: to.value + wordsUnder }] }));

  const [first] = dashesOf(way);
  const [, run] = dashesOf([way[0], way[1], [x, y1 + drawn], [left, y1 + drawn]]);
  const [, , last] = dashesOf(way);
  const lines = twoLines(message.text, LETTERS);
  return (
    <>
      <Animated.View testID="center-arrow-line" style={[styles.part, { left, width: wide + WIDE, height: THICK }, leaves]}>
        <Svg width={wide + WIDE} height={THICK}>
          <Path d={first.map(([a, b]) => `M${a} ${THICK / 2}H${b}`).join('')} stroke={color} strokeWidth={WIDE} strokeLinecap="round" />
        </Svg>
      </Animated.View>
      <Animated.View style={[styles.part, styles.run, { left: x - THICK / 2 }, runs]}>
        <View style={[styles.strip, up ? styles.fromBottom : styles.fromTop, { height: drawn }]}>
          <Dashes dashes={run} long={drawn} up={up} color={color} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.part, { left, width: wide + WIDE, height: HEAD }, enters]}>
        <Svg width={wide + WIDE} height={HEAD}>
          <Path d={last.map(([a, b]) => `M${wide - a} ${HEAD / 2}H${wide - b}`).join('')} stroke={color} strokeWidth={WIDE} strokeLinecap="round" />
          <Path d={`M0 ${HEAD / 2}L${HEAD} 0V${HEAD}Z`} fill={color} />
        </Svg>
      </Animated.View>
      {words ? (
        <Animated.View style={[styles.part, styles.words, { left: words.left, width: words.width, height: words.height }, words.top < y2 && styles.over, says]}>
          {lines.map((line, i) =>
            line ? (
              <Text key={i} allowFontScaling={false} numberOfLines={1} style={[styles.word, { color }]}>
                {line}
              </Text>
            ) : null,
          )}
        </Animated.View>
      ) : null}
    </>
  );
});

const Dashes = memo(function Dashes({ dashes, long, up, color }: { dashes: readonly (readonly [number, number])[]; long: number; up: boolean; color: string }) {
  return Array.from({ length: Math.ceil(long / TILE) }, (_, i) => {
    const [start, end] = [i * TILE, Math.min(long, (i + 1) * TILE)];
    const height = end - start;
    const y = (far: number) => (up ? height - (far - start) : far - start);
    const mine = dashes.filter(([a, b]) => b > start && a < end);
    return (
      <Svg key={i} testID="center-arrow-tile" width={THICK} height={height} style={[styles.tile, { top: up ? long - end : start }]}>
        <Path d={mine.map(([a, b]) => `M${THICK / 2} ${y(a)}V${y(b)}`).join('')} stroke={color} strokeWidth={WIDE} strokeLinecap="round" />
      </Svg>
    );
  });
});

export function ArrowTaps({ arrows, rail, onPress }: { arrows: readonly Arrow[]; rail: MapLayout['rail']; onPress(message: Message): void }) {
  const taps = arrows
    .filter((arrow) => !arrow.leaving)
    .map(({ id, message, way }) => ({ id, message, top: Math.min(way[1][1], way[2][1]), long: Math.abs(way[2][1] - way[1][1]) }))
    .sort((a, b) => b.long - a.long);
  return (
    <View pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {taps.map(({ id, message, top, long }) => (
        <Pressable key={id} testID="center-arrow" accessible={false} onPress={() => onPress(message)} style={[styles.part, { left: rail.left, width: rail.right - rail.left, top: top - REACH, height: long + 2 * REACH }]} />
      ))}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    part: { position: 'absolute', top: 0 },
    run: { width: THICK, overflow: 'hidden' },
    strip: { position: 'absolute', left: 0, width: THICK },
    fromTop: { top: 0 },
    fromBottom: { bottom: 0 },
    tile: { position: 'absolute', left: 0 },
    words: { overflow: 'hidden' },
    over: { justifyContent: 'flex-end' },
    word: { fontSize: 10, lineHeight: 13, textAlign: 'center' },
  }),
);
