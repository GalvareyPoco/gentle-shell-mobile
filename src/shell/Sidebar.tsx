import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useFinished } from '../center/context';
import { useT } from '../i18n';
import { listBots } from '../relay/bots';
import type { Bot } from '../relay/tools';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { useFolds, type LayoutStore } from '../state/layout';
import { useTabsSnapshot } from '../state/TabsContext';
import { colors, field, growthIn, lineText, space, touch, type } from '../theme';
import { SectionLabel, styles as common } from '../ui/common';
import { Ico, type IcoName } from '../ui/Lucide';
import { Appear, Spinner } from '../ui/motion';
import { CenterEntry } from './CenterEntry';
import {
  botGroups,
  CONNECTION_WORDS,
  lastUnopened,
  listedNone,
  MACHINE_TOOLS,
  sameRow,
  sameWorkspace,
  searchSidebar,
  sessionTitle,
  sidebarMachines,
  sidebarWorkspaces,
  type BotGroup,
  type BotList,
  type MachineData,
  type MachineTool,
  type SessionRowData,
  type WorkspaceData,
} from './sidebar';
import { MachineAddMenu, TOOL_ICON, WorkspaceAddMenu } from './SidebarMenus';
import { markValue, RowMark } from './StateMark';
import { useSteady } from './steady';
import { themed, useTheme } from '../theme/store';
import { useRememberedHere } from '../state/workspaces';
import { useWorkspaceNamesHere } from './workspaceNames';
import { deletable } from './WorkspaceMenu';
import { WorkspaceRowMenu } from './WorkspaceRowMenu';

const ROW = touch;
const INDENT = 22;
const SMALL = 28;
const HEAD_GAP = 16;
const HEAD_SLOP = { top: 10, bottom: 10, left: HEAD_GAP / 2, right: HEAD_GAP / 2 };

export interface SidebarProps {
  top: number;
  layout: LayoutStore;
  focusMachine?: string | null;
  center: { shown: boolean; onShow(): void };
  onOpenSession(row: SessionRowData): void;
  onCloseTab(key: string): void;
  onNewSession(machineId?: string): void;
  onNewIn(machineId: string, cwd: string): void;
  onTerminalIn(machineId: string, cwd: string): void;
  onWorkspaces(): void;
  onDeleteWorkspace?(workspace: WorkspaceData): void;
  onTool(machineId: string, tool: MachineTool): void;
  onAddMachine(): void;
  onRename(machineId: string): void;
  onRemove(machineId: string): void;
  onBot(machineId: string, botId: string): void;
  onNewBot(machineId: string): void;
  docked?: {
    onTabMenu(key: string): void;
    onAgent(): void;
    onTerminal: (() => void) | null;
    bottom: number;
    tabs: boolean;
    onCompact: (() => void) | null;
  };
}

