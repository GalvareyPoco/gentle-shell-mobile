import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, space, type } from '../theme';
import { BottomSheet } from './BottomSheet';
import { Button } from './common';
import { themed, useTheme } from '../theme/store';

export interface ConfirmSheetProps {
  title: string;
  body: string;
  confirm: string;
  kind?: 'danger' | 'primary';
  busy?: boolean;
  error?: string;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmSheet({ title, body, confirm, kind = 'danger', busy, error, onConfirm, onCancel }: ConfirmSheetProps) {
  useTheme();
  const t = useT();
  return (
    <BottomSheet title={title} onClose={onCancel}>
      <Text style={styles.body}>{body}</Text>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button kind={kind} label={busy ? `${confirm}…` : confirm} accessibilityLabel={confirm} disabled={busy} onPress={onConfirm} />
        <Button kind="secondary" label={t('session.dialogs.cancel')} onPress={onCancel} />
      </View>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  body: { color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.5 },
  error: { color: colors.danger, fontSize: type.tab },
  actions: { gap: space.gap, marginTop: space.gap },
}));
