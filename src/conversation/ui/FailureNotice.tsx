import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { colors, space } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Notice } from '../../ui/common';
import type { Item, UserItem } from '../types';

export function messageToRetry(items: readonly Item[]): UserItem | null {
  const last = items.findLast((item) => item.kind === 'user');
  return last?.kind === 'user' && !last.images.length && last.text.trim() ? last : null;
}

export interface RetryLastProps {
  message: string | null;
  disabled: boolean;
  onRetry(message: string): Promise<void>;
}

export function FailureNotice({ why, ...retry }: RetryLastProps & { why: string }) {
  useTheme();
  return (
    <View testID="failure">
      <Notice bad icon="error">
        {why}
      </Notice>
      <View style={styles.beside}>
        <RetryLast {...retry} />
      </View>
    </View>
  );
}

export function RetryLast({ message, disabled, onRetry }: RetryLastProps) {
  useTheme();
  const t = useT();
  const sent = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const off = disabled || sending;
  const retry = async () => {
    if (message === null || sent.current) return;
    sent.current = true;
    setSending(true);
    setError('');
    try {
      await onRetry(message);
    } catch (e) {
      sent.current = false;
      setSending(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <>
      {message === null ? null : (
        <View style={styles.row}>
          <Text numberOfLines={2} style={styles.message}>
            {message}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('native.conversation.retry')}
            accessibilityHint={t('native.conversation.retry_hint')}
            accessibilityState={{ disabled: off }}
            disabled={off}
            onPress={() => void retry()}
            hitSlop={6}
            style={({ pressed }) => [styles.button, pressed && styles.pressed, off && styles.off]}
          >
            <Text style={styles.word}>{t('native.conversation.retry')}</Text>
          </Pressable>
        </View>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  beside: { gap: space.gap, paddingHorizontal: space.inset, paddingBottom: space.gap },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  message: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 13, lineHeight: 18 },
  button: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.5 },
  word: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 12 },
}));