export function Sidebar(props: SidebarProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const tabs = useTabsSnapshot();
  const listTabs = props.docked?.tabs ?? true;
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const finished = useFinished();
  const folds = useFolds(props.layout);
  const { workspaces, other, whole } = useMemo(() => {
    const lists = sidebarWorkspaces(machines, tabs, names, remembered, finished);
    if (listTabs) return { ...lists, whole: lists.workspaces };
    return { workspaces: lists.workspaces.map((w) => ({ ...w, rows: w.rows.filter((r) => !r.tab) })), other: lists.other.filter((r) => !r.tab), whole: lists.workspaces };
  }, [machines, tabs, listTabs, names, remembered, finished]);
  const wholeOf = (w: WorkspaceData) => whole.find((x) => x.key === w.key) ?? w;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const machineRows = useMemo(() => sidebarMachines(machines, finished), [machines, finished, t]);
  const asked = props.focusMachine ?? null;
  const [focused, setFocused] = useState(asked);
  const [peeked, setPeeked] = useState<readonly string[]>(asked ? [asked] : []);
  if (asked !== focused) {
    setFocused(asked);
    if (asked && !peeked.includes(asked)) setPeeked([...peeked, asked]);
  }
  const machineOpen = (id: string) => folds.machines.includes(id) || peeked.includes(id);
  const openMachines = (ids: readonly string[], open: boolean) => {
    setPeeked(peeked.filter((id) => !ids.includes(id)));
    props.layout.openMachines(ids, open);
  };
  const [lists, setLists] = useState<Record<string, BotList | undefined>>({});
  const groups = useMemo(() => botGroups(machines, lists), [machines, lists]);
  const several = machines.length > 1;
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ kind: 'workspace' | 'row'; workspace: WorkspaceData } | { kind: 'machine'; machine: MachineData } | null>(null);
  const [notice, setNotice] = useState('');
  const found = useMemo(() => searchSidebar(query, { workspaces, other }, machineRows, machines, groups), [query, workspaces, other, machineRows, machines, groups]);

  const waiting = groups.filter((g) => g.state === 'loading').map((g) => g.machineId).join(',');
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    for (const id of waiting.split(',')) {
      const client = fleet.client(id);
      if (!client) continue;
      listBots(client).then(
        (bots: Bot[]) => live && setLists((l) => ({ ...l, [id]: { bots } })),
        (e: unknown) => live && setLists((l) => ({ ...l, [id]: { error: e instanceof Error ? e.message : String(e) } })),
      );
    }
    return () => {
      live = false;
    };
  }, [fleet, waiting]);

  const docked = props.docked;
  const canTerminal = (machineId: string) => machines.some((v) => v.machine.id === machineId && v.state === 'connected' && v.capabilities.terminalSessions);
  const act = (run: () => void) => () => {
    setMenu(null);
    setNotice('');
    run();
  };
  const continueIn = (w: WorkspaceData) => {
    const row = lastUnopened(w);
    if (row) props.onOpenSession(row);
    else setNotice(t('workspace.continue_last_session.none'));
  };

  const openSession = useSteady(props.onOpenSession);
  const closeTab = useSteady(props.onCloseTab);
  const tabMenu = useSteady((key: string) => docked?.onTabMenu(key));
  const onTabMenu = docked ? tabMenu : undefined;
  const spaceMenu = useSteady((kind: 'workspace' | 'row', w: WorkspaceData) => setMenu({ kind, workspace: workspaces.find((x) => x.key === w.key) ?? w }));
  const toggleSpace = useSteady((key: string) => {
    if (!found.searching) props.layout.foldWorkspace(key, !folds.workspaces.includes(key));
  });
  const toggleMachine = useSteady((id: string) => openMachines([id], !machineOpen(id)));
  const machineMenu = useSteady((machine: MachineData) => setMenu({ kind: 'machine', machine }));
  const machineTool = useSteady(props.onTool);
  const renameMachine = useSteady(props.onRename);
  const removeMachine = useSteady(props.onRemove);
  const openBot = useSteady(props.onBot);
  const newBot = useSteady(props.onNewBot);
  const anyMachineOpen = machineRows.some((m) => machineOpen(m.id));
  const foldMachines = {
    icon: anyMachineOpen ? ('fold' as const) : ('unfold' as const),
    label: t(anyMachineOpen ? 'workspace.machines.fold_all' : 'workspace.machines.unfold_all'),
    onPress: () => openMachines(machineRows.map((m) => m.id), !anyMachineOpen),
  };
  const noSessions = workspaces.length === 0 && other.length === 0 && (machines.length === 0 || machines.some(listedNone));
  return (
    <View style={[common.screen, docked && styles.cardBody, { paddingTop: props.top }]}>
      <View testID="sidebar-search-row" style={styles.searchRow}>
        {docked?.onCompact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('workspace.sidebar.compact')}
            onPress={docked.onCompact}
            hitSlop={5}
            style={({ pressed }) => [styles.compact, pressed && styles.pressed]}
          >
            <Ico name="panel-left-close" color={colors.muted} size={16} />
          </Pressable>
        ) : null}
      <View style={styles.search}>
        <Ico name="search" color={colors.faint} size={14} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('workspace.tabs.search_placeholder')}
          accessibilityLabel={t('workspace.tabs.search_placeholder')}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          maxFontSizeMultiplier={growthIn(SEARCH - 2, type.tab)}
          style={styles.searchInput}
        />
      </View>
      </View>
      <CenterEntry shown={props.center.shown} onPress={props.center.onShow} />
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {notice ? (
          <View accessible accessibilityRole="alert" accessibilityLabel={notice} style={styles.notice}>
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}
        {found.noMatch ? <Quiet text={t('workspace.sidebar.no_match')} indent={0} /> : null}
        <SectionHead label={t('workspace.sidebar.workspaces')} action={{ icon: 'folder-plus', label: t('workspace.menu.new_workspace'), onPress: props.onWorkspaces }} />
        {!found.searching && noSessions ? <Quiet text={t('workspace.sidebar.no_sessions')} indent={0} /> : null}
        {found.workspaces.map((w) => (
          <Workspace
            key={w.key}
            workspace={w}
            several={several}
            open={found.searching || !folds.workspaces.includes(w.key)}
            deletes={!!props.onDeleteWorkspace}
            onToggle={toggleSpace}
            onMenu={spaceMenu}
            onOpenSession={openSession}
            onCloseTab={closeTab}
            onTabMenu={onTabMenu}
          />
        ))}
        {found.other.length ? (
          <View>
            <View style={styles.otherHead} accessible accessibilityLabel={t('workspace.sidebar.other_folders')}>
              <Ico name="folder" color={colors.muted} size={12} />
              <Text style={styles.otherText}>{t('workspace.sidebar.other_folders')}</Text>
            </View>
            <Guide>
              {found.other.map((row) => (
                <SessionRow key={row.key} row={row} machine={several ? row.machineName : null} onOpen={openSession} onCloseTab={closeTab} onTabMenu={onTabMenu} />
              ))}
            </Guide>
          </View>
        ) : null}

        <SectionHead label={t('workspace.machines.section')} action={{ icon: 'plus', label: t('workspace.machines.add'), onPress: props.onAddMachine }} fold={several && !found.searching ? foldMachines : undefined} />
        {machineRows.length === 0 ? <Quiet text={t('native.machines.none')} indent={0} /> : null}
        {found.machines.map((m) => (
          <MachineGroup
            key={m.id}
            machine={m}
            open={machineOpen(m.id)}
            onToggle={toggleMachine}
            onAdd={machineMenu}
            onTool={machineTool}
            onRename={renameMachine}
            onRemove={removeMachine}
          />
        ))}

        {found.bots.map((g) => (
          <Bots key={g.machineId} group={g} onBot={openBot} onNew={newBot} />
        ))}
      </ScrollView>
      {docked ? (
        <View style={[styles.foot, { paddingBottom: space.gap + Math.max(0, docked.bottom - 6) }]}>
          <Tile icon="bot" label={t('workspace.pane_kind.agent')} hint={t('workspace.menu.new_agent_tab')} onPress={docked.onAgent} />
          <Tile icon="square-terminal" label={t('workspace.pane_kind.terminal')} hint={t('workspace.menu.new_terminal_tab')} onPress={docked.onTerminal} />
        </View>
      ) : null}
      {menu?.kind === 'workspace' ? (
        <WorkspaceAddMenu
          name={menu.workspace.name}
          onAgent={act(() => props.onNewIn(menu.workspace.machineId, menu.workspace.root))}
          onTerminal={canTerminal(menu.workspace.machineId) ? act(() => props.onTerminalIn(menu.workspace.machineId, menu.workspace.root)) : null}
          onContinue={act(() => continueIn(menu.workspace))}
          onClose={() => setMenu(null)}
        />
      ) : menu?.kind === 'row' && props.onDeleteWorkspace ? (
        <WorkspaceRowMenu
          name={menu.workspace.name}
          onDelete={deletable(wholeOf(menu.workspace), machines) ? act(() => props.onDeleteWorkspace!(wholeOf(menu.workspace))) : null}
          onClose={() => setMenu(null)}
        />
      ) : menu?.kind === 'machine' ? (
        <MachineAddMenu
          name={menu.machine.name}
          onTerminal={canTerminal(menu.machine.id) ? act(() => props.onTerminalIn(menu.machine.id, '~')) : null}
          onAgent={act(() => props.onNewSession(menu.machine.id))}
          tools={MACHINE_TOOLS.filter((tool) => tool.tool !== 'terminal' && menu.machine.tools.includes(tool.tool)).map((tool) => ({
            tool: tool.tool,
            label: tool.label,
            onPress: act(() => props.onTool(menu.machine.id, tool.tool)),
          }))}
          onClose={() => setMenu(null)}
        />
      ) : null}
    </View>
  );
}

