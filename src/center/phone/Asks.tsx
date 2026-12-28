import { useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ago } from '../../inbox/grouping';
import { card, colors, space, touch, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Ico } from '../../ui/Lucide';
import { NumberBadge, Some } from '../parts';
import type { CenterSession } from '../rules';
import { clean } from '../text';
import { joined, placeOf } from '../words';

const FIRST = 3;

export type Pressed = ComponentRef<typeof View> | null;

export interface AsksProps {
  asking: readonly CenterSession[];
  several: boolean;
  now: number;
  onChoose(session: CenterSession, from: Pressed): void;
}

export function Asks({ asking, several, now, onChoose }: AsksProps) {
  if (!asking.length) return null;
  return (
    <View style={styles.asks}>
      <Some items={asking} first={FIRST}>
        {(session, i) => <Ask key={session.key} session={session} number={i + 1} place={placeOf(session, several)} waits={ago(session.since, now)} onChoose={onChoose} />}
      </Some>
    </View>
  );
}

function Ask({ session, number, place, waits, onChoose }: { session: CenterSession; number: number; place: string; waits: string; onChoose: AsksProps['onChoose'] }) {
  useTheme();
  const me = useRef<Pressed>(null);
  const { title, question } = session;
  const asks = question ? clean(question.title).trim() : '';
  const from = asks ? joined(title, place) : place;
  return (
    <Pressable
      ref={me}
      testID="center-asks"
      accessibilityRole="button"
      accessibilityLabel={`${number}. ${[asks, title, place, waits].filter(Boolean).join(', ')}`}
      onPress={() => onChoose(session, me.current)}
      style={({ pressed }) => [styles.ask, pressed && styles.pressed]}
    >
      <NumberBadge number={number} />
      <View style={styles.words}>
        <Text style={styles.question} numberOfLines={2}>
          {asks || title}
        </Text>
        <View style={styles.about}>
          <Text style={[styles.quiet, styles.shrinks]} numberOfLines={1}>
            {from}
          </Text>
          {waits ? <Text style={styles.quiet}>{from ? ` · ${waits}` : waits}</Text> : null}
        </View>
      </View>
      <Ico name="chevron-right" color={colors.muted} size={16} />
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    asks: { gap: space.gap, paddingHorizontal: space.section },
    ask: { ...card(), flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: touch + space.section, paddingHorizontal: space.inset, paddingVertical: space.gap, borderColor: colors.warning },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { flex: 1, minWidth: 0, gap: 2 },
    question: { color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.4, fontWeight: '600' },
    about: { flexDirection: 'row' },
    quiet: { color: colors.muted, fontSize: type.tab },
    shrinks: { flexShrink: 1 },
  }),
);
