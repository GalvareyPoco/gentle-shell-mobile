import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import { themed, useTheme } from '../../theme/store';
import { tracks } from '../live/moves';
import { messageColor } from '../live/names';
import { QUINT, type At } from '../live/stage';
import { ARRIVAL, type Message } from '../live/traffic';
import { dashesOf, HEAD, tapOf, twoLines, type Arrow } from '../live/ways';
import type { MapLayout } from './mapLayout';

const WIDE = 2;
const THICK = 4;
const TILE = 330;
const LETTERS = 9;

type Point = Arrow['way'][number];
type Dash = readonly [number, number];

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
          <ArrowLine
            key={arrow.id}
            arrow={arrow}
            fromX={at(tracks.x(arrow.from.key))}
            fromY={at(tracks.y(arrow.from.key))}
            toX={at(tracks.x(arrow.to.key))}
            toY={at(tracks.y(arrow.to.key))}
            still={still}
            settled={still || !fresh(arrow.since)}
            strength={dimmed(arrow)}
          />
        ),
      )}
    </View>
  );
}

interface ArrowLineProps {
  arrow: Arrow;
  fromX: SharedValue<number>;
  fromY: SharedValue<number>;
  toX: SharedValue<number>;
  toY: SharedValue<number>;
  still: boolean;
  settled: boolean;
  strength: number;
}

