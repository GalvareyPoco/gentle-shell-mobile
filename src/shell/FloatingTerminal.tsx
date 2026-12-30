import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, growthIn, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import type { TerminalScreenProps } from '../terminal/ui/TerminalScreen';
import { Ico } from '../ui/Lucide';
import { Scrim } from '../ui/Scrim';
import type { OpenScreen } from './routes';

export interface FloatingShell {
  id: number;
  machineId: string;
  cwd?: string;
  terminal: string | null;
  title: string;
}

export const FLOATING_MAX_WIDTH = 704;
const THUMB = 32;

export interface FloatingTerminalCardProps {
  shell: FloatingShell;
  onHide(): void;
  onTerminal(terminal: string): void;
  onEnded(): void;
  onOpen?: OpenScreen;
}

export function FloatingTerminalCard({ shell, onHide, onTerminal, onEnded, onOpen }: FloatingTerminalCardProps) {
  useTheme();
  return (
    <View style={styles.layer} pointerEvents="box-none">
      <Scrim testID="floating-terminal-scrim" onPress={onHide} />
      <View testID="floating-terminal" style={styles.card}>
        <LazyTerminal
          key={shell.id}
          machineId={shell.machineId}
          cwd={shell.terminal ? undefined : shell.cwd}
          terminal={shell.terminal ?? undefined}
          floating={{ slot: `floating-${shell.id}`, title: shell.title, onHide, onTerminal, onEnded }}
          onOpen={onOpen}
        />
      </View>
    </View>
  );
}

function LazyTerminal(props: TerminalScreenProps) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TerminalScreen } = require('../terminal/ui/TerminalScreen') as typeof import('../terminal/ui/TerminalScreen');
  return <TerminalScreen {...props} />;
}

export function TerminalThumbnails({ shells, onShow }: { shells: readonly FloatingShell[]; onShow(id: number): void }) {
  useTheme();
  const t = useT();
  return (
    <View testID="terminal-thumbnails" accessibilityLabel={t('native.terminal.minimised')} style={styles.strip}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs}>
        {shells.map((s) => (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityLabel={t('native.terminal.show_floating', { title: s.title })}
            onPress={() => onShow(s.id)}
            style={({ pressed }) => [styles.thumb, pressed && styles.pressed]}
          >
            <View style={styles.screenlet}>
              <Ico name="square-terminal" color={colors.accent} size={14} />
            </View>
            <Text style={styles.thumbTitle} numberOfLines={1} maxFontSizeMultiplier={growthIn(THUMB - 2, type.meta)}>
              {s.title}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', padding: 12 },
  card: {
    width: '100%',
    maxWidth: FLOATING_MAX_WIDTH,
    height: '45%',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.panelEdge,
    backgroundColor: colors.popover,
    overflow: 'hidden',
  },
  strip: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.panel },
  thumbs: { flexDirection: 'row', gap: 6, paddingHorizontal: 8, paddingVertical: 6 },
  thumb: { flexDirection: 'row', alignItems: 'center', gap: 6, height: THUMB, maxWidth: 220, paddingLeft: 4, paddingRight: 10, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well },
  pressed: { backgroundColor: colors.surfaceHover },
  screenlet: { width: 32, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 5, backgroundColor: colors.popover },
  thumbTitle: { flexShrink: 1, color: colors.fg, fontSize: type.meta },
}));
