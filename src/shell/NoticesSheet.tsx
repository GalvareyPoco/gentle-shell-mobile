import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { ago } from '../inbox/grouping';
import { alpha, colors, space, type } from '../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { Ico } from '../ui/Lucide';
import { workColor } from '../ui/states';
import type { NoticeItem } from './notices';
import { themed, useTheme } from '../theme/store';

export function NoticesSheet({ items, onOpen, onClose }: { items: NoticeItem[]; onOpen(item: NoticeItem): void; onClose(): void }) {
  useTheme();
  const t = useT();
  const now = useNow(30_000);
  return (
    <BottomSheet title={t('notices.title')} label={t('native.notices.sheet')} onClose={onClose}>
      {items.length ? (
        <View style={styles.chipRow}>
          <Text style={styles.chip}>{`${items.length}${t('notices.unread_suffix')}`}</Text>
        </View>
      ) : null}
      {items.length === 0 ? (
        <View style={styles.empty}>
          <Ico name="bell-off" color={colors.faint} size={14} />
          <Text style={styles.emptyText}>{t('notices.empty')}</Text>
        </View>
      ) : (
        items.map((item) => {
          const color = workColor(item.kind);
          const title = item.session.title.trim() || t('native.session.untitled');
          const when = ago(item.session.since, now);
          return (
            <Pressable
              key={item.key}
              testID="notice-row"
              accessibilityRole="button"
              accessibilityLabel={`${title}: ${item.detail}`}
              onPress={() => onOpen(item)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={[styles.icon, { backgroundColor: alpha(color, 0.12) }]}>
                <Ico name={item.kind === 'needs' ? 'triangle-alert' : 'circle-x'} color={color} size={12} />
              </View>
              <View style={styles.text}>
                <Text style={styles.message} numberOfLines={2}>
                  {`${title} · ${item.detail}`}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {[item.machineName, when].filter(Boolean).join('  ·  ')}
                </Text>
              </View>
            </Pressable>
          );
        })
      )}
    </BottomSheet>
  );
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

const styles = themed(() => StyleSheet.create({
  chipRow: { flexDirection: 'row' },
  chip: {
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: alpha(colors.petal, 0.22),
    backgroundColor: alpha(colors.petal, 0.12),
    color: colors.petal,
    fontSize: type.meta,
  },
  empty: { alignItems: 'center', gap: space.gap, paddingVertical: 32 },
  emptyText: { color: colors.faint, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: space.gap, borderRadius: 8, minHeight: 44 },
  pressed: { backgroundColor: colors.surfaceHover },
  icon: { marginTop: 1, width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  message: { color: colors.fg, fontSize: 13, lineHeight: 18 },
  meta: { color: colors.faint, fontSize: 11.5 },
}));
