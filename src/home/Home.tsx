import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { sessionSurface } from '../screens/sessionSurface';
import { homeRows, paletteLines, type PaletteRow } from '../shell/palette';
import { sidebarWorkspaces, type SessionRowData } from '../shell/sidebar';
import { Tile } from '../shell/Sidebar';
import { RowMark } from '../shell/StateMark';
import { useWorkspaceNamesHere } from '../shell/workspaceNames';
import { useFleetSnapshot } from '../state/FleetContext';
import { useTabsSnapshot } from '../state/TabsContext';
import { useRememberedHere } from '../state/workspaces';
import { colors, field, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button, EmptyState, SectionLabel } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { homeTerminal, recentSessions, type HomeSidebar } from './home';

export interface HomeProps {
  onOpen(target: { machineId: string; sessionId: string; title: string; cwd?: string }): void;
  onAgent(): void;
  onTerminal(machineId: string): void;
  onAddMachine(): void;
  /** Where the machines' "+" can be reached, so the hint names the right gesture. */
  sidebar: HomeSidebar;
}

export function Home({ onOpen, onAgent, onTerminal, onAddMachine, sidebar }: HomeProps) {
  useTheme();
  const t = useT();
  const { machines } = useFleetSnapshot();
  const tabs = useTabsSnapshot();
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const [query, setQuery] = useState('');
  const { workspaces, other } = useMemo(() => sidebarWorkspaces(machines, tabs, names, remembered), [machines, tabs, names, remembered]);
  const reachable = useMemo(() => {
    const connected = new Set(machines.filter((m) => m.state === 'connected').map((m) => m.machine.id));
    return { ...tabs, tabs: tabs.tabs.filter((tab) => connected.has(tab.machineId)) };
  }, [machines, tabs]);
  // The rows carry their words in the active language: a new language makes them again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => paletteLines(homeRows(query, machines, reachable)), [query, machines, reachable, t]);
  const typed = query.trim().length > 0;
  const terminal = homeTerminal(machines, sidebar);
  const several = machines.length > 1;
  const open = (row: SessionRowData) => onOpen({ machineId: row.machineId, sessionId: row.session.id, title: row.session.title, cwd: row.session.cwd });
  const pick = (row: PaletteRow) => {
    if (row.action.kind === 'session') onOpen({ machineId: row.action.machineId, sessionId: row.action.sessionId, title: row.action.title, cwd: row.action.cwd });
  };

  return (
    <View testID="home" accessibilityLabel={t('native.home.title')} style={sessionSurface}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.search}>
          <Ico name="search" color={colors.faint} size={14} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('native.home.search')}
            accessibilityLabel={t('native.home.search')}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
            style={styles.searchInput}
          />
        </View>
        <View style={styles.tiles}>
          <Tile icon="bot" label={t('workspace.pane_kind.agent')} hint={t('workspace.menu.new_agent_tab')} onPress={onAgent} />
          <Tile
            icon="square-terminal"
            label={t('workspace.pane_kind.terminal')}
            hint={t('workspace.menu.new_terminal_tab')}
            onPress={'machineId' in terminal ? () => onTerminal(terminal.machineId) : null}
          />
        </View>
        {'why' in terminal ? <Text style={styles.why}>{t(terminal.why)}</Text> : null}

        {typed ? (
          found.length === 0 ? (
            <Text style={styles.quiet}>{t('workspace.sidebar.no_match')}</Text>
          ) : (
            found.map((line) =>
              'header' in line ? (
                <SectionLabel key={`h:${line.header}`} style={styles.label}>
                  {line.header}
                </SectionLabel>
              ) : (
                <Pressable
                  key={line.row.key}
                  testID="home-result"
                  accessibilityRole="button"
                  accessibilityLabel={line.row.title}
                  accessibilityHint={line.row.detail}
                  onPress={() => pick(line.row)}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                >
                  <Ico name="message-square" color={colors.muted} size={12} />
                  <Text style={styles.title} numberOfLines={1}>
                    {line.row.title}
                  </Text>
                  {line.row.meta ? <Text style={styles.meta}>{line.row.meta}</Text> : null}
                  <Text style={styles.detail} numberOfLines={1}>
                    {line.row.detail}
                  </Text>
                </Pressable>
              ),
            )
          )
        ) : machines.length === 0 ? (
          <EmptyState
            icon="server"
            title={t('native.machines.none')}
            body={t('native.home.no_machines')}
            action={<Button kind="primary" label={t('workspace.machines.add')} onPress={onAddMachine} />}
          />
        ) : workspaces.length === 0 && other.length === 0 ? (
          <Text style={styles.quiet}>{t('workspace.sidebar.no_sessions')}</Text>
        ) : (
          <>
            <SectionLabel style={styles.label}>{t('workspace.sidebar.workspaces')}</SectionLabel>
            {workspaces.map((w) => (
              <View key={w.key} testID="home-workspace" accessible={false} accessibilityLabel={w.name} style={styles.workspace}>
                <View style={styles.head}>
                  <Ico name="folder" color={colors.muted} size={13} />
                  <Text style={styles.name} numberOfLines={1}>
                    {w.name}
                  </Text>
                  {several ? (
                    <Text style={styles.meta} numberOfLines={1}>
                      {w.machineName}
                    </Text>
                  ) : null}
                </View>
                {recentSessions(w).map((row) => (
                  <Session key={row.key} row={row} onOpen={open} />
                ))}
              </View>
            ))}
            {other.length ? (
              <View style={styles.workspace}>
                <View style={styles.head}>
                  <Ico name="folder" color={colors.muted} size={13} />
                  <Text style={styles.name}>{t('workspace.sidebar.other_folders')}</Text>
                </View>
                {recentSessions({ rows: other }).map((row) => (
                  <Session key={row.key} row={row} onOpen={open} />
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function Session({ row, onOpen }: { row: SessionRowData; onOpen(row: SessionRowData): void }) {
  useTheme();
  const t = useT();
  const title = row.session.title.trim() || t('native.session.untitled');
  return (
    <Pressable testID="home-session" accessibilityRole="button" accessibilityLabel={title} onPress={() => onOpen(row)} style={({ pressed }) => [styles.row, styles.indent, pressed && styles.pressed]}>
      <Ico name={row.tab ? 'message-square' : 'history'} color={colors.muted} size={12} />
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <RowMark mark={row.mark} />
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    content: { padding: space.section, gap: space.gap, maxWidth: 560, width: '100%', alignSelf: 'center' },
    search: { ...field(), flexDirection: 'row', alignItems: 'center', gap: 6, height: 38 },
    searchInput: { flex: 1, color: colors.fg, fontSize: type.tab, paddingVertical: 0 },
    tiles: { flexDirection: 'row', gap: 6 },
    why: { color: colors.muted, fontSize: 12 },
    label: { paddingTop: space.gap },
    quiet: { color: colors.muted, fontSize: type.tab, paddingVertical: space.gap },
    workspace: { gap: 2 },
    head: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 30 },
    name: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '600' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: touch, paddingHorizontal: space.gap, borderRadius: radius.row },
    indent: { marginLeft: 12 },
    pressed: { backgroundColor: colors.surfaceHover },
    title: { flexShrink: 1, color: colors.fg, fontSize: type.tab },
    meta: { color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
    detail: { flex: 1, color: colors.muted, fontSize: 12, textAlign: 'right' },
  }),
);