export function Tile({ icon, label, hint, onPress }: { icon: IcoName; label: string; hint: string; onPress: (() => void) | null }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={onPress ? undefined : { disabled: true }}
      disabled={!onPress}
      onPress={onPress ?? undefined}
      hitSlop={5}
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed, !onPress && styles.tileOff]}
    >
      <Ico name={icon} color={colors.muted} size={14} />
      <Text style={styles.tileText} numberOfLines={1} maxFontSizeMultiplier={growthIn(TILE, type.tab)}>
        {label}
      </Text>
    </Pressable>
  );
}

interface SectionHeadProps {
  label: string;
  action: { icon: IcoName; label: string; onPress(): void };
  fold?: { icon: 'fold' | 'unfold'; label: string; onPress(): void };
}

function SectionHead({ label, action, fold }: SectionHeadProps) {
  useTheme();
  return (
    <View style={styles.sectionHead}>
      <SectionLabel>{label}</SectionLabel>
      <View style={styles.sectionActions}>
        {fold ? (
          <Pressable accessibilityRole="button" accessibilityLabel={fold.label} onPress={fold.onPress} hitSlop={HEAD_SLOP} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
            <View style={styles.foldTop}>
              <Ico name={fold.icon === 'fold' ? 'chevron-down' : 'chevron-up'} color={colors.muted} size={12} />
            </View>
            <View style={styles.foldBottom}>
              <Ico name={fold.icon === 'fold' ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={12} />
            </View>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={HEAD_SLOP} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
          <Ico name={action.icon} color={colors.muted} size={12} />
        </Pressable>
      </View>
    </View>
  );
}

function Quiet({ text, indent }: { text: string; indent: number }) {
  useTheme();
  return (
    <View style={[styles.quiet, { paddingLeft: 6 + indent }]}>
      <Text style={styles.quietText}>{text}</Text>
    </View>
  );
}

function Guide({ children }: { children: ReactNode }) {
  useTheme();
  return <View style={styles.guide}>{children}</View>;
}

function Row({
  label,
  state,
  onPress,
  onLongPress,
  indent,
  raised,
  marker,
  testID,
  children,
}: {
  label: string;
  state?: { text: string };
  onPress(): void;
  onLongPress?(): void;
  indent: number;
  raised?: boolean;
  marker?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={state}
      accessibilityState={raised ? { selected: true } : undefined}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.row, { paddingLeft: 6 + indent }, raised && styles.raised, pressed && !raised && styles.pressed]}
    >
      {marker ? <View style={styles.marker} /> : null}
      {children}
    </Pressable>
  );
}

interface WorkspaceProps {
  workspace: WorkspaceData;
  several: boolean;
  open: boolean;
  deletes: boolean;
  onToggle(key: string): void;
  onMenu(kind: 'workspace' | 'row', workspace: WorkspaceData): void;
  onOpenSession(row: SessionRowData): void;
  onCloseTab(key: string): void;
  onTabMenu?(key: string): void;
}

const Workspace = memo(WorkspaceGroup, ({ workspace: was, ...a }, { workspace: now, ...b }) => sameWorkspace(was, now) && sameProps(a, b));

function sameProps<P extends object>(a: P, b: P): boolean {
  return (Object.keys(b) as (keyof P)[]).every((key) => a[key] === b[key]);
}

function WorkspaceGroup({ workspace: w, several, open, deletes, onToggle, onMenu, onOpenSession, onCloseTab, onTabMenu }: WorkspaceProps) {
  useTheme();
  const t = useT();
  const mark = open ? 'idle' : w.mark;
  return (
    <View>
      <View style={[styles.machineLine, w.active && !open && styles.raised]}>
        <Pressable
          testID="workspace-row"
          accessibilityRole="button"
          accessibilityLabel={w.name}
          accessibilityValue={markValue(mark, true, t)}
          accessibilityState={{ expanded: open }}
          accessibilityHint={t('workspace.sidebar.toggle_tabs', w.name)}
          onPress={() => onToggle(w.key)}
          onLongPress={deletes ? () => onMenu('row', w) : undefined}
          style={({ pressed }) => [styles.row, styles.spaceRow, pressed && styles.pressed]}
        >
          <View style={styles.chevron}>
            <Ico name={open ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={12} />
          </View>
          <Ico name="folder" color={w.active ? colors.fg : colors.muted} size={14} />
          <Text style={[styles.spaceName, w.active && { color: colors.fg }]} numberOfLines={1}>
            {w.name}
          </Text>
          {several ? (
            <Text style={styles.machineName} numberOfLines={1}>
              {w.machineName}
            </Text>
          ) : null}
          <RowMark mark={mark} folded />
          <Text style={styles.count}>{w.rows.length}</Text>
        </Pressable>
        <Pressable
          testID={`workspace-plus-${w.name}`}
          accessibilityRole="button"
          accessibilityLabel={t('workspace.sidebar.new_agent_or_terminal')}
          accessibilityHint={w.name}
          onPress={() => onMenu('workspace', w)}
          hitSlop={8}
          style={({ pressed }) => [styles.small, pressed && styles.pressed]}
        >
          <Ico name="plus" color={colors.muted} size={12} />
        </Pressable>
      </View>
      {open ? (
        <Guide>
          {w.empty ? <Quiet text={t('workspace.sidebar.no_sessions')} indent={INDENT - 14} /> : null}
          {w.rows.map((row) => (
            <SessionRow key={row.key} row={row} machine={null} onOpen={onOpenSession} onCloseTab={onCloseTab} onTabMenu={onTabMenu} />
          ))}
        </Guide>
      ) : null}
    </View>
  );
}

interface SessionRowProps {
  row: SessionRowData;
  machine: string | null;
  onOpen(row: SessionRowData): void;
  onCloseTab(key: string): void;
  onTabMenu?(key: string): void;
}

const SessionRow = memo(SessionLine, ({ row: was, ...a }, { row: now, ...b }) => sameRow(was, now) && sameProps(a, b));

function SessionLine({ row, machine, onOpen, onCloseTab, onTabMenu }: SessionRowProps) {
  useTheme();
  const t = useT();
  const title = sessionTitle(row.session);
  const tone = row.mark === 'needs' ? colors.warning : row.mark === 'working' ? colors.accent : row.mark === 'detached' ? colors.faint : row.active ? colors.fg : colors.muted;
  return (
    <Appear>
      <Row
        label={title}
        state={markValue(row.mark, false, t)}
        onPress={() => onOpen(row)}
        onLongPress={onTabMenu && row.tab ? () => onTabMenu(row.key) : undefined}
        testID={onTabMenu && row.tab ? `sidebar-tab-${row.key}` : undefined}
        indent={INDENT - 14}
        raised={row.active}
        marker={row.active}
      >
        <Ico name={row.tab ? 'message-square' : 'unlink'} color={row.tab ? tone : colors.muted} size={12} />
        <Text style={[styles.sessionTitle, (row.active || row.tab) && { color: row.active ? colors.fg : colors.muted }]} numberOfLines={1}>
          {title}
        </Text>
        {machine ? (
          <Text style={styles.machineName} numberOfLines={1}>
            {machine}
          </Text>
        ) : null}
        <RowMark mark={row.mark} />
        {row.tab ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('native.tabs.close_named', { title })} onPress={() => onCloseTab(row.key)} hitSlop={8} style={styles.close}>
            <Ico name="x" color={colors.faint} size={12} />
          </Pressable>
        ) : null}
      </Row>
    </Appear>
  );
}

