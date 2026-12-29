import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { ago } from '../../inbox/grouping';
import type { SessionSubagent } from '../../relay/protocol';
import { CONNECTION_WORDS } from '../../shell/sidebar';
import { colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Ico } from '../../ui/Lucide';
import { useLetters } from '../context';
import { moreWords } from '../CrewCards';
import { tracks } from '../live/moves';
import type { Names } from '../live/names';
import { useStage } from '../live/stage';
import type { Message } from '../live/traffic';
import { arrowsOn, wayOf, type Sight } from '../live/ways';
import { useReconnect } from '../reconnect';
import { totals, type CenterSession } from '../rules';
import { countWords, joined } from '../words';
import { Arrows, ArrowTaps } from './Arrows';
import type { Pressed } from './Asks';
import { lights, type Group } from './groups';
import { Lights } from './Lights';
import { DIM, MapAgent, MapCard } from './MapCard';
import type { BoxSpot, MapItem, MapLayout, MapLine } from './mapLayout';

export interface PhoneMapProps {
  layout: MapLayout;
  asking: readonly CenterSession[];
  chosen: string | null;
  subagent: string | null;
  lit: Group | null;
  now: number;
  still: boolean;
  names: Names;
  seenAt: Sight;
  look(): Sight;
  onChoose(session: CenterSession, from: Pressed, subagent?: SessionSubagent): void;
  onFold(machineId: string): void;
  onMore(list: string): void;
  onCrew(session: CenterSession, from: Pressed): void;
  onSaid(between: Message): void;
}

export function PhoneMap({ layout, asking, chosen, subagent, lit, now, still, names, seenAt, look, onChoose, onFold, onMore, onCrew, onSaid }: PhoneMapProps) {
  useTheme();
  const t = useT();
  const numbers = useMemo(() => new Map(asking.map((session, i) => [session.key, i + 1])), [asking]);
  const lines = layout.titleLines;
  const inColumns = layout.columns.count > 1;
  const at = useStage(layout, still, look);
  const { letters, scene } = useLetters();
  const { ties, gone } = scene;
  const arrows = useMemo(() => arrowsOn(layout, ties, gone), [layout, ties, gone]);
  useEffect(() => letters.look((message) => wayOf(message, layout, arrows, look()).length > 0), [letters, layout, arrows, look]);

  const draw = (item: MapItem) => {
    const { top, width, height } = item;
    const place = { left: 0, top: 0, width, height, dim: !lights(lit, item) };
    switch (item.kind) {
      case 'card':
      case 'quiet':
        return (
          <MapCard
            {...place}
            session={item.session}
            quiet={item.kind === 'quiet'}
            titleLines={lines}
            since={ago(item.session.since, now)}
            told={item.told}
            why={item.why}
            headRoom={inColumns && item.kind === 'card' ? layout.head : undefined}
            breathes={!still && top < seenAt.bottom && top + height > seenAt.top}
            number={numbers.get(item.session.key) ?? 0}
            total={asking.length}
            chosen={item.session.key === chosen && subagent === null}
            onChoose={onChoose}
          />
        );
      case 'agent':
        return <MapAgent {...place} session={item.session} subagent={item.subagent} chosen={item.session.key === chosen && item.subagent.id === subagent} onChoose={onChoose} />;
      case 'more':
        return <Line {...place} words={moreWords(t, item.count)} lines={lines} onPress={(from) => onCrew(item.session, from)} />;
      case 'rest':
        return <Line {...place} words={t('command_center.news.more', item.sessions.length)} lines={lines} onPress={() => onMore(item.list)} />;
      case 'retry':
        return <Retry width={width} height={height} machineId={item.machineId} name={item.name} />;
      case 'fold':
        return <Line {...place} words={joined(...totals(item.sessions).map(([state, count]) => countWords(t, state, count)))} lines={lines} open={item.open} onPress={() => onFold(item.machineId)} />;
    }
  };

  return (
    <Tall height={at(tracks.map)} label={t('command_center.map')}>
      <ArrowTaps arrows={arrows} layout={layout} onPress={onSaid} />
      {layout.boxes.map((spot) => {
        const { machineId, name } = spot.box;
        return (
          <View key={machineId} testID="center-machine" accessibilityLabel={name} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            <Box spot={spot} lines={lines} y={at(tracks.box(machineId))} high={at(tracks.high(machineId))} />
            {layout.items
              .filter((item) => item.machineId === machineId)
              .map((item) => {
                const line = layout.lines.find((one) => one.to === item.key);
                return (
                  <Placed key={item.key} item={item} x={at(tracks.x(item.key))} y={at(tracks.y(item.key))} seen={at(tracks.seen(item.key))}>
                    {line ? <Tie line={line} item={item} dim={!lights(lit, item)} /> : null}
                    {draw(item)}
                  </Placed>
                );
              })}
          </View>
        );
      })}
      <Arrows arrows={arrows} at={at} still={still} fresh={letters.fresh} dimmed={({ from, to }) => (lights(lit, from) || lights(lit, to) ? 1 : DIM)} />
      <Lights lights={scene.lights} layout={layout} arrows={arrows} names={names} still={still} look={look} />
    </Tall>
  );
}

