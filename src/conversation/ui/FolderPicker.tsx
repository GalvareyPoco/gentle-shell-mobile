import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import type { RelayClient } from '../../relay/client';
import { unanswered } from '../../relay/errors';
import type { FolderEntry } from '../../relay/protocol';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { Button, styles as common } from '../../ui/common';
import { Ico } from '../../ui/Lucide';
import { Spinner } from '../../ui/motion';
import { basename } from './format';
import { breadcrumb, joinPath, parentPath } from './paths';
import { themed, useTheme } from '../../theme/store';

export interface FolderPickerProps {
  relay: Pick<RelayClient, 'browse' | 'open'>;
  machineName: string;
  start?: string;
  onBrowsed?(path: string, asked: string): void;
  onUnread?(asked: string, why: string): void;
  onOpened(sessionId: string, cwd: string): void;
}

interface BrowseState {
  path: string | null;
  entries: FolderEntry[] | null;
  loading: boolean;
  error: string;
}

const HOME = '~';

const byName = (a: FolderEntry, b: FolderEntry) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

function foldersFirst(all: readonly FolderEntry[]): FolderEntry[] {
  const visible = all.filter((e) => e.name && !e.name.startsWith('.'));
  return [...visible.filter((e) => e.dir).sort(byName), ...visible.filter((e) => !e.dir).sort(byName)];
}

