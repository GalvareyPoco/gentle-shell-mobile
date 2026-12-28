import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { CommandCenter } from '../center/CommandCenter';
import { useT } from '../i18n';
import { surface } from '../screens/sessionSurface';
import { COMPACT_SIDEBAR_WIDTH, SIDEBAR_DEFAULT_WIDTH } from '../shell/layout';
import { Tile } from '../shell/Sidebar';
import { useFleetSnapshot } from '../state/FleetContext';
import { colors, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button, EmptyState } from '../ui/common';
import { homeTerminal, type HomeSidebar } from './home';

export interface HomeProps {
  onOpen(target: { machineId: string; sessionId: string; title: string; cwd?: string }): void;
  onForm(): void;
  onTerminal(machineId: string): void;
  onAddMachine(): void;
  sidebar: HomeSidebar;
  covered?: boolean;
}

const SIDEBAR_WIDTHS: Record<HomeSidebar, number> = { drawer: 0, rail: COMPACT_SIDEBAR_WIDTH, open: SIDEBAR_DEFAULT_WIDTH };

export function Home({ onOpen, onForm, onTerminal, onAddMachine, sidebar, covered }: HomeProps) {
  useTheme();
  const t = useT();
  const { machines } = useFleetSnapshot();
  const { width } = useWindowDimensions();
  const terminal = homeTerminal(machines, sidebar);
  const footer = (
    <View style={styles.terminal}>
      <View style={styles.tiles}>
        <Tile
          icon="square-terminal"
          label={t('workspace.pane_kind.terminal')}
          hint={t('workspace.menu.new_terminal_tab')}
          onPress={'machineId' in terminal ? () => onTerminal(terminal.machineId) : null}
        />
      </View>
      {'why' in terminal ? <Text style={styles.why}>{t(terminal.why)}</Text> : null}
    </View>
  );
  if (machines.length > 0) return <CommandCenter onOpen={onOpen} onForm={onForm} width={width - SIDEBAR_WIDTHS[sidebar]} footer={footer} covered={covered} />;
  return (
    <View testID="home" accessibilityLabel={t('command_center.name')} style={surface.session}>
      <ScrollView contentContainerStyle={styles.content}>
        <EmptyState
          icon="server"
          title={t('native.machines.none')}
          body={t('native.home.no_machines')}
          action={<Button kind="primary" label={t('workspace.machines.add')} onPress={onAddMachine} />}
        />
        {footer}
      </ScrollView>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    content: { padding: space.section, gap: space.section, maxWidth: 560, width: '100%', alignSelf: 'center' },
    terminal: { gap: space.gap },
    tiles: { flexDirection: 'row' },
    why: { color: colors.muted, fontSize: type.tab },
  }),
);
