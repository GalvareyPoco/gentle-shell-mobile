import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { DiffView } from '../controls/DiffView';
import { formatCount, useT, type TextKey } from '../i18n';
import { childPath, sortEntries } from '../files/view';
import { rankFiles, walkFiles } from '../files/walk';
import type { ChangeGroup } from '../git/commands';
import { relativeTime, type FileChange, type GitStatus } from '../git/parse';
import { GitReader } from '../git/repo';
import { readRefs, type RefEntry } from '../git/ui/refs';
import type { RelayClient } from '../relay/client';
import type { Capabilities } from '../relay/capabilities';
import type { FsEntry } from '../relay/tools';
import { colors, field, growthIn, lineText, space, touch, type } from '../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { styles as common } from '../ui/common';
import { Ico, type IcoName } from '../ui/Lucide';
import { Spinner } from '../ui/motion';
import { OptionRow } from '../ui/OptionRow';
import { useAsync } from '../ui/useAsync';
import type { OpenScreen } from './routes';
import { folderName } from './sidebar';
import { themed, useTheme } from '../theme/store';

export type FilesTab = 'files' | 'changes' | 'branches' | 'history';
type Tab = FilesTab;

export interface FilesSidebarProps {
  top: number;
  machineId: string;
  machineName?: string;
  client: RelayClient;
  capabilities: Capabilities;
  cwd: string;
  onScreen: OpenScreen;
  tab?: FilesTab;
  onTab?(tab: FilesTab): void;
  rail?: ReactNode;
  docked?: boolean;
  turning?: boolean;
  seen?: boolean;
}

const CODE_WORDS: Record<string, TextKey> = {
  M: 'native.git.code.modified',
  A: 'native.git.code.added',
  D: 'native.git.code.deleted',
  R: 'native.git.code.renamed',
  C: 'native.git.code.copied',
  T: 'native.git.code.type_changed',
  U: 'native.git.code.conflicted',
  '?': 'native.git.code.untracked',
};

export function changeCount(status: GitStatus | null): number {
  if (!status) return 0;
  return new Set([...status.staged, ...status.unstaged, ...status.untracked].map((c) => c.path)).size;
}

