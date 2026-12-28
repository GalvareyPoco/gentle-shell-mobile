import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useT } from '../i18n';
import type { SessionTodo } from '../relay/protocol';
import { alpha, colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { SectionLabel } from '../ui/common';
import { fillEach } from './words';

const PART = 30;

export function Some<T>({ items, first = PART, children }: { items: readonly T[]; first?: number; children(item: T, index: number): ReactNode }) {
  useTheme();
  const t = useT();
  const [most, setMost] = useState(first);
  const hidden = items.length - most;
  const label = t('command_center.news.more', hidden);
  return (
    <>
      {items.slice(0, most).map(children)}
      {hidden > 0 ? (
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setMost(most + PART)} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <Text style={styles.moreText}>{label}</Text>
        </Pressable>
      ) : null}
    </>
  );
}

export function Heading({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return <SectionLabel style={[styles.heading, style]}>{children}</SectionLabel>;
}

export function NumberBadge({ number }: { number: number }) {
  useTheme();
  return (
    <View style={styles.badge}>
      <Text style={styles.number}>{number}</Text>
    </View>
  );
}

const TODO_PARTS = 12;

export function TodoLine({ todo }: { todo: SessionTodo }) {
  useTheme();
  const t = useT();
  const { done, doing, total, now } = todo;
  const [full, half] = [colors.petal, alpha(colors.petal, 0.45)];
  return (
    <View style={styles.todo}>
      <View style={styles.bar}>
        {total > TODO_PARTS ? (
          <View testID="center-todo-part" style={[styles.whole, { backgroundColor: styles.left.backgroundColor }]}>
            <View style={{ flex: done, backgroundColor: full }} />
            <View style={{ flex: doing, backgroundColor: half }} />
            <View style={{ flex: total - done - doing }} />
          </View>
        ) : (
          Array.from({ length: total }, (_, i) => <View key={i} testID="center-todo-part" style={[styles.part, styles.left, i < done + doing && { backgroundColor: i < done ? full : half }]} />)
        )}
      </View>
      <View style={styles.todoWords}>
        <Text style={styles.now} numberOfLines={1}>
          {now ?? ''}
        </Text>
        <Text style={styles.count}>{fillEach(t('command_center.tasks.done'), done, total)}</Text>
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    more: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.inset, borderRadius: radius.row },
    pressed: { backgroundColor: colors.surfaceHover },
    moreText: { color: colors.muted, fontSize: type.tab, fontWeight: '500' },
    heading: { paddingTop: space.gap },
    badge: { minWidth: 22, minHeight: 22, paddingHorizontal: 5, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.warning },
    todo: { width: '100%', gap: 4 },
    bar: { flexDirection: 'row', gap: 3, height: 4 },
    part: { flex: 1, borderRadius: radius.pill },
    left: { backgroundColor: alpha(colors.fg, 0.12) },
    whole: { flex: 1, flexDirection: 'row', borderRadius: radius.pill, overflow: 'hidden' },
    todoWords: { flexDirection: 'row', gap: space.gap },
    now: { flex: 1, color: colors.fg, fontSize: type.tab },
    count: { color: colors.muted, fontSize: type.tab },
    number: { color: colors.onAccent, fontSize: type.tab, fontWeight: '700' },
  }),
);
