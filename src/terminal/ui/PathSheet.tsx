import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { RelayClient } from '../../relay/client';
import { colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/common';
import { Spinner } from '../../ui/motion';
import { useAsync } from '../../ui/useAsync';
import { resolvePath, type ResolvedPath } from '../resolvePath';
import { hasHiddenCharacters, shownPath } from '../shownPath';

export interface TappedPath {
  path: string;
  line?: number;
  column?: number;
}

export interface PathSheetProps {
  client: RelayClient;
  machineName: string;
  terminal: string;
  tapped: TappedPath;
  onOpen(found: { kind: 'file' | 'folder'; path: string }): void;
  onClose(): void;
}

export function PathSheet(props: PathSheetProps) {
  useTheme();
  const t = useT();
  const { client, machineName, tapped, onClose } = props;
  if (client.capabilities.files) return <Lookup {...props} />;
  return (
    <BottomSheet title={t('native.files.files_unavailable')} onClose={onClose}>
      <PathText path={tapped.path} />
      <Text style={styles.body}>{t('native.machines.server_lacks', { name: machineName })}</Text>
      <Dismiss onClose={onClose} />
    </BottomSheet>
  );
}

function Lookup({ client, machineName, terminal, tapped, onOpen, onClose }: PathSheetProps) {
  useTheme();
  const t = useT();
  const { path, line, column } = tapped;
  const lookup = useAsync<ResolvedPath>(() => resolvePath(client, terminal, path), [client, terminal, path]);
  if (lookup.loading || lookup.error || !lookup.data) {
    return (
      <BottomSheet title={t('native.terminal_path.title')} onClose={onClose}>
        <PathText path={path} />
        {lookup.loading ? (
          <View style={styles.row}>
            <Spinner color={colors.muted} size={14} />
            <Text style={styles.body}>{t('native.terminal_path.looking', { machine: machineName })}</Text>
          </View>
        ) : (
          <Text accessibilityRole="alert" style={styles.error}>
            {t('native.terminal_path.failed', { error: shownPath(lookup.error) })}
          </Text>
        )}
        <View style={styles.actions}>
          {lookup.loading ? null : <Button label={t('session.view.try_again')} onPress={lookup.reload} />}
          <Button label={t('session.dialogs.cancel')} onPress={onClose} />
        </View>
      </BottomSheet>
    );
  }
  const found = lookup.data;
  if (found.kind === 'missing') {
    return (
      <BottomSheet title={t('native.terminal_path.not_found')} onClose={onClose}>
        <Text style={styles.body}>{t('native.terminal_path.looked')}</Text>
        {found.looked.map((place) => (
          <PathText key={place} path={place} />
        ))}
        <Dismiss onClose={onClose} />
      </BottomSheet>
    );
  }
  if (found.kind === 'other') {
    return (
      <BottomSheet title={t('native.terminal_path.not_opened')} onClose={onClose}>
        <PathText path={found.path} />
        <Text style={styles.body}>{t('native.terminal_path.other')}</Text>
        <Dismiss onClose={onClose} />
      </BottomSheet>
    );
  }
  const { kind } = found;
  return (
    <BottomSheet title={t(kind === 'file' ? 'native.terminal_path.open_file' : 'native.terminal_path.open_folder')} onClose={onClose}>
      <PathText path={found.path} />
      {kind === 'file' && line ? (
        <Text style={styles.body}>{column ? t('native.terminal_path.line_column', { line, column }) : t('native.terminal_path.line', { line })}</Text>
      ) : null}
      <View style={styles.actions}>
        <Button kind="primary" label={t('native.terminal_path.open')} onPress={() => onOpen({ kind, path: found.path })} />
        <Button label={t('session.dialogs.cancel')} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

function PathText({ path }: { path: string }) {
  useTheme();
  const t = useT();
  return (
    <>
      <Text selectable style={styles.path}>
        {shownPath(path)}
      </Text>
      {hasHiddenCharacters(path) ? <Text style={styles.warning}>{t('native.terminal_path.hidden')}</Text> : null}
    </>
  );
}

function Dismiss({ onClose }: { onClose(): void }) {
  const t = useT();
  return (
    <View style={styles.actions}>
      <Button label={t('native.common.ok')} onPress={onClose} />
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  body: { flexShrink: 1, color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.5 },
  path: { color: colors.fg, fontSize: type.mono, fontFamily: type.monoFamily },
  warning: { color: colors.warning, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.body },
  actions: { gap: space.gap, marginTop: space.gap },
}));
