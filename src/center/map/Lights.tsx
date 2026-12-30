import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { alpha, colors, radius, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { messageColor, type Names } from '../live/names';
import { QUINT } from '../live/stage';
import { ARRIVAL, TRAVEL, type Light } from '../live/traffic';
import { inSight, lengthOf, noteAt, pointAt, standsAt, wayOf, type Arrow, type At, type NoteSpot, type Sight } from '../live/ways';
import type { MapLayout, Spot } from '../mapShape';

const HEAD = 7;
const TRAIL = [
  { long: 70, wide: 2, strong: 0.25 },
  { long: 40, wide: 3, strong: 0.5 },
  { long: 16, wide: 4, strong: 0.85 },
];
const COMET = TRAIL[0].long;
const CHANNEL = 4;
const LINE = { moving: { wide: 1.5, strong: 0.35 }, still: { wide: 2.5, strong: 0.9 } };
const LINGERS = 40;
const NOTE_LEAST = 16;
const IN_OUT = Easing.inOut(Easing.quad);

export interface LightsProps {
  lights: readonly Light[];
  layout: MapLayout;
  arrows: readonly Arrow[];
  names: Names;
  still: boolean;
  look(): Sight;
}

export function Lights({ lights, layout, arrows, names, still, look }: LightsProps) {
  const readBy = (light: Light) => standsAt(light.message.to, layout)?.key;
  const drawn = still ? lights.filter((light, i) => !lights.slice(i + 1).some((other) => readBy(other) === readBy(light))) : lights;
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
      {drawn.map((light) => (
        <LightOn key={light.id} light={light} layout={layout} arrows={arrows} from={names(light.message)[0]} still={still} look={look} />
      ))}
    </View>
  );
}

function LightOn({ light, layout, arrows, from, still, look }: Omit<LightsProps, 'lights' | 'names'> & { light: Light; from: string }) {
  useTheme();
  const { message } = light;
  const [sight] = useState(look);
  const [travels, setTravels] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setTravels(false), TRAVEL + LINGERS);
    return () => clearTimeout(timer);
  }, []);
  const way = useMemo(() => inSight(wayOf(message, layout, arrows, sight), sight), [message, layout, arrows, sight]);
  const to = standsAt(message.to, layout);
  const seen = !!to && to.top < sight.bottom && to.top + to.height > sight.top;
  const color = messageColor(message);
  return (
    <>
      {travels && way.length > 1 ? <Travel way={way} color={color} still={still} /> : null}
      {seen ? (
        <>
          <Flash spot={to} color={color} still={still} />
          <Note light={light} spot={noteAt(to, layout, sight)} from={from} color={color} still={still} />
        </>
      ) : null}
    </>
  );
}

interface Run {
  from: At;
  long: number;
  start: number;
  turn: number;
}

function runsOf(way: readonly At[]): Run[] {
  let start = 0;
  return way.slice(1).map((to, i) => {
    const from = way[i];
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const run = { from, long: Math.abs(dx) + Math.abs(dy), start, turn: dy > 0 ? 90 : dy < 0 ? 270 : dx < 0 ? 180 : 0 };
    start += run.long;
    return run;
  });
}

const Travel = memo(function Travel({ way, color, still }: { way: readonly At[]; color: string; still: boolean }) {
  const went = useSharedValue(0);
  useEffect(() => {
    if (!still) went.value = withTiming(1, { duration: TRAVEL, easing: IN_OUT });
  }, [went, still]);
  const { runs, whole, points } = useMemo(() => ({ runs: runsOf(way), whole: lengthOf(way), points: way.map(([x, y]) => [x, y] as const) }), [way]);
  const head = useAnimatedStyle(() => {
    const [x, y] = pointAt(points, went.value * whole);
    return { opacity: went.value < 1 ? 1 : 0, transform: [{ translateX: x - HEAD / 2 }, { translateY: y - HEAD / 2 }] };
  });
  const line = still ? LINE.still : LINE.moving;
  return (
    <>
      {runs.map((run, i) => (
        <View key={i} testID="center-light-line" style={[styles.run, { left: run.from[0], top: run.from[1] - CHANNEL / 2, width: run.long, transform: [{ rotate: `${run.turn}deg` }] }]}>
          <View style={[styles.line, { height: line.wide, top: (CHANNEL - line.wide) / 2, backgroundColor: alpha(color, line.strong) }]} />
          {still ? null : <Comet start={run.start} went={went} whole={whole} color={color} />}
        </View>
      ))}
      {still ? null : <Animated.View testID="center-light" style={[styles.head, { backgroundColor: color, boxShadow: `0 0 10px 2px ${color}` }, head]} />}
    </>
  );
});

