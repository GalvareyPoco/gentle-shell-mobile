import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DiffView } from '../../controls/DiffView';
import { useT, type TextKey } from '../../i18n';
import { useMachine } from '../../machines/useMachine';
import type { RelayClient } from '../../relay/client';
import { alpha, card, colors, radius, space, touch, type } from '../../theme';
import { Button, EmptyState, styles as common } from '../../ui/common';
import { FolderChoice } from '../../ui/FolderChoice';
import { Icon } from '../../ui/Icon';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { useAsync } from '../../ui/useAsync';
import type { ChangeGroup } from '../commands';
import { relativeTime, type FileChange, type LineCount } from '../parse';
import { GitReader } from '../repo';
import { themed, useTheme } from '../../theme/store';

export function GitScreen({ machineId, cwd }: { machineId: string; cwd?: string }) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="exec" unavailable={t('native.git.unavailable')} icon="diff">
      {(client, name) => <GitPane machineId={machineId} client={client} machineName={name} initial={cwd} />}
    </MachineGate>
  );
}

type Tab = 'changes' | 'branches' | 'history';
const TABS: { tab: Tab; label: TextKey }[] = [
  { tab: 'changes', label: 'files.tree.tab.changes' },
  { tab: 'branches', label: 'files.tree.tab.branches' },
  { tab: 'history', label: 'files.tree.tab.history' },
];

function GitPane({ machineId, client, machineName, initial }: { machineId: string; client: RelayClient; machineName: string; initial?: string }) {
  useTheme();
  const t = useT();
  const [cwd, setCwd] = useState<string | null>(initial ?? null);
  const [tab, setTab] = useState<Tab>('changes');
  const git = useMemo(() => (cwd ? new GitReader(client, cwd) : null), [client, cwd]);
  if (!cwd || !git) return <ChooseRepository machineId={machineId} client={client} machineName={machineName} onPick={setCwd} />;
  return (
    <View style={common.screen}>
      <View style={styles.head}>
        <Text style={styles.cwd} numberOfLines={1} ellipsizeMode="head">
          {cwd}
        </Text>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {TABS.map((item) => (
            <Pressable
              key={item.tab}
              accessibilityRole="tab"
              accessibilityLabel={t(item.label)}
              accessibilityState={{ selected: tab === item.tab }}
              onPress={() => setTab(item.tab)}
              style={[styles.tab, tab === item.tab && styles.tabOn]}
            >
              <Text style={[styles.tabText, tab === item.tab && { color: colors.fg }]}>{t(item.label)}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {tab === 'changes' ? <Changes key={cwd} git={git} /> : tab === 'branches' ? <BranchList key={cwd} git={git} /> : <History key={cwd} git={git} />}
    </View>
  );
}

function ChooseRepository({ machineId, client, machineName, onPick }: { machineId: string; client: RelayClient; machineName: string; onPick(cwd: string): void }) {
  useTheme();
  const t = useT();
  const { view } = useMachine(machineId);
  const [browsing, setBrowsing] = useState(false);
  const folders = [...new Set((view?.sessions ?? []).map((s) => s.cwd).filter((c): c is string => !!c))].sort();
  if (browsing) return <FolderChoice relay={client} machineName={machineName} purpose={t('native.git.the_repository')} onPick={onPick} onCancel={() => setBrowsing(false)} />;
  return (
    <ScrollView style={common.screen} contentContainerStyle={styles.pad}>
      <Text style={common.eyebrow}>{t('native.git.session_folders', { machine: machineName })}</Text>
      {folders.length ? (
        folders.map((folder) => (
          <Pressable
            key={folder}
            accessibilityRole="button"
            accessibilityLabel={t('native.git.git_in', { folder })}
            onPress={() => onPick(folder)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceHover }]}
          >
            <Icon name="folder" color={colors.accent} size={16} />
            <Text style={styles.mono} numberOfLines={1} ellipsizeMode="head">
              {folder}
            </Text>
          </Pressable>
        ))
      ) : (
        <Text style={styles.muted}>{t('native.git.no_session')}</Text>
      )}
      <Button label={t('native.git.choose_folder')} onPress={() => setBrowsing(true)} />
    </ScrollView>
  );
}

const CODE_WORD: Record<string, TextKey> = {
  M: 'native.git.code.modified',
  A: 'native.git.code.added',
  D: 'native.git.code.deleted',
  R: 'native.git.code.renamed',
  C: 'native.git.code.copied',
  T: 'native.git.code.type_changed',
  U: 'native.git.code.conflict',
  '?': 'native.git.code.untracked',
};

const CODE_COLOR: Record<string, string> = themed(() => ({ M: colors.warning, A: colors.success, '?': colors.success, D: colors.danger, U: colors.danger, R: colors.info, C: colors.info, T: colors.warning }));

function Failure({ error, onRetry }: { error: string; onRetry(): void }) {
  useTheme();
  const t = useT();
  return <EmptyState icon="diff" title={error} body={t('native.git.said_so')} action={<Button label={t('session.view.try_again')} onPress={onRetry} />} />;
}

function Loading({ what }: { what: string }) {
  useTheme();
  return (
    <View style={[styles.pad, { flexDirection: 'row', alignItems: 'center', gap: space.gap }]}>
      <Spinner color={colors.muted} size={14} />
      <Text style={styles.muted}>{what}</Text>
    </View>
  );
}

function Changes({ git }: { git: GitReader }) {
  useTheme();
  const t = useT();
  const status = useAsync(() => git.status(), [git.cwd]);
  const counts = useAsync(() => git.lineCounts(), [git.cwd]);
  const readAgain = () => {
    status.reload();
    counts.reload();
  };
  if (status.error) return <Failure error={status.error} onRetry={status.reload} />;
  if (!status.data) return <Loading what={t('history.detail.reading_changes')} />;
  const groups: { group: ChangeGroup; title: string; files: FileChange[] }[] = [
    { group: 'staged', title: t('files.changes.staged'), files: status.data.staged },
    { group: 'unstaged', title: t('files.tree.tab.changes'), files: status.data.unstaged },
    { group: 'untracked', title: t('files.changes.untracked'), files: status.data.untracked },
  ];
  const clean = groups.every((g) => g.files.length === 0);
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      {clean ? <Text style={styles.muted}>{t('native.git.clean')}</Text> : null}
      {groups
        .filter((g) => g.files.length)
        .map((g) => (
          <View key={g.group} style={styles.group}>
            <Text accessibilityRole="header" accessibilityLabel={`${g.title}, ${g.files.length} ${t(g.files.length === 1 ? 'files.changes.file.one' : 'files.changes.file.other')}`} style={common.eyebrow}>
              {`${g.title} · ${g.files.length}`}
            </Text>
            {g.files.map((file) => (
              <ChangeRow
                key={`${g.group}:${file.path}`}
                git={git}
                group={g.group}
                file={file}
                lines={g.group === 'untracked' ? undefined : counts.data?.[g.group][file.path]}
              />
            ))}
          </View>
        ))}
      <Button kind="ghost" label={t('native.common.read_again')} onPress={readAgain} />
    </ScrollView>
  );
}

