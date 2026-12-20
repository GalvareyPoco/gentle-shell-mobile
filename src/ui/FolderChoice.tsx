import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { FolderPicker } from '../conversation/ui/FolderPicker';
import type { RelayClient } from '../relay/client';
import { colors, space, type } from '../theme';
import { Button } from './common';
import { themed, useTheme } from '../theme/store';

export interface FolderChoiceProps {
  relay: Pick<RelayClient, 'browse'>;
  machineName: string;
  purpose: string;
  onPick(path: string): void;
  onCancel?: () => void;
}

export function FolderChoice({ relay, machineName, purpose, onPick, onCancel }: FolderChoiceProps) {
  useTheme();
  const t = useT();
  const picker = { browse: (path: string) => relay.browse(path), open: async (cwd: string) => cwd };
  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.hint}>{t('native.folder.choice_hint', { purpose })}</Text>
        {onCancel ? <Button kind="ghost" label={t('session.dialogs.cancel')} accessibilityLabel={t('native.folder.cancel_choosing')} onPress={onCancel} /> : null}
      </View>
      <FolderPicker relay={picker} machineName={machineName} onOpened={(_, cwd) => onPick(cwd)} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.inset, paddingTop: space.gap },
  hint: { flex: 1, color: colors.muted, fontSize: type.tab },
}));