const ArrowLine = memo(function ArrowLine({ arrow, fromX, fromY, toX, toY, still, settled, strength }: ArrowLineProps) {
  useTheme();
  const { way, turn, from, to, leaving, words, message } = arrow;
  const color = messageColor(message);
  const [starts] = useState(settled && !leaving ? 1 : 0);
  const came = useSharedValue(starts);
  useEffect(() => {
    const goal = leaving ? 0 : 1;
    came.value = still ? goal : withTiming(goal, { duration: ARRIVAL, easing: leaving ? Easing.linear : QUINT });
  }, [came, leaving, still]);

  const wordsUnder = words ? words.top - to.top : 0;
  const says = useAnimatedStyle(() => ({ opacity: came.value * strength, transform: [{ translateY: toY.value + wordsUnder }] }));
  const lines = twoLines(message.text, LETTERS);
  const dashes = dashesOf(way);
  const last = way.length - 2;
  const [, end] = way[way.length - 1];
  const seen = { came, strength, color };
  return (
    <>
      {way.slice(1).map((b, i) => {
        const a = way[i];
        if (i === turn - 1 && i !== last) return <Crossing key={i} a={a} b={b} one={fromY} other={toY} outOfOne={a[1] - from.top} intoOther={b[1] - to.top} dashes={dashes} at={i} way={way} {...seen} />;
        const hangs = i < turn - 1 ? { card: from, x: fromX, y: fromY } : { card: to, x: toX, y: toY };
        const byItsCard = i === 0 || i === last;
        return <Hung key={i} a={a} b={b} left={byItsCard ? hangs.card.left : 0} top={hangs.card.top} x={byItsCard ? hangs.x : null} y={hangs.y} first={i === 0} last={i === last} dashes={dashes[i]} {...seen} />;
      })}
      {words ? (
        <Animated.View style={[styles.part, styles.words, { left: words.left, width: words.width, height: words.height }, words.top < end && styles.over, says]}>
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

interface Seen {
  came: SharedValue<number>;
  strength: number;
  color: string;
}

interface CrossingProps extends Seen {
  a: Point;
  b: Point;
  one: SharedValue<number>;
  other: SharedValue<number>;
  outOfOne: number;
  intoOther: number;
  way: Arrow['way'];
  at: number;
  dashes: readonly (readonly Dash[])[];
}

function Crossing({ a: [x, y1], b: [, y2], one, other, outOfOne, intoOther, way, at, dashes, came, strength, color }: CrossingProps) {
  const long = Math.abs(y2 - y1);
  const up = y2 < y1;
  const [drawn, setDrawn] = useState(long);
  if (drawn < long) setDrawn(long);
  const runs = useAnimatedStyle(() => {
    const [from, to] = [one.value + outOfOne, other.value + intoOther];
    return { opacity: came.value * strength, height: Math.abs(to - from), transform: [{ translateY: Math.min(from, to) }] };
  });
  const whole = drawn > long ? dashesOf([...way.slice(0, at + 1), [x, y1 + drawn], [x + HEAD, y1 + drawn]])[at] : dashes[at];
  return (
    <Animated.View style={[styles.part, styles.run, { left: x - THICK / 2 }, runs]}>
      <View style={[styles.strip, up ? styles.fromBottom : styles.fromTop, { height: drawn }]}>
        <Dashes dashes={whole} long={drawn} back={up} level={false} color={color} />
      </View>
    </Animated.View>
  );
}

interface HungProps extends Seen {
  a: Point;
  b: Point;
  left: number;
  top: number;
  x: SharedValue<number> | null;
  y: SharedValue<number>;
  first: boolean;
  last: boolean;
  dashes: readonly Dash[];
}

function Hung({ a, b, left, top, x, y, first, last, dashes, came, strength, color }: HungProps) {
  const level = a[1] === b[1];
  const axis = level ? 0 : 1;
  const back = b[axis] < a[axis];
  const [before, after] = [first ? 0 : WIDE, last ? 0 : WIDE];
  const long = Math.abs(b[axis] - a[axis]) + before + after;
  const start = back ? b[axis] - after : a[axis] - before;
  const across = (level ? a[1] : a[0]) - THICK / 2;
  const [outX, outY] = level ? [start - left, across - top] : [across - left, start - top];
  const placed = useAnimatedStyle(() => ({ opacity: came.value * strength, transform: [{ translateY: y.value + outY }, { translateX: (x ? x.value : 0) + outX }] }));
  return (
    <Animated.View testID={first ? 'center-arrow-line' : undefined} style={[styles.part, styles.hung, level ? { width: long, height: THICK } : { width: THICK, height: long }, placed]}>
      <Dashes dashes={before ? dashes.map(([from, to]): Dash => [from + before, to + before]) : dashes} long={long} back={back} level={level} color={color} />
      {last ? (
        <Svg testID="center-arrow-head" width={HEAD} height={HEAD} style={[styles.head, back ? styles.toLeft : styles.toRight]}>
          <Path d={back ? `M0 ${HEAD / 2}L${HEAD} 0V${HEAD}Z` : `M${HEAD} ${HEAD / 2}L0 0V${HEAD}Z`} fill={color} />
        </Svg>
      ) : null}
    </Animated.View>
  );
}

const Dashes = memo(function Dashes({ dashes, long, back, level, color }: { dashes: readonly Dash[]; long: number; back: boolean; level: boolean; color: string }) {
  return Array.from({ length: Math.ceil(long / TILE) }, (_, i) => {
    const [start, end] = [i * TILE, Math.min(long, (i + 1) * TILE)];
    const size = end - start;
    const on = (far: number) => (back ? size - (far - start) : far - start);
    const mine = dashes.filter(([a, b]) => b > start && a < end);
    const from = back ? long - end : start;
    const d = mine.map(([a, b]) => (level ? `M${on(a)} ${THICK / 2}H${on(b)}` : `M${THICK / 2} ${on(a)}V${on(b)}`)).join('');
    return (
      <Svg key={i} testID="center-arrow-tile" width={level ? size : THICK} height={level ? THICK : size} style={[styles.tile, level ? { left: from } : { top: from }]}>
        <Path d={d} stroke={color} strokeWidth={WIDE} strokeLinecap="round" />
      </Svg>
    );
  });
});

export function ArrowTaps({ arrows, layout, onPress }: { arrows: readonly Arrow[]; layout: MapLayout; onPress(message: Message): void }) {
  const taps = arrows
    .filter((arrow) => !arrow.leaving)
    .map((arrow) => ({ ...arrow, spot: tapOf(arrow, layout) }))
    .sort((a, b) => b.spot.height - a.spot.height);
  return (
    <View pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {taps.map(({ id, message, spot }) => (
        <Pressable key={id} testID="center-arrow" accessible={false} onPress={() => onPress(message)} style={[styles.part, spot]} />
      ))}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    part: { position: 'absolute', top: 0 },
    hung: { left: 0 },
    run: { width: THICK, overflow: 'hidden' },
    strip: { position: 'absolute', left: 0, width: THICK },
    fromTop: { top: 0 },
    fromBottom: { bottom: 0 },
    tile: { position: 'absolute', left: 0, top: 0 },
    head: { position: 'absolute', top: (THICK - HEAD) / 2 },
    toLeft: { left: 0 },
    toRight: { right: 0 },
    words: { overflow: 'hidden' },
    over: { justifyContent: 'flex-end' },
    word: { fontSize: 10, lineHeight: 13, textAlign: 'center' },
  }),
);