export function FolderPicker({ relay, machineName, start: startsAt = HOME, onBrowsed, onUnread, onOpened }: FolderPickerProps) {
  useTheme();
  const t = useT();
  const [start] = useState(startsAt);
  const told = useRef({ onBrowsed, onUnread });
  useEffect(() => {
    told.current = { onBrowsed, onUnread };
  }, [onBrowsed, onUnread]);
  const [pick, setPick] = useState<BrowseState>({ path: null, entries: null, loading: true, error: '' });
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState('');
  const seq = useRef(0);
  const crumbs = useRef<ComponentRef<typeof ScrollView>>(null);
  const showCurrent = () => crumbs.current?.scrollToEnd({ animated: false });

  const read = useCallback(
    (path: string): void => {
      const mine = ++seq.current;
      relay.browse(path).then(
        (folder) => {
          if (mine !== seq.current) return;
          setPick({ path: folder.path, entries: folder.entries, loading: false, error: '' });
          told.current.onBrowsed?.(folder.path, path);
        },
        (error: unknown) => {
          if (mine !== seq.current) return;
          const why = error instanceof Error ? error.message : String(error);
          setPick((p) => ({ ...p, loading: false, error: why }));
          if (!unanswered(error)) told.current.onUnread?.(path, why);
        },
      );
    },
    [relay],
  );

  const browse = (path: string) => {
    setPick((p) => ({ ...p, loading: true, error: '' }));
    read(path);
  };

  useEffect(() => {
    read(start);
    const asked = seq;
    return () => {
      asked.current++;
    };
  }, [read, start]);

  const open = async () => {
    if (!pick.path || pick.loading || opening) return;
    setOpening(true);
    setOpenError('');
    try {
      const session = await relay.open(pick.path);
      if (!session) throw new Error(t('native.folder.no_session', { machine: machineName }));
      onOpened(session, pick.path);
    } catch (error) {
      setOpenError(t('native.shell.start_failed', { error: error instanceof Error ? error.message : String(error) }));
    }
    setOpening(false);
  };

  const entries = foldersFirst(pick.entries ?? []);
  const parent = parentPath(pick.path);
  const ready = !!pick.path && !pick.loading;

  return (
    <View style={styles.wrap}>
      <Text style={[common.eyebrow, styles.label]}>{t('bots.new.folder', machineName)}</Text>
      <View style={styles.where}>
        <ScrollView
          ref={crumbs}
          testID="folder-path"
          horizontal
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={showCurrent}
          onLayout={showCurrent}
          contentContainerStyle={styles.crumbs}
          style={styles.crumbScroll}
        >
          {pick.path ? (
            breadcrumb(pick.path).map((crumb, i, all) => (
              <View key={crumb.path} style={styles.crumbItem}>
                {i > 0 ? <Ico name="chevron-right" color={colors.faint} size={11} /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('native.folder.go_to', { name: crumb.label })}
                  disabled={pick.loading || i === all.length - 1}
                  onPress={() => browse(crumb.path)}
                  hitSlop={6}
                >
                  <Text style={[styles.crumb, i === all.length - 1 && styles.crumbHere]}>{crumb.label}</Text>
                </Pressable>
              </View>
            ))
          ) : (
            <Text style={styles.crumb}>{start}</Text>
          )}
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('native.folder.up_one')}
          accessibilityState={{ disabled: !parent || pick.loading }}
          disabled={!parent || pick.loading}
          onPress={() => parent && browse(parent)}
          style={({ pressed }) => [styles.up, pressed && { backgroundColor: colors.raised }, (!parent || pick.loading) && styles.off]}
        >
          <Ico name="arrow-up" color={colors.fg} size={14} />
          <Text style={styles.upText}>{t('phone.bots.new_folder_up')}</Text>
        </Pressable>
      </View>

      <ScrollView testID="folder-list" nestedScrollEnabled style={styles.list} contentContainerStyle={styles.listContent}>
        {pick.loading ? (
          <View style={styles.status} accessibilityRole="progressbar">
            <Spinner color={colors.muted} size={14} />
            <Text style={styles.statusText}>{t('phone.bots.new_folder_loading')}</Text>
          </View>
        ) : pick.error ? (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.error}>{t('native.folder.read_failed', { error: pick.error })}</Text>
            <Button label={t('session.view.try_again')} onPress={() => browse(pick.path ?? start)} />
            {!pick.path && start !== HOME ? <Button label={t('native.folder.choose_another')} onPress={() => browse(HOME)} /> : null}
          </View>
        ) : entries.length ? (
          entries.map((entry) =>
            entry.dir ? (
              <Pressable
                key={entry.name}
                testID="folder-entry"
                accessibilityRole="button"
                accessibilityLabel={[entry.name, t('native.files.kind.folder'), entry.repo ? t('native.folder.repository') : ''].filter(Boolean).join(', ')}
                onPress={() => pick.path && browse(joinPath(pick.path, entry.name))}
                style={({ pressed }) => [styles.entry, pressed && { backgroundColor: colors.surfaceHover }]}
              >
                <Ico name="folder" color={entry.repo ? colors.accent : colors.muted} size={14} />
                <Text style={styles.name} numberOfLines={1}>
                  {entry.name}
                </Text>
                {entry.repo ? (
                  <View style={styles.tag}>
                    <Text style={styles.tagText}>{t('native.folder.repo_tag')}</Text>
                  </View>
                ) : null}
                <Ico name="chevron-right" color={colors.faint} size={14} />
              </Pressable>
            ) : (
              <View key={entry.name} testID="folder-entry" accessible accessibilityLabel={`${entry.name}, ${t('files.changes.file.one')}`} style={[styles.entry, styles.file]}>
                <Ico name="file" color={colors.faint} size={14} />
                <Text style={[styles.name, styles.fileName]} numberOfLines={1}>
                  {entry.name}
                </Text>
              </View>
            ),
          )
        ) : (
          <Text style={styles.statusText}>{t('phone.bots.new_folder_empty')}</Text>
        )}
      </ScrollView>

      <View style={styles.foot}>
        {openError ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {openError}
          </Text>
        ) : null}
        <Button
          kind="primary"
          label={opening ? t('phone.bots.starting') : ready ? `${t('explorer.open_here')} · ${basename(pick.path)}` : t('explorer.open_here')}
          accessibilityLabel={ready ? t('native.folder.open_session_in', { name: basename(pick.path) }) : t('explorer.open_here')}
          disabled={!ready || opening}
          onPress={() => void open()}
        />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { flex: 1, gap: space.gap },
  label: { paddingHorizontal: space.inset, paddingTop: space.gap },
  where: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: space.gap },
  crumbScroll: { flex: 1 },
  crumbs: { alignItems: 'center', gap: 2, paddingHorizontal: 4 },
  crumbItem: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  crumb: { color: colors.muted, fontFamily: type.monoFamily, fontSize: type.tab, paddingVertical: 6, paddingHorizontal: 2 },
  crumbHere: { color: colors.fg, fontWeight: '600' },
  up: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 34,
    paddingHorizontal: space.inset,
    borderRadius: radius.row,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: alpha(colors.borderStrong, 0.8),
  },
  upText: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  off: { opacity: 0.45 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: space.gap, gap: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.gap, padding: space.inset },
  statusText: { color: colors.muted, fontSize: type.tab, padding: space.inset },
  errorBox: { gap: space.gap, padding: space.gap },
  error: { color: colors.danger, fontSize: type.tab },
  entry: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingHorizontal: space.inset, borderRadius: radius.row },
  file: { opacity: 0.7 },
  name: { flex: 1, color: colors.fg, fontSize: type.body },
  fileName: { color: colors.muted },
  tag: {
    paddingHorizontal: 6,
    height: 18,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: alpha(colors.accent, 0.14),
    borderWidth: 1,
    borderColor: alpha(colors.accent, 0.3),
  },
  tagText: { color: colors.accent, fontSize: type.meta, fontWeight: '700' },
  foot: { gap: space.gap, padding: space.gap, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
}));
