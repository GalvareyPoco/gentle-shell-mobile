import { useContext, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { colors, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Copyable, HeldText } from '../../ui/Copyable';
import { formatDuration } from '../display';
import { ThoughtClockContext, useExpanded, useNow } from './hooks';
import { themed, useTheme } from '../../theme/store';


export function ThoughtRow({ id, text, live }: { id: string; text: string; live: boolean }) {
  useTheme();
  const t = useT();
  const [flipped, toggle] = useExpanded(id);
  const open = live !== flipped;
  const clock = useContext(ThoughtClockContext);
  const now = useNow(1000, live);
  const span = useSyncExternalStore(clock.subscribe, () => clock.span(id));
  const elapsed = span ? Math.max(0, (span.end ?? now) - span.start) : null;
  const label = live ? t('session.view.thinking') : t('session.view.thought');
  return (
    <View style={styles.wrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        hitSlop={8}
        style={styles.row}
      >
        <Text style={[styles.star, { color: live ? colors.info : colors.faint }]}>✳</Text>
        <Text style={styles.label}>{label}</Text>
        {elapsed != null ? <Text style={styles.time}>{formatDuration(elapsed)}</Text> : null}
        <Glyph name={open ? 'chevron-up' : 'chevron-down'} color={colors.faint} size={12} />
      </Pressable>
      {open && text.trim() ? (
        <Copyable text={text.trim()}>
          <HeldText style={styles.thought}>{text.trim()}</HeldText>
        </Copyable>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 28 },
  star: { fontSize: 13 },
  label: { color: colors.muted, fontSize: 13, fontStyle: 'italic' },
  time: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
  thought: { marginLeft: 5, paddingLeft: 12, color: colors.muted, fontSize: 13, fontStyle: 'italic', lineHeight: 13 * 1.55 },
}));
