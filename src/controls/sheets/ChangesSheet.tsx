import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { basename } from '../../conversation/ui/format';
import { alpha, colors, radius, space, touch, type } from '../../theme';
import { IslandSheet } from '../IslandSheet';
import { Icon } from '../../ui/Icon';
import type { ChangedFile, Changes, SessionControls } from '../controls';
import { DiffView } from '../DiffView';
import { ErrorText, Eyebrow, Hint, Loading, message } from './parts';
import { themed, useTheme } from '../../theme/store';

type Diff = { state: 'loading' } | { state: 'ok'; diff: string; truncated: boolean } | { state: 'error'; error: string };

const keyOf = (f: ChangedFile) => `${f.root}\n${f.path}`;
const STATUS_COLOR: Record<string, string> = themed(() => ({ added: colors.success, deleted: colors.error, renamed: colors.info, untracked: colors.success }));

export function ChangesSheet({ controls, changes, onClose }: { controls: SessionControls; changes: Changes; onClose(): void }) {
  useTheme();
  const t = useT();
  const [diffs, setDiffs] = useState<Record<string, Diff | undefined>>({});

  useEffect(() => {
    void controls.readChanges();
  }, [controls]);

  const toggle = async (file: ChangedFile) => {
    const key = keyOf(file);
    if (diffs[key]) {
      setDiffs((now) => ({ ...now, [key]: undefined }));
      return;
    }
    setDiffs((now) => ({ ...now, [key]: { state: 'loading' } }));
    let next: Diff;
    try {
      next = { state: 'ok', ...(await controls.changeDiff(file)) };
    } catch (e) {
      next = { state: 'error', error: message(e) };
    }
    setDiffs((now) => (now[key] ? { ...now, [key]: next } : now));
  };

  const roots = new Map(changes.roots.map((r) => [r.id, r.label]));
  const groups = [...new Set(changes.files.map((f) => f.root))];
  return (
    <IslandSheet title={t('files.tree.tab.changes')} onClose={onClose}>
      {!changes.files.length ? <Hint>{t('native.changes.none')}</Hint> : null}
      {groups.map((root) => [
        groups.length > 1 || roots.size > 1 ? <Eyebrow key={`h-${root}`}>{roots.get(root) || root}</Eyebrow> : null,
        ...changes.files
          .filter((f) => f.root === root)
          .map((f) => {
            const diff = diffs[keyOf(f)];
            const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
            return (
              <View key={keyOf(f)} style={styles.file}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${f.path}, ${f.status}, +${f.added} −${f.deleted}`}
                  accessibilityState={{ expanded: !!diff }}
                  onPress={() => toggle(f)}
                  style={({ pressed }) => [styles.line, pressed && { backgroundColor: colors.hover }]}
                >
                  <Text style={[styles.status, { color: STATUS_COLOR[f.status] ?? colors.warning }]}>{f.status[0].toUpperCase()}</Text>
                  <Text style={styles.name} numberOfLines={1}>
                    {basename(f.path)}
                  </Text>
                  <Text style={styles.dir} numberOfLines={1}>
                    {dir}
                  </Text>
                  <Text style={[styles.count, { color: colors.success }]}>{`+${f.added}`}</Text>
                  <Text style={[styles.count, { color: colors.error }]}>{`−${f.deleted}`}</Text>
                  <View style={diff ? styles.open : null}>
                    <Icon name="chev" color={colors.muted} size={13} />
                  </View>
                </Pressable>
                {diff ? (
                  <View style={styles.detail}>
                    {diff.state === 'loading' ? <Loading>{t('native.changes.loading_diff')}</Loading> : null}
                    {diff.state === 'error' ? <ErrorText>{diff.error}</ErrorText> : null}
                    {diff.state === 'ok' ? <DiffView data={diff} /> : null}
                  </View>
                ) : null}
              </View>
            );
          }),
      ])}
      {changes.truncated ? <Hint>{t('native.changes.truncated', { n: changes.files.length })}</Hint> : null}
    </IslandSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  file: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.edge, borderRadius: radius.row, overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch, paddingHorizontal: space.inset },
  status: { width: 14, fontFamily: type.monoFamily, fontWeight: '700', fontSize: type.tab },
  name: { flexShrink: 0, maxWidth: '45%', color: colors.fg, fontWeight: '600', fontSize: type.tab },
  dir: { flex: 1, minWidth: 0, color: colors.muted, fontSize: type.meta + 1 },
  count: { fontFamily: type.monoFamily, fontSize: type.meta + 1 },
  open: { transform: [{ rotate: '90deg' }] },
  detail: { marginHorizontal: space.gap, marginBottom: space.gap, borderTopWidth: 1, borderTopColor: alpha(colors.fg, 0.06), paddingTop: space.gap },
}));
