import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { alpha, colors } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { MODE_STYLE, MODE_WORDS } from '../chips';
import { ControlGlyph } from '../ControlGlyph';
import { PERMISSION_MODES, type PermissionMode, type PermissionState, type SessionControls } from '../controls';
import { IslandSheet } from '../IslandSheet';
import { useWriteCancel } from '../useWriteCancel';
import { TONE } from '../StatusIcons';
import { ErrorText } from './parts';
import { themed, useTheme } from '../../theme/store';

export function PermissionSheet({ controls, state, onClose }: { controls: SessionControls; state: PermissionState; onClose(): void }) {
  useTheme();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancel = useWriteCancel();
  // The check marks the default in force; a different live mode switches to it when the turn ends.
  const current = state.defaultMode;
  const pending = state.defaultMode !== state.mode ? state.defaultMode : null;

  const pick = async (mode: PermissionMode) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { persistError } = await controls.setPermission(mode, cancel());
      if (persistError) {
        setError(persistError);
        setBusy(false);
      } else onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <IslandSheet title={t('session.permissions.title')} onClose={onClose}>
      <View accessibilityRole="list" style={styles.list}>
        {PERMISSION_MODES.map((mode) => {
          const words = MODE_WORDS[mode];
          const color = TONE[MODE_STYLE[mode].tone];
          const on = mode === current;
          return (
            <Pressable
              key={mode}
              accessibilityRole="button"
              accessibilityLabel={on ? `${words.name}, ${t('sessions.row.current')}` : words.name}
              accessibilityState={{ selected: on, disabled: busy }}
              disabled={busy}
              onPress={() => void pick(mode)}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={[styles.iconBox, { backgroundColor: alpha(color, 0.12) }]}>
                <ControlGlyph name={MODE_STYLE[mode].glyph} color={color} size={14} />
              </View>
              <View style={styles.text}>
                <Text style={styles.name}>{words.name}</Text>
                <Text style={styles.description}>{words.description}</Text>
              </View>
              {on ? <Glyph name="check" color={colors.accent} size={14} /> : null}
            </Pressable>
          );
        })}
      </View>
      <Text style={styles.footer}>
        {pending ? `${t('session.permissions.switch_soon_start')} ${MODE_WORDS[pending].name} ${t('session.permissions.switch_when')}.` : t('session.permissions.applies_now')}
      </Text>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </IslandSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  list: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 12 },
  pressed: { backgroundColor: colors.surfaceHover },
  iconBox: { width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  text: { flex: 1, minWidth: 0 },
  name: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  description: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  footer: { color: colors.faint, fontSize: 11, paddingHorizontal: 8, paddingTop: 2 },
}));
