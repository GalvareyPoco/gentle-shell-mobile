import { memo, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useFinished } from '../center/context';
import { useT } from '../i18n';
import { useFleetSnapshot } from '../state/FleetContext';
import { useTabsSnapshot } from '../state/TabsContext';
import { useRememberedHere } from '../state/workspaces';
import { alpha, colors, growthIn, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico } from '../ui/Lucide';
import { CenterEntry } from './CenterEntry';
import { initials, markHue } from './mark';
import { lastUnopened, sameRow, sessionTitle, sidebarWorkspaces, type SessionRowData, type WorkspaceData } from './sidebar';
import { WorkspaceAddMenu } from './SidebarMenus';
import { markValue, RowMark } from './StateMark';
import { useSteady } from './steady';
import { deletable } from './WorkspaceMenu';
import { useWorkspaceNamesHere } from './workspaceNames';
import { WorkspaceRowMenu } from './WorkspaceRowMenu';

const TILE = 28;
const SESSION_HEIGHT = 24;
const GROUP_GAP = 6;
const RAIL_INSET = 2;
const GROWS = 1.2;

export interface CompactSidebarProps {
  center: { shown: boolean; onShow(): void };
  onExpand(): void;
  onSwitch(workspace: WorkspaceData): void;
  onOpen(row: SessionRowData): void;
  onTabMenu(key: string): void;
  onNewIn(machineId: string, cwd: string): void;
  onTerminalIn(machineId: string, cwd: string): void;
  onNotice(text: string): void;
  onNewWorkspace(): void;
  onDeleteWorkspace?(workspace: WorkspaceData): void;
}

function tone(row: SessionRowData): string {
  if (row.mark === 'needs') return colors.warning;
  if (row.mark === 'working') return colors.accent;
  if (row.mark === 'failed') return colors.danger;
  if (row.mark === 'finished') return colors.success;
  if (row.mark === 'detached') return colors.faint;
  return row.active ? colors.fg : colors.muted;
}

