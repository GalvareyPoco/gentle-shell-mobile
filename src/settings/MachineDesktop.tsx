import type { ReactNode } from 'react';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { pickSession } from '../controls/stats';
import type { DesktopLink } from '../controls/desktopLink';
import { useDesktopLink } from '../controls/useDesktopLink';
import type { MachineView } from '../machines/fleet';
import type { RelayClient } from '../relay/client';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { colors, space } from '../theme';
import { Note } from './parts';
import { Segmented } from '../ui/Segmented';
import { themed, useTheme } from '../theme/store';

export interface MachineDesktopProps {
  machineId?: string;
  sessionId?: string;
  children(link: DesktopLink, machine: MachineView, offline: boolean): ReactNode;
  fill?: boolean;
  beforeSwitch?(go: () => void): void;
  holding?(): boolean;
}

interface Shown {
  view: MachineView;
  client: RelayClient;
  session: string;
}

export function readableMachines(machines: readonly MachineView[], has: (id: string) => boolean): MachineView[] {
  return machines.filter((m) => m.state === 'connected' && m.sessions.length > 0 && has(m.machine.id));
}

export function MachineDesktop({ machineId, sessionId, children, fill, beforeSwitch, holding }: MachineDesktopProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const readable = readableMachines(machines, (id) => !!fleet.client(id));
  const [chosen, setChosen] = useState<string | null>(machineId ?? null);
  const [notice, setNotice] = useState<string | null>(null);
  const [prev, setPrev] = useState<Shown | null>(null);
  const prevGone = !!prev && !readable.some((m) => m.machine.id === prev.view.machine.id);
  // A dropped machine whose page has unsaved work stays shown, not connected.
  const held = prev && prevGone && holding?.() ? prev : null;
  const live = held ? undefined : (readable.find((m) => m.machine.id === chosen) ?? readable[0]);
  const liveSession = live ? (live.machine.id === machineId && sessionId && live.sessions.some((s) => s.id === sessionId) ? sessionId : pickSession(live.sessions)!.id) : null;
  const liveClient = live ? fleet.client(live.machine.id) : undefined;
  const current: Shown | null = held ?? (live && liveClient && liveSession ? { view: live, client: liveClient, session: liveSession } : null);
  if (current && (!prev || prev.view.machine.id !== current.view.machine.id || prev.session !== current.session || prev.client !== current.client)) {
    if (prev && prevGone && live) {
      setNotice(t('native.settings.machine_switched', { name: prev.view.machine.name, other: live.machine.name }));
      setChosen(live.machine.id);
    }
    setPrev(current);
  }

  const others = machines.filter((m) => !readable.includes(m) && m.machine.id !== held?.view.machine.id);
  if (!current) {
    return <Text style={[styles.hint, fill && styles.pad]}>{t('native.settings.connect_machine')}</Text>;
  }
  const shown = held ? (machines.find((m) => m.machine.id === held.view.machine.id) ?? held.view) : current.view;
  const session = current.session;
  const pickable = held ? [shown, ...readable] : readable;
  return (
    <View style={[styles.root, fill && styles.fill]}>
      {pickable.length > 1 ? (
        <Segmented
          label={t('phone.ui.details_machine')}
          segments={pickable.map((m) => ({ value: m.machine.id, label: m.machine.name, icon: 'server' as const }))}
          value={shown.machine.id}
          onChange={(id) => {
            if (id === shown.machine.id) return;
            const go = () => {
              if (held) setPrev(null);
              setNotice(null);
              setChosen(id);
            };
            if (beforeSwitch) beforeSwitch(go);
            else go();
          }}
        />
      ) : null}
      {held ? <Note tone="warning">{t('native.settings.machine_held', { name: shown.machine.name })}</Note> : notice ? <Note tone="info">{notice}</Note> : null}
      {pickable.length > 1
        ? others.map((m) => (
            <Text key={m.machine.id} style={[styles.hint, styles.other]}>
              {m.state === 'connected' ? t('native.settings.open_session', { name: m.machine.name }) : t('native.usage.not_reachable', { name: m.machine.name })}
            </Text>
          ))
        : null}
      <Linked key={`${shown.machine.id}:${session}`} client={current.client} session={session} machine={shown} offline={!!held}>
        {children}
      </Linked>
    </View>
  );
}

function Linked({ client, session, machine, offline, children }: { client: RelayClient; session: string; machine: MachineView; offline: boolean; children: MachineDesktopProps['children'] }) {
  useTheme();
  const link = useDesktopLink(client, session);
  return <>{children(link, machine, offline)}</>;
}

const styles = themed(() => StyleSheet.create({
  root: { gap: space.section },
  fill: { flex: 1, gap: space.gap },
  pad: { padding: space.section },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  other: { paddingHorizontal: space.inset },
}));