export function FilesSidebar({ top, machineId, machineName, client, capabilities, cwd, onScreen, tab: picked, onTab, rail, docked = false, turning = false, seen = true }: FilesSidebarProps) {
  useTheme();
  const t = useT();
  const [own, setOwn] = useState<Tab>(capabilities.files ? 'files' : 'changes');
  const tab = picked ?? own;
  const setTab = (next: Tab) => (onTab ? onTab(next) : setOwn(next));
  const git = useMemo(() => (capabilities.exec ? new GitReader(client, cwd) : null), [client, cwd, capabilities.exec]);
  const { round, again } = useRounds({ turning, seen, tab });
  const status = useRead(async () => (git ? git.status() : null), [git, round]);
  const branches = useRead(async () => (git ? git.branches() : null), [git, round]);
  const count = changeCount(status.data);
  const changed = count > 0 ? `±${count}` : !status.data || status.error ? '—' : t('files.tree.clean');
  const branch = branches.data ? (branches.data.current ?? t('files.tree.detached')) : null;

  const railed = !!rail || docked;
  const files = tab === 'files' && capabilities.files;
  const [more, setMore] = useState(false);

  return (
    <View style={[common.screen, docked && styles.cardBody, { paddingTop: top }]}>
      {rail}
      <View testID="files-header" style={styles.header}>
        <Ico name="folder" color={colors.muted} size={14} />
        <Text style={styles.name} numberOfLines={1}>
          {folderName(cwd)}
        </Text>
        {files ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('files.tree.more')} onPress={() => setMore(true)} style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
            <Ico name="ellipsis" color={colors.muted} size={14} />
          </Pressable>
        ) : git ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('files.tree.refresh')}
            accessibilityState={{ busy: status.loading }}
            onPress={again}
            style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          >
            {status.loading ? <Spinner color={colors.muted} size={14} /> : <Ico name="refresh-cw" color={colors.muted} size={14} />}
          </Pressable>
        ) : null}
      </View>
      {(tab === 'changes' || tab === 'branches') && capabilities.exec ? (
        <View accessibilityRole="tablist" accessibilityLabel={t('files.tree.tabs')} style={styles.tabs}>
          <SectionTab icon="diff" label={t('files.tree.tab.changes')} count={count} active={tab === 'changes'} onPress={() => setTab('changes')} />
          <SectionTab icon="git-branch" label={t('files.tree.tab.branches')} count={0} active={tab === 'branches'} onPress={() => setTab('branches')} />
          {railed ? <SectionTab icon="activity" label={t('files.tree.tab.history')} count={0} active={false} onPress={() => setTab('history')} /> : null}
        </View>
      ) : null}
      {files ? (
        <Tree client={client} root={cwd} machineId={machineId} machineName={machineName} terminal={capabilities.terminalSessions} onScreen={onScreen} more={more} onMoreClose={() => setMore(false)} />
      ) : tab === 'changes' && git ? (
        <Changes git={git} status={status.data} error={status.error} loading={status.loading} />
      ) : tab === 'branches' && git ? (
        <Branches client={client} git={git} round={round} local={branches.data} localError={branches.error} />
      ) : tab === 'history' && git ? (
        <History git={git} round={round} />
      ) : (
        <Text style={styles.quiet}>{t('native.files.unavailable')}</Text>
      )}
      {branch !== null ? (
        <View style={styles.footer}>
          <Pressable testID="files-branch" accessibilityRole="button" accessibilityLabel={`${t('files.tree.tab.branches')}: ${branch}`} onPress={() => setTab('branches')} style={styles.footBranch}>
            <Ico name="git-branch" color={colors.champagne} size={12} />
            <Text style={styles.footText} numberOfLines={1}>
              {branch}
            </Text>
          </Pressable>
          <Pressable testID="files-changed" accessibilityRole="button" accessibilityLabel={`${t('files.tree.tab.changes')}: ${changed}`} onPress={() => setTab('changes')} hitSlop={8}>
            <Text style={[styles.footCount, { color: count > 0 ? colors.warning : colors.faint }]}>{changed}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function useRounds({ turning, seen, tab }: { turning: boolean; seen: boolean; tab: Tab }): { round: number; again(): void } {
  const [now, setNow] = useState({ turning, seen, tab, round: seen ? 1 : 0 });
  if (now.turning !== turning || now.seen !== seen || now.tab !== tab) {
    const ended = now.turning && !turning;
    const shown = !now.seen || (now.tab !== tab && tab !== 'files');
    setNow({ turning, seen, tab, round: seen && (ended || shown) ? now.round + 1 : now.round });
  }
  const again = useCallback(() => setNow((was) => ({ ...was, round: was.round + 1 })), []);
  return { round: now.round, again };
}

function useRead<T>(load: () => Promise<T>, deps: [unknown, number]) {
  return useAsync(() => (deps[1] === 0 ? new Promise<T>(() => undefined) : load()), deps);
}

function SectionTab({ icon, label, count, active, onPress }: { icon: IcoName; label: string; count: number; active: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.sectionTab, active && styles.sectionTabOn, pressed && !active && styles.pressed]}
    >
      <Ico name={icon} color={active ? colors.fg : colors.faint} size={14} />
      {active ? <Text style={styles.sectionTabText} maxFontSizeMultiplier={growthIn(SECTION_TAB, type.tab)}>{label}</Text> : null}
      {count > 0 ? <Text style={styles.sectionCount} maxFontSizeMultiplier={growthIn(SECTION_TAB, type.meta)}>{count}</Text> : null}
    </Pressable>
  );
}

interface Node {
  path: string;
  entry: FsEntry;
  depth: number;
}

function relativeTo(root: string, path: string): string {
  const base = root.endsWith('/') ? root : `${root}/`;
  return path.startsWith(base) ? path.slice(base.length) : path;
}

const FOUND_MOST = 100;

function nodeAt(root: string, relative: string): Node {
  const name = relative.slice(relative.lastIndexOf('/') + 1);
  return { path: childPath(root, relative), entry: { name, isDir: false, hidden: name.startsWith('.'), ignored: false }, depth: 0 };
}

const NO_FILES: string[] = [];

function useWalk(client: RelayClient, root: string, ignored: boolean, wanted: boolean): { files: readonly string[]; looking: boolean; again(): void } {
  const walk = useRef(0);
  const read = useAsync(async () => {
    const mine = ++walk.current;
    return wanted ? walkFiles((path) => client.fsList(path, ignored), root, { wanted: () => walk.current === mine }) : NO_FILES;
  }, [client, root, ignored, wanted]);
  useEffect(() => {
    const walks = walk;
    return () => void walks.current++;
  }, []);
  return { files: (wanted && read.data) || NO_FILES, looking: wanted && read.loading, again: read.reload };
}

