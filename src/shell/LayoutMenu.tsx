import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT } from '../i18n';
import { colors, island, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico, type IcoName } from '../ui/Lucide';
import { Scrim } from '../ui/Scrim';
import { useBackClose } from '../ui/useBackClose';
import { shortcutLabel, useHardwareKeyboard } from './keys';

const TITLE_BAR = 36;
const WIDTH = 280;

export interface LayoutMenuProps {
  top: number;
  title: string;
  onAgent(): void;
  onTerminal: (() => void) | null;
  onCloseTab(): void;
  onClose(): void;
}

export function LayoutMenu({ top, title, onAgent, onTerminal, onCloseTab, onClose }: LayoutMenuProps) {
  useTheme();
  const t = useT();
  useBackClose(onClose);
  const keyboard = useHardwareKeyboard();
  const platform = Platform.OS === 'ios' ? 'mac' : 'other';
  const { width } = useWindowDimensions();
  const act = (go: () => void) => () => {
    onClose();
    go();
  };
  const closeLabel = `${t('workspace.layout.close.prefix')} \u201c${title}\u201d`;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Scrim testID="layout-menu-scrim" onPress={onClose} />
      <View pointerEvents="box-none" style={[styles.place, { top: top + TITLE_BAR + 4, width: Math.min(WIDTH, width - 16) }]}>
        <View testID="layout-menu" accessibilityLabel={t('native.layout.label')} style={styles.menu}>
          <Entry icon="bot" label={t('shortcut.new_agent_tab')} detail={t('native.layout.agent_why')} keys={keyboard ? shortcutLabel(platform, 'newTab') : null} onPress={act(onAgent)} />
          {onTerminal ? (
            <Entry icon="square-terminal" label={t('workspace.floating_terminal.open')} detail={t('native.layout.terminal_why')} keys={keyboard ? shortcutLabel(platform, 'terminal') : null} onPress={act(onTerminal)} />
          ) : null}
          <View style={styles.separator} />
          <Entry icon="x" label={closeLabel} detail={t('native.layout.close_why')} keys={keyboard ? shortcutLabel(platform, 'closeTab') : null} danger onPress={act(onCloseTab)} />
        </View>
      </View>
    </View>
  );
}

function Entry({ icon, label, detail, keys, danger = false, onPress }: { icon: IcoName; label: string; detail: string; keys: string | null; danger?: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="menuitem" accessibilityLabel={label} accessibilityHint={detail} onPress={onPress} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
      <Ico name={icon} color={danger ? colors.danger : colors.muted} size={14} />
      <View style={styles.words}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.detail} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      {keys ? <Text style={styles.kbd}>{keys}</Text> : null}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  place: { position: 'absolute', right: 8 },
  menu: { ...island(), borderRadius: 10, padding: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  words: { flex: 1, minWidth: 0 },
  label: { color: colors.fg, fontSize: type.tab },
  detail: { color: colors.muted, fontSize: type.meta },
  kbd: { color: colors.muted, fontSize: type.meta, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
  separator: { height: 1, marginVertical: 4, backgroundColor: colors.border },
}));
