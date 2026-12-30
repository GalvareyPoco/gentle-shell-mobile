import { Fragment } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useCenterLabel } from '../center/beacon';
import { useFinished } from '../center/context';
import { useT, type TextKey } from '../i18n';
import type { MachineView } from '../machines/fleet';
import { tabKey } from '../state/tabs';
import { colors, island, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Ico, type IcoName } from '../ui/Lucide';
import { Scrim } from '../ui/Scrim';
import { useBackClose } from '../ui/useBackClose';
import type { TabLayout } from './layout';
import { markWord } from './StateMark';
import { sessionMark, type WorkspaceData } from './sidebar';

export function deletable(w: WorkspaceData, machines: readonly MachineView[]): boolean {
  const listed = machines.find((m) => m.machine.id === w.machineId)?.sessions ?? [];
  return !w.rows.some((r) => listed.some((s) => s.id === r.session.id));
}

export const CHIP_WORKSPACES = 8;
const TITLE_BAR = 36;
const WIDTH = 300;
const ITEM = 36;

export function chipWorkspaces(workspaces: readonly WorkspaceData[], cap = CHIP_WORKSPACES): WorkspaceData[] {
  const current = workspaces.findIndex((w) => w.active);
  const picked = new Set<number>(current >= 0 ? [current] : []);
  for (let i = 0; i < workspaces.length && picked.size < cap; i++) picked.add(i);
  return workspaces.filter((_, i) => picked.has(i));
}

export interface WorkspaceMenuProps {
  top: number;
  workspaces: readonly WorkspaceData[];
  machines: readonly MachineView[];
  shown: { machineId: string; sessionId: string } | null;
  botsMachine: string | null;
  tabs: TabLayout;
  compact: boolean;
  center?: { shown: boolean; onShow(): void };
  onWorkspace(workspace: WorkspaceData): void;
  onDelete?(workspace: WorkspaceData): void;
  onSearch(): void;
  onBots(machineId: string): void;
  onMachine(machineId: string): void;
  onSession(machineId: string, sessionId: string, title: string, cwd?: string): void;
  onNewSession(machineId: string): void;
  onAddMachine?(): void;
  onTabs(layout: TabLayout): void;
  onCompact(): void;
  onClose(): void;
}

export function WorkspaceMenu(props: WorkspaceMenuProps) {
  useTheme();
  const t = useT();
  const { top, onClose } = props;
  useBackClose(onClose);
  const { width, height } = useWindowDimensions();
  const finished = useFinished();
  const { label: centerLabel } = useCenterLabel(props.machines);
  const act = (go: () => void) => () => {
    onClose();
    go();
  };
  const connected = props.machines.filter((m) => m.state === 'connected');
  const addMachine = props.machines.length === 0 ? props.onAddMachine : undefined;
  const menuTop = top + TITLE_BAR + 4;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Scrim testID="workspace-menu-scrim" onPress={onClose} />
      <View testID="workspace-menu-place" pointerEvents="box-none" style={[styles.place, { top: menuTop, width: Math.min(WIDTH, width - 16), maxHeight: Math.max(160, height - menuTop - 16) }]}>
        <View testID="workspace-menu" accessibilityLabel={t('workspace.chip.switch')} style={styles.menu}>
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            {connected.map((m) => (
              <Item key={m.machine.id} icon="plus" label={t('workspace.machines.new_session_on', m.machine.name)} onPress={act(() => props.onNewSession(m.machine.id))} />
            ))}
            {addMachine ? <Item icon="plus" label={t('workspace.machines.add')} onPress={act(addMachine)} /> : null}
            {connected.length || addMachine ? <Separator /> : null}
            {props.center ? <Item icon="radar" label={centerLabel} checked={props.center.shown} onPress={act(props.center.onShow)} /> : null}
            {chipWorkspaces(props.workspaces).map((w) => {
              const onDelete = props.onDelete;
              const item = <Item key={w.key} label={w.name} checked={w.active} onPress={act(() => props.onWorkspace(w))} />;
              if (!onDelete || !deletable(w, props.machines)) return item;
              return (
                <View key={w.key} style={styles.deletable}>
                  <View style={styles.grow}>{item}</View>
                  <Pressable
                    testID={`workspace-menu-delete:${w.key}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('palette.row.delete_workspace' as TextKey)} ${w.name}`}
                    onPress={act(() => onDelete(w))}
                    hitSlop={6}
                    style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
                  >
                    <Ico name="x" color={colors.muted} size={14} />
                  </Pressable>
                </View>
              );
            })}
            <Item label={t('workspace.selector.search')} onPress={act(props.onSearch)} />
            {props.botsMachine ? <Item icon="bot" label={t('bots.title')} onPress={act(() => props.onBots(props.botsMachine!))} /> : null}
            {props.machines.length ? (
              <>
                <Separator />
                <Text style={styles.section}>{t('workspace.machines.section')}</Text>
              </>
            ) : null}
            {props.machines.map((m) => {
              return (
                <Fragment key={m.machine.id}>
                  <Item icon="server" label={m.machine.name} onPress={act(() => props.onMachine(m.machine.id))} />
                  {m.sessions.map((s) => {
                    const title = s.title.trim() || t('native.session.untitled');
                    const mark = sessionMark(m.state, s, finished.includes(tabKey(m.machine.id, s.id)));
                    const label = mark !== 'idle' && mark !== 'detached' ? `${title} · ${markWord(mark, t)}` : title;
                    const checked = props.shown?.machineId === m.machine.id && props.shown.sessionId === s.id;
                    return <Item key={s.id} icon="message-square" label={label} checked={checked} onPress={act(() => props.onSession(m.machine.id, s.id, s.title, s.cwd))} />;
                  })}
                  {m.state === 'connected' && m.capabilities.botDefinitions ? <Item icon="bot" label={t('bots.on_machine', m.machine.name)} onPress={act(() => props.onBots(m.machine.id))} /> : null}
                </Fragment>
              );
            })}
            <Separator />
            <Item label={t('workspace.tabs.horizontal')} checked={props.tabs === 'horizontal'} onPress={act(() => props.onTabs('horizontal'))} />
            <Item label={t('workspace.tabs.vertical')} checked={props.tabs === 'vertical'} onPress={act(() => props.onTabs('vertical'))} />
            {props.tabs === 'vertical' ? (
              <>
                <Separator />
                <Item label={t('workspace.tabs.compact_sidebar')} checked={props.compact} onPress={act(props.onCompact)} />
              </>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}

function Separator() {
  useTheme();
  return <View style={styles.separator} />;
}

function Item({ label, icon, checked, onPress }: { label: string; icon?: IcoName; checked?: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="menuitem"
      accessibilityLabel={label}
      accessibilityState={checked === undefined ? undefined : { checked }}
      onPress={onPress}
      style={({ pressed }) => [styles.item, pressed && styles.pressed]}
    >
      <View style={styles.check}>{checked ? <Ico name="check" color={colors.fg} size={14} /> : null}</View>
      {icon ? <Ico name={icon} color={colors.muted} size={14} /> : null}
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  place: { position: 'absolute', left: 8 },
  menu: { ...island(), borderRadius: 10, flexShrink: 1 },
  list: { padding: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: ITEM, paddingHorizontal: 8, borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  check: { width: 14, alignItems: 'center' },
  deletable: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  delete: { width: ITEM, height: ITEM, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  label: { flex: 1, color: colors.fg, fontSize: type.tab },
  separator: { height: 1, marginVertical: 4, backgroundColor: colors.border },
  section: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 2, color: colors.muted, fontSize: type.meta, fontWeight: '500' },
}));