const parentOf = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf('/')));

function Tree({
  client,
  root,
  machineId,
  machineName,
  terminal,
  onScreen,
  more,
  onMoreClose,
}: {
  client: RelayClient;
  root: string;
  machineId: string;
  machineName?: string;
  terminal: boolean;
  onScreen: OpenScreen;
  more: boolean;
  onMoreClose(): void;
}) {
  useTheme();
  const t = useT();
  const [open, setOpen] = useState<Record<string, FsEntry[] | 'loading' | { error: string }>>({});
  const [query, setQuery] = useState('');
  const [ignored, setIgnored] = useState(false);
  const [menu, setMenu] = useState<Node | null>(null);
  const top = useAsync(() => client.fsList(root, ignored), [client, root, ignored]);
  const needle = query.trim().toLowerCase();
  const inside = useWalk(client, root, ignored, needle !== '');
  const read = (path: string) => {
    setOpen((o) => ({ ...o, [path]: 'loading' }));
    client.fsList(path, ignored).then(
      (l) => setOpen((o) => (o[path] ? { ...o, [path]: sortEntries(l.entries) } : o)),
      (e: unknown) => setOpen((o) => (o[path] ? { ...o, [path]: { error: e instanceof Error ? e.message : String(e) } } : o)),
    );
  };
  const toggle = (path: string) => {
    if (open[path]) {
      setOpen((o) => {
        const next = { ...o };
        delete next[path];
        return next;
      });
      return;
    }
    read(path);
  };
  const nodes: Node[] = [];
  const walk = (folder: string, entries: FsEntry[], depth: number) => {
    for (const entry of entries) {
      const path = childPath(folder, entry.name);
      nodes.push({ path, entry, depth });
      const children = open[path];
      if (entry.isDir && Array.isArray(children)) walk(path, children, depth + 1);
    }
  };
  if (top.data) walk(root, sortEntries(top.data.entries), 0);
  const found = useMemo(() => (needle ? rankFiles(inside.files, needle, FOUND_MOST) : []), [inside.files, needle]);
  const listed = needle ? nodes.filter((n) => n.entry.name.toLowerCase().includes(needle)) : nodes;
  const known = new Set(listed.map((n) => n.path));
  const shown = [...listed, ...found.map((path) => nodeAt(root, path)).filter((n) => !known.has(n.path))];
  const copy = (text: string) => {
    setMenu(null);
    void Clipboard.setStringAsync(text);
  };
  return (
    <View style={styles.flex}>
      <View style={styles.searchRow}>
        <View style={styles.search}>
          <Ico name="search" color={colors.faint} size={14} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('files.tree.search')}
            accessibilityLabel={t('files.tree.search')}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            maxFontSizeMultiplier={growthIn(SEARCH - 2, type.tab)}
            style={styles.searchInput}
          />
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.tree}>
        {top.error ? (
          <Text accessibilityRole="alert" style={styles.error}>{t('native.files.read_folder_failed', { error: top.error })}</Text>
        ) : !top.data ? (
          <View style={styles.status}>
            <Spinner color={colors.muted} size={12} />
            <Text style={styles.quiet}>{t('files.tree.loading')}</Text>
          </View>
        ) : nodes.length === 0 ? (
          <Text style={styles.quiet}>{t('files.tree.empty')}</Text>
        ) : (
          shown.map((n) => {
            const state = open[n.path];
            const within = needle ? relativeTo(root, n.path).split('/').slice(0, -1).join('/') : '';
            const label = [n.entry.name, t(n.entry.isDir ? 'native.files.kind.folder' : 'files.changes.file.one'), within, n.entry.hidden ? t('native.files.hidden') : '', n.entry.ignored ? t('native.files.ignored') : ''].filter(Boolean).join(', ');
            return (
              <Pressable
                key={n.path}
                testID="tree-entry"
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={n.entry.isDir ? { expanded: !!state } : undefined}
                onPress={() => (n.entry.isDir ? toggle(n.path) : onScreen({ name: 'File', machineId, path: n.path }))}
                onLongPress={() => setMenu(n)}
                style={({ pressed }) => [styles.treeRow, { paddingLeft: 6 + (needle ? 0 : n.depth) * 14 }, pressed && styles.pressed, (n.entry.hidden || n.entry.ignored) && styles.faintRow]}
              >
                {n.entry.isDir ? <Ico name={state ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={12} /> : <View style={styles.chevronSpace} />}
                <Ico name={n.entry.isDir ? 'folder' : 'file'} color={colors.muted} size={14} />
                <Text style={within ? styles.changeName : styles.treeText} numberOfLines={1}>
                  {n.entry.name}
                </Text>
                {within ? (
                  <Text style={styles.changeDir} numberOfLines={1} ellipsizeMode="head">
                    {within}
                  </Text>
                ) : null}
                {state === 'loading' ? <Spinner color={colors.muted} size={10} /> : null}
              </Pressable>
            );
          })
        )}
        {needle && top.data && inside.looking ? <Loading text={t('native.files.searching')} /> : null}
        {needle && top.data && !inside.looking && shown.length === 0 ? <Text style={[styles.quiet, styles.pad]}>{t('native.files.no_match')}</Text> : null}
        {top.data?.truncated ? <Text style={styles.quiet}>{t('native.files.truncated', { n: formatCount(5000) })}</Text> : null}
      </ScrollView>
      {menu ? (
        <BottomSheet title={menu.entry.name} onClose={() => setMenu(null)}>
          <Text selectable style={styles.menuPath}>
            {menu.path}
          </Text>
          <Text style={styles.quiet}>{[menu.entry.isDir ? t('bots.settings.folder') : t('workspace.pane_kind.file'), menu.entry.hidden ? t('native.files.hidden') : '', menu.entry.ignored ? t('native.files.ignored') : ''].filter(Boolean).join(' · ')}</Text>
          {!menu.entry.isDir ? <OptionRow icon="file" label={t('files.tree.menu_open')} onPress={() => (setMenu(null), onScreen({ name: 'File', machineId, path: menu.path }))} /> : null}
          <OptionRow icon="copy" label={t('files.tree.menu_copy_path')} onPress={() => copy(menu.path)} />
          <OptionRow icon="copy" label={t('files.tree.menu_copy_rel_path')} onPress={() => copy(relativeTo(root, menu.path))} />
          {terminal ? (
            <OptionRow
              icon="square-terminal"
              label={t('native.files.terminal_here')}
              detail={menu.entry.isDir ? menu.path : parentOf(menu.path)}
              onPress={() => (setMenu(null), onScreen({ name: 'Terminal', machineId, cwd: menu.entry.isDir ? menu.path : parentOf(menu.path) }))}
            />
          ) : null}
          <View style={styles.readOnly}>
            <Ico name="shield-check" color={colors.faint} size={12} />
            <Text style={styles.quiet}>{t('native.files.read_only_on', { machine: machineName ?? t('native.files.that_machine') })}</Text>
          </View>
        </BottomSheet>
      ) : null}
      {more ? (
        <BottomSheet title={t('files.tree.more')} label={t('native.files.more_sheet')} onClose={onMoreClose}>
          <OptionRow icon="refresh-cw" label={t('files.tree.refresh')} onPress={() => (onMoreClose(), setOpen({}), top.reload(), inside.again())} />
          <OptionRow icon="chevron-up" label={t('files.tree.collapse_all')} onPress={() => (onMoreClose(), setOpen({}))} />
          <OptionRow
            icon={ignored ? 'check' : 'files'}
            label={t('files.tree.show_ignored')}
            detail={ignored ? t('settings.toggle.on') : t('settings.toggle.off')}
            onPress={() => {
              onMoreClose();
              setOpen({});
              setIgnored((v) => !v);
            }}
          />
        </BottomSheet>
      ) : null}
    </View>
  );
}

