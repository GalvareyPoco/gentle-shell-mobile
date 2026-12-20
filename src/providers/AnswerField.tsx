// A sign-in answer (API key, code) lives only in this component's state: sent once, then cleared;
// never logged or stored.

import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { colors, field, space, type } from '../theme';
import { Button } from '../ui/common';
import { themed, useTheme } from '../theme/store';

export const ANSWER_MAX_LENGTH = 65536;

export function AnswerField({ message, placeholder, masked, onSubmit }: { message: string; placeholder: string | null; masked: boolean; onSubmit(value: string): void }) {
  useTheme();
  const t = useT();
  const [value, setValue] = useState('');
  const sent = useRef(false);
  const live = useRef(true);
  const active = useRef(true);
  /** Bumped each time the field is cleared: a Paste begun before it is stale. */
  const clears = useRef(0);

  useEffect(() => {
    live.current = true;
    const sub = AppState.addEventListener('change', (state) => {
      active.current = state === 'active';
      if (state !== 'active') {
        clears.current += 1;
        setValue('');
      }
    });
    return () => {
      live.current = false;
      sub?.remove();
    };
  }, []);

  const submit = () => {
    if (sent.current) return;
    sent.current = true;
    const answer = value.trim();
    clears.current += 1;
    setValue('');
    onSubmit(answer);
  };

  const paste = () => {
    const asked = clears.current;
    void Clipboard.getStringAsync().then(
      (text) => {
        if (!live.current || sent.current || !active.current || clears.current !== asked || typeof text !== 'string') return;
        setValue(text.slice(0, ANSWER_MAX_LENGTH));
      },
      () => undefined,
    );
  };

  return (
    <View style={styles.root}>
      <Text style={styles.message}>{message}</Text>
      {placeholder ? <Text style={styles.placeholder}>{placeholder}</Text> : null}
      <View style={styles.row}>
        <TextInput
          accessibilityLabel={message}
          value={value}
          onChangeText={setValue}
          onSubmitEditing={submit}
          secureTextEntry={masked}
          autoComplete="off"
          importantForAutofill="no"
          textContentType="none"
          autoCorrect={false}
          autoCapitalize="none"
          spellCheck={false}
          returnKeyType="go"
          maxLength={ANSWER_MAX_LENGTH}
          style={[field(), styles.input]}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
        />
      </View>
      <View style={styles.row}>
        <Button small label={t('files.tree.menu_paste')} onPress={paste} />
        <Button kind="primary" label={t('providers.flow.continue')} onPress={submit} />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  root: { gap: space.gap },
  message: { color: colors.fg, fontSize: type.body },
  placeholder: { color: colors.faint, fontSize: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  input: { flex: 1, minHeight: 40, color: colors.fg, fontSize: type.body, fontFamily: type.monoFamily },
}));
