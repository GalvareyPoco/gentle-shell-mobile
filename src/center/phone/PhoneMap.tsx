import { useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { ago } from '../../inbox/grouping';
import type { SessionSubagent } from '../../relay/protocol';
import { CONNECTION_WORDS } from '../../shell/sidebar';
import { colors, radius, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { moreWords } from '../CrewCards';
import { totals, type CenterSession } from '../rules';
import { countWords, joined } from '../words';
import type { Pressed } from './Asks';
import { lights, type Group } from './groups';
import { DIM, MapAgent, MapCard } from './MapCard';
import type { BoxSpot, MapItem, MapLayout, MapLine, Spot } from './mapLayout';

export interface PhoneMapProps {
  layout: MapLayout;
  asking: readonly CenterSession[];
  chosen: string | null;
  subagent: string | null;
  lit: Group | null;
  now: number;
  onChoose(session: CenterSession, from: Pressed, subagent?: SessionSubagent): void;
  onFold(machineId: string): void;
  onMore(list: string): void;
}

export function PhoneMap({ layout, asking, chosen, subagent, lit, now, onChoose, onFold, onMore }: PhoneMapProps) {
  useTheme();
  const t = useT();
  const numbers = useMemo(() => new Map(asking.map((session, i) => [session.key, i + 1])), [asking]);
  const lines = layout.titleLines;

  const draw = (item: MapItem) => {
    const { key, left, top, width, height } = item;
    const place = { left, top, width, height, dim: !lights(lit, item) };
    switch (item.kind) {
      case 'card':
      case 'quiet':
        return (
          <MapCard
            key={key}
            {...place}
            session={item.session}
            quiet={item.kind === 'quiet'}
            titleLines={lines}
            since={ago(item.session.since, now)}
            number={numbers.get(item.session.key) ?? 0}
            total={asking.length}
            chosen={item.session.key === chosen && subagent === null}
            onChoose={onChoose}
          />
        );
      case 'agent':
        return <MapAgent key={key} {...place} session={item.session} subagent={item.subagent} chosen={item.session.key === chosen && item.subagent.id === subagent} onChoose={onChoose} />;
      case 'more':
        return <Line key={key} {...place} words={moreWords(t, item.count)} lines={lines} onPress={(from) => onChoose(item.session, from)} />;
      case 'rest':
        return <Line key={key} {...place} words={t('command_center.news.more', item.sessions.length)} lines={lines} onPress={() => onMore(item.list)} />;
      case 'fold':
        return <Line key={key} {...place} words={joined(...totals(item.sessions).map(([state, count]) => countWords(t, state, count)))} lines={lines} open={item.open} onPress={() => onFold(item.machineId)} />;
    }
  };

  return (
    <View accessibilityLabel={t('command_center.map')} style={{ height: layout.height }}>
      {layout.boxes.map((spot) => {
        const { machineId, name } = spot.box;
        const items = layout.items.filter((item) => item.machineId === machineId);
        const shown = new Map(items.map((item) => [item.key, item]));
        return (
          <View key={machineId} testID="center-machine" accessibilityLabel={name} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            <Box spot={spot} lines={lines} />
            {layout.lines.map((line) => {
              const end = shown.get(line.to);
              return end ? <Tie key={line.key} line={line} dim={!lights(lit, end)} /> : null;
            })}
            {items.map(draw)}
          </View>
        );
      })}
    </View>
  );
}

function Box({ spot: { box, head, left, top, width, height }, lines }: { spot: BoxSpot; lines: number }) {
  const t = useT();
  const near = box.connection === 'connected';
  return (
    <>
      <View pointerEvents="none" style={[styles.box, { left, top, width, height }]} />
      <View pointerEvents="none" style={[styles.head, lines > 1 && styles.stacked, { left: left + space.inset, top, width: width - 2 * space.inset, height: head }]}>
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
    </>
  );
}

function Tie({ line: { points }, dim }: { line: MapLine; dim: boolean }) {
  const [[x, from], [, to], [end]] = points;
  return <View pointerEvents="none" style={[styles.tie, { left: x, top: from, width: end - x, height: to - from }, dim && styles.dim]} />;
}

function Line({ dim, words, lines, open, onPress, ...spot }: Spot & { dim: boolean; words: string; lines: number; open?: boolean; onPress(from: Pressed): void }) {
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
      style={({ pressed }) => [styles.line, pressed && styles.pressed, spot, dim && styles.dim]}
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
    box: { position: 'absolute', borderRadius: radius.panel, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.panel },
    head: { position: 'absolute', flexDirection: 'row', alignItems: 'center', columnGap: space.gap },
    stacked: { flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center' },
    machine: { flexShrink: 1, color: colors.fg, fontSize: type.title, fontWeight: '600' },
    facts: { flexShrink: 0, maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 5 },
    fills: { flexGrow: 1 },
    dot: { width: 6, height: 6, borderRadius: 3, marginLeft: 'auto' },
    quiet: { color: colors.muted, fontSize: type.tab },
    shrinks: { flexShrink: 1 },
    tie: { position: 'absolute', borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: 7, borderColor: colors.borderStrong },
    dim: { opacity: DIM },
    line: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.gap, borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    hollow: { width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: colors.muted },
    does: { color: colors.fg, fontSize: type.tab, textDecorationLine: 'underline' },
  }),
);