interface MachineGroupProps {
  machine: MachineData;
  open: boolean;
  onToggle(id: string): void;
  onAdd(machine: MachineData): void;
  onTool(id: string, tool: MachineTool): void;
  onRename(id: string): void;
  onRemove(id: string): void;
}

const MachineGroup = memo(MachineLines, ({ machine: was, ...a }, { machine: now, ...b }) => JSON.stringify(was) === JSON.stringify(now) && sameProps(a, b));

function MachineLines({ machine: m, open, onToggle, onAdd, onTool, onRename, onRemove }: MachineGroupProps) {
  useTheme();
  const t = useT();
  const mark = open ? 'idle' : m.mark;
  const word = CONNECTION_WORDS[m.state];
  const sessions = t.n('native.machines.sessions', m.count);
  const dot = m.state === 'connected' ? colors.success : m.state === 'unreachable' ? colors.warning : colors.danger;
  return (
    <View>
      <View style={[styles.machineLine, open && styles.raised]}>
        <Pressable
          testID="machine-row"
          accessibilityRole="button"
          accessibilityLabel={`${m.name}, ${word}, ${sessions}`}
          accessibilityValue={markValue(mark, true, t)}
          accessibilityHint={t('workspace.machines.fold', m.name)}
          accessibilityState={{ expanded: open }}
          onPress={() => onToggle(m.id)}
          style={({ pressed }) => [styles.row, styles.machineRow, pressed && styles.pressed]}
        >
          <View style={styles.chevron}>
            <Ico name={open ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={12} />
          </View>
          <Ico name="server" color={colors.muted} size={12} />
          <Text style={styles.spaceName} numberOfLines={1}>
            {m.name}
          </Text>
          <View style={styles.slot}>{m.state === 'connecting' ? <Spinner color={colors.muted} size={10} /> : <View style={[styles.dot, { backgroundColor: dot }]} />}</View>
          <RowMark mark={mark} folded />
          <Text style={styles.count}>{m.count}</Text>
        </Pressable>
        {m.state === 'connected' ? (
          <Pressable
            testID={`machine-plus-${m.name}`}
            accessibilityRole="button"
            accessibilityLabel={t('workspace.machines.new_session')}
            accessibilityHint={m.name}
            onPress={() => onAdd(m)}
            hitSlop={8}
            style={({ pressed }) => [styles.small, pressed && styles.pressed]}
          >
            <Ico name="plus" color={colors.muted} size={12} />
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <Guide>
          <Quiet text={m.address} indent={INDENT - 14} />
          {m.empty ? <Quiet text={t('workspace.sidebar.no_sessions')} indent={INDENT - 14} /> : null}
          {m.via ? <Quiet text={t('native.machines.via', { host: m.via })} indent={INDENT - 14} /> : null}
          {m.reason ? <Quiet text={m.reason} indent={INDENT - 14} /> : null}
          {MACHINE_TOOLS.filter((tool) => m.tools.includes(tool.tool)).map((tool) => (
            <Row key={tool.tool} label={t('native.machines.tool_on', { tool: tool.label, name: m.name })} onPress={() => onTool(m.id, tool.tool)} indent={INDENT - 14}>
              <Ico name={TOOL_ICON[tool.tool]} color={colors.accent} size={12} />
              <Text style={styles.rowText}>{tool.label}</Text>
            </Row>
          ))}
          {m.unreachable.length ? (
            <View style={styles.unreachable}>
              <Text style={common.eyebrow}>{t('native.machines.unreachable_here')}</Text>
              {m.unreachable.map((u, i) => (
                <View key={`${u.name}-${i}`} accessible accessibilityLabel={`${u.name}: ${u.reason}`} style={styles.unreachableRow}>
                  <Text style={styles.rowText}>{u.name}</Text>
                  <Text style={styles.quietText}>{u.reason}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <View style={styles.machineActions}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('native.machines.rename_named', { name: m.name })} onPress={() => onRename(m.id)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <Text style={styles.linkText}>{t('settings.remote.machines.rename')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('native.machines.remove_named', { name: m.name })} onPress={() => onRemove(m.id)} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <Text style={styles.linkText}>{t('session.composer.remove')}</Text>
            </Pressable>
          </View>
        </Guide>
      ) : null}
    </View>
  );
}

interface BotsProps {
  group: BotGroup;
  onBot(machineId: string, botId: string): void;
  onNew(machineId: string): void;
}

const Bots = memo(BotLines, ({ group: was, ...a }, { group: now, ...b }) => sameProps(was, now) && sameProps(a, b));

function BotLines({ group: g, onBot, onNew }: BotsProps) {
  useTheme();
  const t = useT();
  return (
    <View>
      <SectionHead label={t('bots.on_machine', g.machineName)} action={{ icon: 'plus', label: t('bots.new'), onPress: () => onNew(g.machineId) }} />
      {g.state === 'loading' ? (
        <View style={styles.quiet}>
          <Spinner color={colors.muted} size={11} />
          <Text style={styles.quietText}>{t('files.tree.loading')}</Text>
        </View>
      ) : g.state === 'error' ? (
        <Quiet text={t('native.bots.list_failed', { error: String(g.error) })} indent={0} />
      ) : g.bots.length === 0 ? (
        <Quiet text={t('bots.empty')} indent={0} />
      ) : (
        g.bots.map((bot) => (
          <Row key={bot.id} label={bot.name} onPress={() => onBot(g.machineId, bot.id)} indent={8}>
            <Ico name="bot" color={colors.muted} size={12} />
            <Text style={styles.rowText} numberOfLines={1}>
              {bot.name}
            </Text>
            <Text style={styles.meta} numberOfLines={1}>
              {bot.cwd.split('/').filter(Boolean).pop() ?? ''}
            </Text>
          </Row>
        ))
      )}
    </View>
  );
}

const SEARCH = 38;
const TILE = 34;

const styles = themed(() => StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.gap, paddingTop: space.gap, paddingBottom: 6 },
  search: { ...field(), flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, height: SEARCH },
  compact: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  searchInput: { ...lineText(type.tab), flex: 1 },
  list: { paddingHorizontal: space.gap, paddingBottom: space.section, gap: 1 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.gap, paddingTop: space.inset, paddingBottom: 4, minHeight: 32 },
  sectionActions: { flexDirection: 'row', gap: HEAD_GAP },
  foldTop: { marginBottom: -3 },
  foldBottom: { marginTop: -3 },
  small: { width: SMALL, height: SMALL, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  raised: { backgroundColor: colors.raised },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: ROW, paddingRight: space.gap, borderRadius: 6 },
  spaceRow: { flex: 1, minWidth: 0, paddingLeft: 4, paddingRight: 6 },
  chevron: { width: 20, alignItems: 'center' },
  spaceName: { flexGrow: 1, flexShrink: 1, color: colors.muted, fontSize: type.body - 0.5, fontWeight: '500' },
  sessionTitle: { flexGrow: 1, flexShrink: 1, color: colors.muted, fontSize: type.body - 0.5 },
  rowText: { flex: 1, color: colors.muted, fontSize: type.body - 0.5 },
  meta: { maxWidth: 96, color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  machineName: { flexShrink: 1000, minWidth: 0, maxWidth: 96, color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  count: { color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily, minWidth: 12, textAlign: 'right' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  slot: { width: 12, height: 12, alignItems: 'center', justifyContent: 'center' },
  marker: { position: 'absolute', left: 0, top: 12, bottom: 12, width: 2, borderRadius: 1, backgroundColor: colors.petal },
  guide: { marginLeft: 10, paddingLeft: 4, borderLeftWidth: 1, borderLeftColor: colors.border, gap: 1 },
  quiet: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 6 },
  quietText: { color: colors.faint, fontSize: type.tab - 0.5 },
  notice: { marginTop: space.gap, padding: space.gap, borderRadius: 6, backgroundColor: colors.surface },
  noticeText: { color: colors.muted, fontSize: type.tab - 0.5 },
  otherHead: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: ROW, paddingLeft: 8 },
  otherText: { color: colors.muted, fontSize: type.body - 0.5, fontWeight: '500' },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  unreachable: { gap: 6, paddingHorizontal: 6, paddingVertical: space.gap },
  unreachableRow: { gap: 2 },
  machineLine: { flexDirection: 'row', alignItems: 'center', borderRadius: 6, paddingRight: space.gap },
  machineRow: { flex: 1, minWidth: 0, paddingLeft: 4, paddingRight: 6 },
  machineActions: { flexDirection: 'row', gap: space.gap, paddingHorizontal: 2, paddingVertical: 4 },
  link: { minHeight: 36, paddingHorizontal: space.gap, justifyContent: 'center', borderRadius: 6 },
  linkText: { color: colors.muted, fontSize: type.tab },
  cardBody: { backgroundColor: 'transparent' },
  foot: { flexDirection: 'row', gap: 6, paddingHorizontal: space.gap, paddingTop: space.gap },
  tile: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: TILE, paddingHorizontal: space.gap, borderRadius: 8, backgroundColor: colors.surface },
  tilePressed: { backgroundColor: colors.surfaceHover },
  tileOff: { opacity: 0.45 },
  tileText: { flexShrink: 1, color: colors.muted, fontSize: type.tab },
}));
