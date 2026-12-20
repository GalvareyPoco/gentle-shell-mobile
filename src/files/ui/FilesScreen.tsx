import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { breadcrumb, parentPath } from '../../conversation/ui/paths';
import { formatCount, useT } from '../../i18n';
import type { RelayClient } from '../../relay/client';
import { colors, radius, space, touch, type } from '../../theme';
import { Button, styles as common } from '../../ui/common';
import { Icon } from '../../ui/Icon';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { useAsync } from '../../ui/useAsync';
import { childPath, sortEntries } from '../view';
import { themed, useTheme } from '../../theme/store';

export interface FilesScreenProps {
  machineId: string;
  path?: string;
  onOpenFile(path: string): void;
}

export function FilesScreen({ machineId, path, onOpenFile }: FilesScreenProps) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="files" unavailable={t('native.files.files_unavailable')} icon="folder">
      {(client) => <Browser client={client} start={path} onOpenFile={onOpenFile} />}
    </MachineGate>
  );
}

function Browser({ client, start, onOpenFile }: { client: RelayClient; start?: string; onOpenFile(path: string): void }) {
  useTheme();
  const t = useT();
  const [path, setPath] = useState<string | null>(start ?? null);
  // `fs_list` takes absolute folders: the home comes from `browse`.
  const home = useAsync(async () => (start ? start : (await client.browse('~')).path), [client, start]);
  const where = path ?? home.data;
  const listing = useAsync(async () => (where ? client.fsList(where) : null), [client, where]);
  const parent = parentPath(where);
  const entries = sortEntries(listing.data?.entries ?? []);
  const error = home.error || listing.error;

  return (
    <View style={common.screen}>
      <View style={styles.where}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crumbs} style={{ flex: 1 }}>
          {where
            ? breadcrumb(where).map((crumb, i, all) => (
                <View key={crumb.path} style={styles.crumbItem}>
                  {i > 0 ? <Icon name="chev" color={colors.faint} size={11} /> : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={t('native.files.go_to', { name: crumb.label })} disabled={i === all.length - 1} onPress={() => setPath(crumb.path)} hitSlop={6}>
                    <Text style={[styles.crumb, i === all.length - 1 && styles.here]}>{crumb.label}</Text>
                  </Pressable>
                </View>
              ))
            : null}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('native.files.up')}
          accessibilityState={{ disabled: !parent }}
          disabled={!parent}
          onPress={() => parent && setPath(parent)}
          style={[styles.up, !parent && { opacity: 0.45 }]}
        >
          <Icon name="up" color={colors.fg} size={14} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {error ? (
          <View style={styles.status}>
            <Text accessibilityRole="alert" style={styles.error}>{t('native.files.read_folder_failed', { error })}</Text>
            <Button label={t('session.view.try_again')} onPress={() => (home.error ? home.reload() : listing.reload())} />
          </View>
        ) : listing.loading || !listing.data ? (
          <View style={styles.status}>
            <Spinner color={colors.muted} size={14} />
            <Text style={styles.muted}>{t('native.files.reading_folder')}</Text>
          </View>
        ) : entries.length === 0 ? (
          <Text style={styles.muted}>{t('native.files.empty_folder')}</Text>
        ) : (
          entries.map((entry) => {
            const label = [entry.name, t(entry.isDir ? 'native.files.kind.folder' : 'files.changes.file.one'), entry.hidden ? t('native.files.hidden') : null, entry.ignored ? t('native.files.ignored') : null].filter(Boolean).join(', ');
            const open = () => (entry.isDir ? setPath(childPath(where!, entry.name)) : onOpenFile(childPath(where!, entry.name)));
            return (
              <Pressable
                key={entry.name}
                testID="fs-entry"
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={open}
                style={({ pressed }) => [styles.entry, pressed && { backgroundColor: colors.surfaceHover }, (entry.hidden || entry.ignored) && styles.faint]}
              >
                <Icon name={entry.isDir ? 'folder' : 'file'} color={entry.isDir ? colors.accent : colors.muted} size={16} />
                <Text style={styles.name} numberOfLines={1}>
                  {entry.name}
                </Text>
                {entry.isDir ? <Icon name="chev" color={colors.faint} size={14} /> : null}
              </Pressable>
            );
          })
        )}
        {listing.data?.truncated ? <Text style={styles.muted}>{t('native.files.more_entries', { n: formatCount(5000) })}</Text> : null}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  where: { flexDirection: 'row', alignItems: 'center', gap: space.gap, padding: space.gap, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  crumbs: { alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  crumbItem: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  crumb: { color: colors.muted, fontFamily: type.monoFamily, fontSize: type.tab, paddingVertical: 6, paddingHorizontal: 2 },
  here: { color: colors.fg, fontWeight: '600' },
  up: { width: 40, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row, backgroundColor: colors.surfaceHover, borderWidth: 1, borderColor: colors.border },
  list: { padding: space.gap, gap: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.gap, padding: space.inset, flexWrap: 'wrap' },
  muted: { color: colors.muted, fontSize: type.tab, padding: space.inset },
  error: { color: colors.danger, fontSize: type.tab },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingHorizontal: space.inset, borderRadius: radius.row },
  faint: { opacity: 0.6 },
  name: { flex: 1, color: colors.fg, fontSize: type.body },
}));
