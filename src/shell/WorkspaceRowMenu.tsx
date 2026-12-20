import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import { colors, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { Ico } from '../ui/Lucide';

export function WorkspaceRowMenu({ name, onDelete, onClose }: { name: string; onDelete: (() => void) | null; onClose(): void }) {
  useTheme();
  const t = useT();
  return (
    <BottomSheet title={name} onClose={onClose}>
      <Pressable
        testID="workspace-delete"
        accessibilityRole="menuitem"
        accessibilityLabel={t('workspace.menu.delete' as TextKey)}
        accessibilityState={onDelete ? undefined : { disabled: true }}
        disabled={!onDelete}
        onPress={onDelete ?? undefined}
        style={({ pressed }) => [styles.menuRow, pressed && styles.pressed, !onDelete && styles.menuOff]}
      >
        <View style={styles.menuIcon}>
          <Ico name="x" color={colors.danger} size={14} />
        </View>
        <View style={styles.menuText}>
          <Text style={styles.menuLabel}>{t('workspace.menu.delete' as TextKey)}</Text>
          {onDelete ? null : <Text style={styles.menuDetail}>{t('native.workspace.delete.live' as TextKey)}</Text>}
        </View>
      </Pressable>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  // SidebarMenus.tsx's menu row: a two-line row at touch height, the icon in a well; faint when it can't act.
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: touch, paddingHorizontal: space.inset, paddingVertical: 6, borderRadius: 8 },
  menuOff: { opacity: 0.45 },
  menuIcon: { width: 26, height: 26, borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.well, alignItems: 'center', justifyContent: 'center' },
  menuText: { flex: 1, gap: 1 },
  menuLabel: { color: colors.fg, fontSize: type.body },
  menuDetail: { color: colors.muted, fontSize: 12 },
  pressed: { backgroundColor: colors.surfaceHover },
}));