export function CompactSidebar({ center, onExpand, onSwitch, onOpen, onTabMenu, onNewIn, onTerminalIn, onNotice, onNewWorkspace, onDeleteWorkspace }: CompactSidebarProps) {
  useTheme();
  const t = useT();
  const { machines } = useFleetSnapshot();
  const tabs = useTabsSnapshot();
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const finished = useFinished();
  const { workspaces } = useMemo(() => sidebarWorkspaces(machines, tabs, names, remembered, finished), [machines, tabs, names, remembered, finished]);
  const openRow = useSteady(onOpen);
  const tabMenu = useSteady(onTabMenu);
  const [menu, setMenu] = useState<WorkspaceData | null>(null);
  const [tileMenu, setTileMenu] = useState<WorkspaceData | null>(null);
  const canTerminal = (machineId: string) => machines.some((v) => v.machine.id === machineId && v.state === 'connected' && v.capabilities.terminalSessions);
  const act = (run: () => void) => () => {
    setMenu(null);
    run();
  };
  const continueIn = (w: WorkspaceData) => {
    const row = lastUnopened(w);
    if (row) onOpen(row);
    else onNotice(t('workspace.continue_last_session.none'));
  };
  return (
    <View testID="compact-sidebar" style={styles.column}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workspace.sidebar.expand')}
        onPress={onExpand}
        hitSlop={4}
        style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
      >
        <Ico name="panel-left-open" color={colors.muted} size={16} />
      </Pressable>
      <CenterEntry tile shown={center.shown} onPress={center.onShow} />
      <ScrollView style={styles.scroll} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {workspaces.map((w, index) => {
          const hue = markHue(w.name);
          const open = w.rows.filter((r) => r.tab);
          return (
            <View key={w.key} style={styles.group}>
              <Pressable
                testID={`compact-workspace-${index}`}
                accessibilityRole="button"
                accessibilityLabel={w.name}
                accessibilityState={{ selected: w.active }}
                onPress={() => onSwitch(w)}
                onLongPress={onDeleteWorkspace ? () => setTileMenu(w) : undefined}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.tile,
                  index > 0 && styles.apart,
                  { backgroundColor: pressed ? colors.surfaceHover : alpha(hue, 0.12), borderColor: w.active ? hue : 'transparent' },
                ]}
              >
                <Text maxFontSizeMultiplier={GROWS} style={[styles.glyph, { color: hue }]}>{initials(w.name, 2)}</Text>
              </Pressable>
              {open.map((row, i) => (
                <CompactTab key={row.key} row={row} number={i + 1} onOpen={openRow} onMenu={tabMenu} />
              ))}
              {w.active || open.length === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('workspace.sidebar.new_agent_or_terminal_short')}
                  onPress={() => setMenu(w)}
                  hitSlop={{ left: 6, right: 6 }}
                  style={({ pressed }) => [styles.session, pressed && styles.pressed]}
                >
                  <Ico name="plus" color={colors.muted} size={14} />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workspace.menu.new_workspace')}
        onPress={onNewWorkspace}
        hitSlop={6}
        style={({ pressed }) => [styles.folder, pressed && styles.pressed]}
      >
        <Ico name="folder-plus" color={colors.muted} size={14} />
      </Pressable>
      {menu ? (
        <WorkspaceAddMenu
          name={menu.name}
          onAgent={act(() => onNewIn(menu.machineId, menu.root))}
          onTerminal={canTerminal(menu.machineId) ? act(() => onTerminalIn(menu.machineId, menu.root)) : null}
          onContinue={act(() => continueIn(menu))}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {tileMenu && onDeleteWorkspace ? (
        <WorkspaceRowMenu
          name={tileMenu.name}
          onDelete={
            deletable(tileMenu, machines)
              ? () => {
                  setTileMenu(null);
                  onDeleteWorkspace(tileMenu);
                }
              : null
          }
          onClose={() => setTileMenu(null)}
        />
      ) : null}
    </View>
  );
}

interface CompactTabProps {
  row: SessionRowData;
  number: number;
  onOpen(row: SessionRowData): void;
  onMenu(key: string): void;
}

const CompactTab = memo(
  function CompactTab({ row, number, onOpen, onMenu }: CompactTabProps) {
    useTheme();
    const t = useT();
    const color = tone(row);
    return (
      <Pressable
        testID={`compact-tab-${row.key}`}
        accessibilityRole="tab"
        accessibilityLabel={sessionTitle(row.session)}
        accessibilityValue={markValue(row.mark, false, t)}
        accessibilityState={{ selected: row.active }}
        onPress={() => onOpen(row)}
        onLongPress={() => onMenu(row.key)}
        hitSlop={{ left: 6, right: 6 }}
        style={({ pressed }) => [styles.session, row.active && styles.raised, pressed && !row.active && styles.pressed]}
      >
        {row.mark === 'idle' ? <Ico name="bot" color={color} size={12} /> : <RowMark mark={row.mark} />}
        <Text maxFontSizeMultiplier={Math.min(GROWS, growthIn(SESSION_HEIGHT, type.meta))} style={[styles.number, { color }]}>{String(number)}</Text>
      </Pressable>
    );
  },
  (a, b) => a.number === b.number && a.onOpen === b.onOpen && a.onMenu === b.onMenu && sameRow(a.row, b.row),
);

const styles = themed(() => StyleSheet.create({
  column: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: 8 },
  toggle: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  scroll: { flex: 1, alignSelf: 'stretch' },
  list: { alignItems: 'center', paddingHorizontal: RAIL_INSET, gap: 4 },
  group: { alignItems: 'center' },
  apart: { marginTop: GROUP_GAP },
  tile: { width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1 },
  glyph: { fontSize: 11, fontWeight: '700', lineHeight: 13 },
  session: { flexDirection: 'row', gap: 1, width: TILE, height: SESSION_HEIGHT, marginTop: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  number: { fontSize: type.meta, fontFamily: type.monoFamily },
  raised: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  folder: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
}));