const GROUPS: { group: ChangeGroup; label: TextKey }[] = [
  { group: 'staged', label: 'files.changes.staged' },
  { group: 'unstaged', label: 'files.changes.unstaged' },
  { group: 'untracked', label: 'files.changes.untracked' },
];

function Changes({ git, status, error, loading }: { git: GitReader; status: GitStatus | null; error: string; loading: boolean }) {
  useTheme();
  const t = useT();
  const [folded, setFolded] = useState<Set<ChangeGroup>>(() => new Set());
  if (error) return <Text style={[styles.quiet, styles.pad]}>{error}</Text>;
  if (loading && !status) return <Loading text={t('files.changes.reading_status')} />;
  if (!status || changeCount(status) === 0) return <Text style={[styles.quiet, styles.pad]}>{t('files.changes.clean')}</Text>;
  return (
    <ScrollView contentContainerStyle={styles.tree}>
      {GROUPS.map(({ group, label: key }) => {
        const label = t(key);
        const files = status[group];
        if (!files.length) return null;
        const open = !folded.has(group);
        return (
          <View key={group}>
            <Pressable
              testID="changes-group"
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${files.length}`}
              accessibilityState={{ expanded: open }}
              onPress={() =>
                setFolded((f) => {
                  const next = new Set(f);
                  if (next.has(group)) next.delete(group);
                  else next.add(group);
                  return next;
                })
              }
              style={({ pressed }) => [styles.groupRow, pressed && styles.pressed]}
            >
              <Ico name={open ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={12} />
              <Text style={styles.groupLabel}>{label}</Text>
              <Text style={styles.meta}>{files.length}</Text>
            </Pressable>
            {open ? files.map((change) => <ChangeRow key={`${group}:${change.path}`} git={git} group={group} change={change} />) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

function ChangeRow({ git, group, change }: { git: GitReader; group: ChangeGroup; change: FileChange }) {
  useTheme();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<{ of: FileChange | null; text: string | null; error: string }>({ of: null, text: null, error: '' });
  useEffect(() => {
    if (!open || diff.of === change) return;
    let live = true;
    git.diff(group, change).then(
      (text) => live && setDiff({ of: change, text, error: '' }),
      (e: unknown) => live && setDiff({ of: change, text: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [open, diff.of, git, group, change]);
  const toggle = () => {
    setOpen(!open);
    if (diff.error) setDiff({ of: null, text: null, error: '' });
  };
  const word = CODE_WORDS[change.code] ? t(CODE_WORDS[change.code]) : change.code;
  const at = change.path.lastIndexOf('/');
  const name = at < 0 ? change.path : change.path.slice(at + 1);
  const dir = at < 0 ? '' : change.path.slice(0, at);
  return (
    <View>
      <Pressable
        testID="change-row"
        accessibilityRole="button"
        accessibilityLabel={[change.path, word, group === 'staged' ? t('native.git.staged') : ''].filter(Boolean).join(', ')}
        accessibilityState={{ expanded: open }}
        onPress={toggle}
        style={({ pressed }) => [styles.treeRow, { paddingLeft: 22 }, pressed && styles.pressed]}
      >
        <Ico name="file" color={colors.muted} size={13} />
        <Text style={[styles.changeName, change.code === 'D' && styles.deleted]} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.changeDir} numberOfLines={1} ellipsizeMode="head">
          {change.from !== undefined ? `${change.from} → ${dir}` : dir}
        </Text>
        <Text style={[styles.code, { color: change.code === 'D' || change.code === 'U' ? colors.danger : change.code === '?' || change.code === 'A' ? colors.success : colors.warning }]}>
          {change.code === '?' ? 'U' : change.code}
        </Text>
      </Pressable>
      {open ? (
        <View style={styles.diff}>
          {diff.error ? (
            <Text style={styles.error}>{t('native.git.diff_failed', { error: diff.error })}</Text>
          ) : diff.text === null ? (
            <Loading text={t('native.git.reading_diff')} />
          ) : (
            <DiffView data={{ diff: diff.text }} />
          )}
        </View>
      ) : null}
    </View>
  );
}

function AheadBehind({ ahead, behind }: { ahead: number; behind: number }) {
  useTheme();
  return (
    <View style={styles.aheadBehind}>
      <Text style={[styles.track, ahead > 0 && { color: colors.fg }]}>{`↑${ahead}`}</Text>
      <Text style={[styles.track, behind > 0 && { color: colors.fg }]}>{`↓${behind}`}</Text>
    </View>
  );
}

function Branches({
  client,
  git,
  round,
  local,
  localError,
}: {
  client: RelayClient;
  git: GitReader;
  round: number;
  local: { current: string | null; branches: { name: string; current: boolean; upstream: string | null }[] } | null;
  localError: string;
}) {
  useTheme();
  const t = useT();
  const refs = useRead(() => readRefs(client, git), [git, round]);
  if (refs.loading && !refs.data && !refs.error) return <Loading text={t('files.refs.reading')} />;
  if (!refs.data) return <LocalBranches data={local} error={localError} />;
  const sections: { title: string; list: RefEntry[]; kind: 'branch' | 'remote' | 'tag' }[] = [
    { title: t('files.refs.section.branches'), list: [...refs.data.branches].sort((a, b) => Number(b.current) - Number(a.current)), kind: 'branch' },
    { title: t('files.refs.section.remotes'), list: refs.data.remotes, kind: 'remote' },
    { title: t('files.refs.section.tags'), list: refs.data.tags, kind: 'tag' },
  ];
  return (
    <ScrollView contentContainerStyle={styles.tree}>
      {sections
        .filter((s) => s.list.length)
        .map((s) => (
          <View key={s.title}>
            <Text accessibilityRole="header" style={[common.eyebrow, styles.sectionTitle]}>{`${s.title} · ${s.list.length}`}</Text>
            {s.list.map((r) => {
              const tracking = r.gone ? `, ${t('files.refs.gone')}` : r.ahead || r.behind ? `, ${t('native.git.ahead_behind', { ahead: r.ahead, behind: r.behind })}` : '';
              return (
                <View key={`${s.kind}:${r.name}`} testID="branch-row" accessible accessibilityLabel={`${r.name}${r.current ? `, ${t('palette.branch.current')}` : ''}${tracking}`} style={[styles.treeRow, r.current && styles.raised]}>
                  <Ico name={s.kind === 'tag' ? 'check' : s.kind === 'remote' ? 'globe' : 'git-branch'} color={r.current ? colors.accent : colors.muted} size={12} />
                  <Text style={[styles.treeText, r.current && styles.currentText]} numberOfLines={1}>
                    {r.name}
                  </Text>
                  {r.gone ? <Text style={styles.gone}>{t('files.refs.gone')}</Text> : r.ahead || r.behind ? <AheadBehind ahead={r.ahead} behind={r.behind} /> : r.current ? <Ico name="check" color={colors.accent} size={12} /> : null}
                </View>
              );
            })}
          </View>
        ))}
    </ScrollView>
  );
}

function LocalBranches({ data, error }: { data: { current: string | null; branches: { name: string; current: boolean; upstream: string | null }[] } | null; error: string }) {
  useTheme();
  const t = useT();
  if (error) return <Text style={[styles.quiet, styles.pad]}>{error}</Text>;
  if (!data) return <Loading text={t('files.refs.reading')} />;
  const list = [...data.branches].sort((a, b) => Number(b.current) - Number(a.current));
  if (!list.length) return <Text style={[styles.quiet, styles.pad]}>{t('files.refs.no_commits')}</Text>;
  return (
    <ScrollView contentContainerStyle={styles.tree}>
      {list.map((b) => (
        <View key={b.name} testID="branch-row" accessible accessibilityLabel={b.current ? `${b.name}, ${t('palette.branch.current')}` : b.name} style={[styles.treeRow, b.current && styles.raised]}>
          <Ico name={b.current ? 'check' : 'git-branch'} color={b.current ? colors.accent : colors.muted} size={12} />
          <Text style={[styles.treeText, b.current && styles.currentText]} numberOfLines={1}>
            {b.name}
          </Text>
          {b.upstream ? <Text style={styles.meta}>{b.upstream}</Text> : null}
        </View>
      ))}
    </ScrollView>
  );
}

function History({ git, round }: { git: GitReader; round: number }) {
  useTheme();
  const t = useT();
  const log = useRead(() => git.log(), [git, round]);
  const [now] = useState(() => Date.now());
  if (log.error) return <Text style={[styles.quiet, styles.pad]}>{log.error}</Text>;
  if (!log.data) return <Loading text={t('native.git.reading_history')} />;
  if (!log.data.length) return <Text style={[styles.quiet, styles.pad]}>{t('files.refs.no_commits')}</Text>;
  return (
    <ScrollView contentContainerStyle={styles.tree}>
      {log.data.map((c, i) => {
        const when = relativeTime(c.time, now);
        return (
          <View key={c.hash} testID="commit-row" accessible accessibilityLabel={t('native.git.commit_label', { subject: c.subject, short: c.short, author: c.author, when })} style={styles.commit}>
            <View style={styles.graph}>
              <View style={[styles.lane, i === 0 && styles.laneFirst, i === log.data!.length - 1 && styles.laneLast]} />
              <View style={[styles.node, i === 0 && { backgroundColor: colors.accent, borderColor: colors.accent }]} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.subject} numberOfLines={1}>
                {c.subject}
              </Text>
              <Text style={styles.commitMeta} numberOfLines={1}>
                <Text style={styles.hash}>{c.short}</Text>
                {`  ${c.author} · ${when}`}
              </Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

function Loading({ text }: { text?: string }) {
  useTheme();
  const t = useT();
  return (
    <View style={[styles.status, styles.pad]}>
      <Spinner color={colors.muted} size={12} />
      <Text style={styles.quiet}>{text ?? t('files.tree.loading')}</Text>
    </View>
  );
}

const SECTION_TAB = 32;
const SEARCH = 36;

const styles = themed(() => StyleSheet.create({
  flex: { flex: 1 },
  cardBody: { backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, height: touch, paddingLeft: space.inset, paddingRight: 4 },
  name: { flex: 1, color: colors.fg, fontSize: 13.5, fontWeight: '600' },
  headerButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  raised: { backgroundColor: colors.raised },
  tabs: { flexDirection: 'row', gap: 4, paddingHorizontal: space.gap, paddingBottom: 6 },
  sectionTab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: SECTION_TAB, minWidth: 40, paddingHorizontal: space.gap, borderRadius: 6 },
  sectionTabOn: { backgroundColor: colors.surfaceHover },
  sectionTabText: { color: colors.fg, fontSize: type.tab, fontWeight: '500' },
  sectionCount: { color: colors.warning, fontSize: type.meta, fontFamily: type.monoFamily },
  search: { ...field(), flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: SEARCH, marginLeft: space.gap },
  searchRow: { flexDirection: 'row', alignItems: 'center', paddingRight: space.gap, marginBottom: 6 },
  menuPath: { color: colors.fg, fontFamily: type.monoFamily, fontSize: 12 },
  readOnly: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: space.gap },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 6, borderRadius: 6 },
  groupLabel: { color: colors.muted, fontSize: type.tab, fontWeight: '600' },
  changeName: { flexShrink: 0, maxWidth: '60%', color: colors.fg, fontSize: 13 },
  changeDir: { flex: 1, color: colors.faint, fontSize: 12 },
  deleted: { textDecorationLine: 'line-through', color: colors.muted },
  diff: { paddingVertical: 4 },
  aheadBehind: { flexDirection: 'row', gap: 6 },
  track: { color: colors.muted, fontFamily: type.monoFamily, fontSize: 11 },
  gone: { color: colors.warning, fontSize: 10.5, paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, borderColor: colors.warning },
  currentText: { color: colors.fg, fontWeight: '600' },
  sectionTitle: { paddingHorizontal: 6, paddingTop: space.gap, paddingBottom: 4 },
  commit: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 44, paddingRight: space.gap },
  graph: { width: 16, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  lane: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.borderStrong },
  laneFirst: { top: '50%' },
  laneLast: { bottom: '50%' },
  node: { width: 9, height: 9, borderRadius: 5, borderWidth: 2, borderColor: colors.info, backgroundColor: colors.panel },
  subject: { color: colors.fg, fontSize: 13 },
  commitMeta: { color: colors.faint, fontSize: 11.5 },
  hash: { color: colors.info, fontFamily: type.monoFamily, fontSize: 11 },

  searchInput: { ...lineText(type.tab), flex: 1 },
  tree: { paddingHorizontal: space.gap, paddingBottom: space.gap, gap: 1 },
  treeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingRight: space.gap, paddingLeft: 6, borderRadius: 6 },
  chevronSpace: { width: 12 },
  treeText: { flex: 1, color: colors.fg, fontSize: 13 },
  faintRow: { opacity: 0.6 },
  code: { width: 14, fontFamily: type.monoFamily, fontSize: 11.5, fontWeight: '700', textAlign: 'center' },
  meta: { color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.gap, padding: space.inset },
  quiet: { color: colors.muted, fontSize: 12 },
  pad: { padding: space.inset },
  error: { color: colors.danger, fontSize: 12, padding: space.inset },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    height: 38,
    marginHorizontal: space.gap,
    marginBottom: space.gap,
    paddingHorizontal: space.gap,
    borderRadius: 8,
    backgroundColor: colors.surface,
  },
  footBranch: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  footText: { flexShrink: 1, color: colors.muted, fontFamily: type.monoFamily, fontSize: 12 },
  footCount: { fontFamily: type.monoFamily, fontSize: 11.5 },
}));
