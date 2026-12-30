import { useEffect, useRef, useState, useSyncExternalStore, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Ico } from '../../ui/Lucide';
import { useExtras } from '../extras';
import type { FieldProps } from '../Field';
import { oneLine } from '../text';

const SEND = 32;
const TITLE_LETTERS = 48;

export type WriteCardProps = Omit<FieldProps, 'target' | 'onTarget'> & { to: { name: string; onPress(): void } | null };

export function WriteCard({ talk, draft, title, to, answers, aboutSubagent, sending, unseenBy, onSend, ...showing }: WriteCardProps) {
  useTheme();
  const t = useT();
  const [focused, setFocused] = useState(false);
  const text = useSyncExternalStore(talk.subscribe, () => talk.text(draft));
  useEffect(() => talk.receives(draft), [talk, draft]);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const { above, attach, mic, holds, waits, onSelect } = useExtras({ talk, draft, sending, unseenBy, input, ...showing });
  const hintFor = (name: string) => t(aboutSubagent ? 'command_center.hint.subagent' : answers ? 'command_center.hint.answer' : 'command_center.hint.write', name);
  const off = sending || waits || !(text.trim() || holds);
  return (
    <View style={[styles.card, focused && styles.focused]}>
      {to ? (
        <Pressable testID="center-target" accessibilityRole="button" accessibilityLabel={to.name} accessibilityHint={t('command_center.target')} onPress={to.onPress} style={({ pressed }) => [styles.to, pressed && styles.pressed]}>
          <Text style={styles.toWord}>{t('native.center.to')}</Text>
          <Text style={styles.toName} numberOfLines={1}>
            {to.name}
          </Text>
          <Ico name="chevron-down" color={colors.muted} size={12} />
        </Pressable>
      ) : null}
      {above}
      <View style={styles.write}>
        <View style={styles.clip}>{attach}</View>
        <TextInput
          ref={input}
          testID="center-field"
          value={text}
          onChangeText={(next) => talk.write(draft, next)}
          onSelectionChange={(event) => onSelect(event.nativeEvent.selection)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          editable={!sending}
          multiline
          placeholder={title === null ? t('command_center.placeholder') : hintFor(oneLine(title, TITLE_LETTERS))}
          accessibilityLabel={title === null ? t('command_center.question') : hintFor(title)}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          style={[styles.input, sending && styles.going]}
        />
        {mic}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(answers ? 'command_center.answer' : 'command_center.send')}
          accessibilityState={{ disabled: off }}
          disabled={off}
          onPress={onSend}
          style={({ pressed }) => [styles.reach, pressed && styles.sendPressed, off && styles.off]}
        >
          <View style={styles.send}>
            <Ico name="arrow-up" color={colors.onAccent} size={16} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    card: {
      paddingLeft: space.inset,
      paddingRight: space.gutter,
      paddingVertical: space.gutter,
      borderRadius: radius.card,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      shadowColor: '#000000',
      shadowOpacity: 0.25,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    focused: { borderColor: alpha(colors.accent, 0.45) },
    to: { flexDirection: 'row', alignItems: 'center', gap: space.gutter, minHeight: touch, borderRadius: radius.row },
    toWord: { color: colors.muted, fontSize: type.tab },
    toName: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
    pressed: { backgroundColor: colors.surfaceHover },
    write: { flexDirection: 'row', alignItems: 'flex-end' },
    clip: { marginLeft: -space.inset },
    input: { flex: 1, minWidth: 0, minHeight: touch, maxHeight: 132, paddingHorizontal: 0, paddingVertical: 11, color: colors.fg, fontSize: type.body, lineHeight: type.body * 1.5, textAlignVertical: 'top' },
    going: { color: colors.muted },
    reach: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center' },
    send: { width: SEND, height: SEND, borderRadius: SEND / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    sendPressed: { opacity: 0.85 },
    off: { opacity: 0.45 },
  }),
);