function Tall({ height, label, children }: { height: SharedValue<number>; label: string; children: ReactNode }) {
  const tall = useAnimatedStyle(() => ({ height: height.value }));
  return (
    <Animated.View accessibilityLabel={label} style={tall}>
      {children}
    </Animated.View>
  );
}

function Placed({ item: { width, height }, x, y, seen, children }: { item: MapItem; x: SharedValue<number>; y: SharedValue<number>; seen: SharedValue<number>; children: ReactNode }) {
  const placed = useAnimatedStyle(() => ({ opacity: seen.value, transform: [{ translateY: y.value }, { translateX: x.value }] }));
  return <Animated.View style={[styles.placed, styles.fromLeft, { width, height }, placed]}>{children}</Animated.View>;
}

function Box({ spot: { box, head, left, width }, lines, y, high }: { spot: BoxSpot; lines: number; y: SharedValue<number>; high: SharedValue<number> }) {
  const t = useT();
  const near = box.connection === 'connected';
  const placed = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const grown = useAnimatedStyle(() => ({ height: high.value }));
  return (
    <Animated.View pointerEvents="none" style={[styles.placed, { left, width }, placed]}>
      <Animated.View style={[styles.box, { width }, grown]} />
      <View style={[styles.head, lines > 1 && styles.stacked, { left: space.inset, width: width - 2 * space.inset, height: head }]}>
        <Text accessibilityRole="header" style={styles.machine} numberOfLines={1}>
          {box.name}
        </Text>
        <View style={[styles.facts, lines === 1 && styles.fills]}>
          <Text style={[styles.quiet, styles.shrinks]} numberOfLines={1}>
            {box.count === 1 ? t('command_center.map.session') : t('command_center.map.sessions', box.count)}
          </Text>
          <View style={[styles.dot, { backgroundColor: near ? colors.success : colors.warning }]} />
          <Text style={[styles.quiet, !near && { color: colors.warning }]} numberOfLines={1}>
            {CONNECTION_WORDS[box.connection]}
          </Text>
        </View>
      </View>
    </Animated.View>
  );
}

function Tie({ line: { points }, item, dim }: { line: MapLine; item: MapItem; dim: boolean }) {
  const [[x, from], [, to], [end]] = points;
  return <View pointerEvents="none" style={[styles.tie, { left: x - item.left, top: from - item.top, width: end - x, height: to - from }, dim && styles.dim]} />;
}

function Retry({ width, height, machineId, name }: { width: number; height: number; machineId: string; name: string }) {
  useTheme();
  const t = useT();
  const { trying, reconnect } = useReconnect(machineId);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('native.center.reconnect', { machine: name })}
      accessibilityState={{ disabled: trying, busy: trying }}
      disabled={trying}
      onPress={reconnect}
      style={({ pressed }) => [styles.line, pressed && styles.pressed, { width, height }]}
    >
      <Ico name="refresh-cw" color={trying ? colors.muted : colors.fg} size={14} />
      <Text style={trying ? styles.quiet : styles.does} numberOfLines={1}>
        {trying ? CONNECTION_WORDS.connecting : t('session.view.try_again')}
      </Text>
    </Pressable>
  );
}

interface LineProps {
  width: number;
  height: number;
  dim: boolean;
  words: string;
  lines: number;
  open?: boolean;
  onPress(from: Pressed): void;
}

function Line({ width, height, dim, words, lines, open, onPress }: LineProps) {
  useTheme();
  const t = useT();
  const me = useRef<Pressed>(null);
  const folds = open !== undefined;
  const does = t(open ? 'command_center.map.fold' : 'command_center.map.show');
  return (
    <Pressable
      ref={me}
      accessibilityRole="button"
      accessibilityLabel={words}
      accessibilityHint={folds ? does : undefined}
      accessibilityState={folds ? { expanded: open } : undefined}
      onPress={() => onPress(me.current)}
      style={({ pressed }) => [styles.line, pressed && styles.pressed, { width, height }, dim && styles.dim]}
    >
      {folds ? <View style={styles.hollow} /> : null}
      <Text style={[styles.quiet, styles.shrinks]} numberOfLines={lines}>
        {words}
      </Text>
      {folds ? <Text style={styles.does}>{does}</Text> : null}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    placed: { position: 'absolute', top: 0 },
    fromLeft: { left: 0 },
    box: { position: 'absolute', left: 0, top: 0, borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
    head: { position: 'absolute', top: 0, flexDirection: 'row', alignItems: 'center', columnGap: space.gap },
    stacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center' },
    machine: { flexShrink: 1, color: colors.fg, fontSize: type.title, fontWeight: '600' },
    facts: { flexShrink: 0, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5 },
    fills: { flexGrow: 1 },
    dot: { width: 6, height: 6, borderRadius: 3, marginLeft: 'auto' },
    quiet: { color: colors.muted, fontSize: type.tab },
    shrinks: { flexShrink: 1 },
    tie: { position: 'absolute', borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: 7, borderColor: colors.borderStrong },
    dim: { opacity: DIM },
    line: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.gap, borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    hollow: { width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: colors.muted },
    does: { color: colors.fg, fontSize: type.tab, textDecorationLine: 'underline' },
  }),
);