function Comet({ start, went, whole, color }: { start: number; went: { value: number }; whole: number; color: string }) {
  const moves = useAnimatedStyle(() => ({ opacity: went.value < 1 ? 1 : 0, transform: [{ translateX: went.value * whole - start - COMET }] }));
  return (
    <Animated.View style={[styles.comet, moves]}>
      {TRAIL.map(({ long, wide, strong }) => (
        <View key={long} style={[styles.trail, { width: long, height: wide, top: (CHANNEL - wide) / 2, borderRadius: wide / 2, backgroundColor: alpha(color, strong) }]} />
      ))}
    </Animated.View>
  );
}

const Flash = memo(function Flash({ spot, color, still }: { spot: Spot; color: string; still: boolean }) {
  const strong = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (!still) strong.value = withDelay(TRAVEL, withSequence(withTiming(1, { duration: 0 }), withTiming(0, { duration: ARRIVAL, easing: Easing.linear })));
  }, [strong, still]);
  const shines = useAnimatedStyle(() => ({ opacity: strong.value }));
  const { left, top, width, height } = spot;
  return <Animated.View testID="center-flash" style={[styles.flash, { left, top, width, height, borderColor: color, boxShadow: `inset 0 0 24px ${alpha(color, 0.6)}` }, shines]} />;
});

function Note({ light, spot, from, color, still }: { light: Light; spot: NoteSpot; from: string; color: string; still: boolean }) {
  const t = useT();
  const { since, comes, leaving, count, message } = light;
  const { left, top, width, height, over } = spot;
  const [again] = useState(comes < since + TRAVEL);
  const came = useSharedValue(still ? 1 : 0);
  const went = useSharedValue(0);
  useEffect(() => {
    if (!still) came.value = withDelay(TRAVEL, withTiming(1, { duration: again ? 0 : ARRIVAL, easing: QUINT }));
  }, [came, still, again]);
  useEffect(() => {
    if (leaving && !still) went.value = withTiming(1, { duration: ARRIVAL, easing: Easing.linear });
  }, [went, leaving, still]);
  const hides = height - (NOTE_LEAST * height) / 40;
  const grows = useAnimatedStyle(() => {
    const hidden = hides * Math.max(1 - came.value, IN_OUT_OF(went.value));
    return { opacity: came.value * (1 - went.value), transform: [{ translateY: over ? hidden : -hidden }] };
  });
  const who = message.from.at === 'you' ? t('command_center.from_you') : t('command_center.from', from);
  return (
    <View testID="center-told" style={[styles.room, { left, top, width, height }]}>
      <Animated.View style={[styles.note, { borderColor: color }, grows]}>
        <Text style={[styles.who, { color }]} numberOfLines={1}>
          {count > 1 ? `${who} (${count})` : who}
        </Text>
        <Text style={styles.text} numberOfLines={1}>
          {message.text}
        </Text>
      </Animated.View>
    </View>
  );
}

function IN_OUT_OF(part: number): number {
  'worklet';
  return part < 0.5 ? 2 * part * part : 1 - (2 - 2 * part) ** 2 / 2;
}

const styles = themed(() =>
  StyleSheet.create({
    run: { position: 'absolute', height: CHANNEL, overflow: 'hidden', transformOrigin: 'left center' },
    line: { position: 'absolute', left: 0, right: 0 },
    comet: { position: 'absolute', left: 0, top: 0, width: COMET, height: CHANNEL },
    trail: { position: 'absolute', right: 0 },
    head: { position: 'absolute', left: 0, top: 0, width: HEAD, height: HEAD, borderRadius: HEAD / 2 },
    flash: { position: 'absolute', borderWidth: 2, borderRadius: radius.row },
    room: { position: 'absolute', overflow: 'hidden' },
    note: { flex: 1, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderRadius: radius.row, backgroundColor: colors.popover },
    who: { fontSize: type.tab, fontWeight: '600' },
    text: { color: colors.fg, fontSize: type.tab },
  }),
);