function ChangeRow({ git, group, file, lines }: { git: GitReader; group: ChangeGroup; file: FileChange; lines?: LineCount }) {
  useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<{ text: string | null; error: string }>({ text: null, error: '' });
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || diff.text !== null) return;
    try {
      setDiff({ text: await git.diff(group, file), error: '' });
    } catch (error) {
      setDiff({ text: null, error: error instanceof Error ? error.message : String(error) });
    }
  };
  const word = CODE_WORD[file.code] ? t(CODE_WORD[file.code]) : file.code;
  const slash = file.path.lastIndexOf('/');
  const name = slash < 0 ? file.path : file.path.slice(slash + 1);
  const dir = slash < 0 ? '' : file.path.slice(0, slash);
  const deleted = file.code === 'D';
  return (
    <View style={styles.change} testID={`git-change-${group}:${file.path}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(open ? 'native.git.hide_diff' : 'native.git.show_diff', { path: file.path, word })}
        onPress={() => void toggle()}
        style={({ pressed }) => [styles.row, open && styles.rowOpen, pressed && { backgroundColor: colors.surfaceHover }]}
      >
        <Icon name="file" color={deleted ? colors.faint : CODE_COLOR[file.code] ?? colors.muted} size={15} />
        <View style={styles.names}>
          <View style={styles.nameLine}>
            <Text style={[styles.name, deleted && styles.gone]} numberOfLines={1}>
              {name}
            </Text>
            {dir ? (
              <Text style={styles.dir} numberOfLines={1} ellipsizeMode="head">
                {dir}
              </Text>
            ) : null}
          </View>
          {file.from !== undefined ? <Text style={styles.from} numberOfLines={1}>{`← ${file.from}`}</Text> : null}
        </View>
        {lines && lines.added + lines.removed > 0 ? (
          <View style={styles.lines}>
            {lines.added > 0 ? <Text style={[styles.count, { color: colors.success }]}>{`+${lines.added}`}</Text> : null}
            {lines.removed > 0 ? <Text style={[styles.count, { color: colors.danger }]}>{`\u2212${lines.removed}`}</Text> : null}
          </View>
        ) : null}
        <Text style={[styles.code, { color: CODE_COLOR[file.code] ?? colors.muted }]}>{file.code}</Text>
        <Icon name={open ? 'down' : 'chev'} color={colors.faint} size={14} />
      </Pressable>
      {open ? (
        <View style={styles.diff}>
          {diff.error ? (
            <Text style={styles.error}>{t('native.git.diff_failed', { error: diff.error })}</Text>
          ) : diff.text === null ? (
            <Loading what={t('native.git.reading_diff')} />
          ) : (
            <DiffView data={{ diff: diff.text }} />
          )}
        </View>
      ) : null}
    </View>
  );
}

function BranchList({ git }: { git: GitReader }) {
  useTheme();
  const t = useT();
  const branches = useAsync(() => git.branches(), [git.cwd]);
  if (branches.error) return <Failure error={branches.error} onRetry={branches.reload} />;
  if (!branches.data) return <Loading what={t('native.git.reading_branches')} />;
  const { current, detached, branches: list } = branches.data;
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      <Text style={styles.muted}>{current ? t('native.git.on', { branch: current }) : detached ? t('native.git.detached_at', { commit: detached }) : t('native.git.no_branch')}</Text>
      {list.map((b) => (
        <View
          key={b.name}
          accessible
          accessibilityLabel={[b.name, b.current ? t('native.git.current_branch') : null, b.upstream ? t('native.git.tracks', { upstream: b.upstream }) : null].filter(Boolean).join(', ')}
          style={[styles.row, b.current && styles.current]}
        >
          <Icon name={b.current ? 'check' : 'profile'} color={b.current ? colors.accent : colors.muted} size={14} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.mono, b.current && { color: colors.accent }]} numberOfLines={1}>
              {b.name}
            </Text>
            {b.upstream ? <Text style={styles.from}>{b.upstream}</Text> : null}
          </View>
          <Text style={styles.hash}>{b.commit}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

function History({ git }: { git: GitReader }) {
  useTheme();
  const t = useT();
  const log = useAsync(() => git.log(), [git.cwd]);
  const [now] = useState(() => Date.now());
  if (log.error) return <Failure error={log.error} onRetry={log.reload} />;
  if (!log.data) return <Loading what={t('native.git.reading_history')} />;
  if (!log.data.length) return <Text style={[styles.muted, styles.pad]}>{t('native.git.no_commits')}</Text>;
  return (
    <ScrollView contentContainerStyle={styles.pad}>
      {log.data.map((c) => (
        <View key={c.hash} accessible accessibilityLabel={t('native.git.commit_by', { subject: c.subject, author: c.author, when: relativeTime(c.time, now) })} style={styles.commit}>
          <Text style={styles.subject}>{c.subject}</Text>
          <View style={{ flexDirection: 'row', gap: space.gap }}>
            <Text style={styles.hash}>{c.short}</Text>
            <Text style={styles.from}>{`${c.author} · ${relativeTime(c.time, now)}`}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { padding: space.gap, gap: space.gap, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  cwd: { color: colors.muted, fontFamily: type.monoFamily, fontSize: type.tab, paddingHorizontal: space.gutter },
  tabs: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  tab: { flex: 1, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: 'transparent' },
  tabOn: { backgroundColor: colors.raised, borderColor: alpha(colors.accent, 0.4) },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  pad: { padding: space.gap, gap: space.gap },
  group: { gap: space.gutter },
  change: { ...card(), overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingHorizontal: space.inset, borderRadius: radius.row },
  current: { backgroundColor: alpha(colors.accent, 0.08) },
  lines: { flexDirection: 'row', flexShrink: 0, gap: 4 },
  count: { fontFamily: type.monoFamily, fontSize: 11 },
  code: { width: 16, textAlign: 'center', fontFamily: type.monoFamily, fontSize: 11, fontWeight: '600' },
  rowOpen: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  names: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  name: { flexShrink: 0, maxWidth: '75%', color: colors.fg, fontSize: 13 },
  gone: { color: colors.muted, textDecorationLine: 'line-through' },
  dir: { flex: 1, color: colors.faint, fontSize: 11.5 },
  mono: { flexShrink: 1, color: colors.fg, fontFamily: type.monoFamily, fontSize: type.mono },
  from: { color: colors.muted, fontSize: type.tab },
  hash: { color: colors.info, fontFamily: type.monoFamily, fontSize: type.tab },
  diff: { padding: space.gutter },
  commit: { gap: 2, paddingVertical: space.gutter, paddingHorizontal: space.gutter, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  subject: { color: colors.fg, fontSize: type.body },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
}));
