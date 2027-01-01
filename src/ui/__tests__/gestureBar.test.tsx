import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { StyleSheet, Text } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { BotScreen } from '../../bots/ui/BotScreen';
import { BotsScreen } from '../../bots/ui/BotsScreen';
import { GitScreen } from '../../git/ui/GitScreen';
import { Docked } from '../../shell/Docked';
import { Drawer } from '../../shell/Drawer';
import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { SAMPLE_BOT, toolsFleet } from '../../testing/toolsHost';

const BAR = 24;
const overBar = (children: ReactNode) => <SafeAreaInsetsContext.Provider value={{ top: 0, right: 0, left: 0, bottom: BAR }}>{children}</SafeAreaInsetsContext.Provider>;

type Drawn = NonNullable<ReturnType<typeof screen.getByLabelText>['parent']>;
const roomUnder = (from: Drawn): number => {
  let room = 0;
  for (let view: Drawn | null = from.parent; view; view = view.parent) {
    const { paddingBottom } = (StyleSheet.flatten(view.props.style as object) ?? {}) as { paddingBottom?: number };
    room = Math.max(room, paddingBottom ?? 0);
  }
  return room;
};

let stop: (() => void) | null = null;
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

async function onMachine(draw: (machineId: string) => ReactNode) {
  const env = await toolsFleet();
  stop = env.stop;
  await render(<FleetProvider fleet={env.fleet}>{overBar(draw(env.machineId))}</FleetProvider>);
  await pump();
}

describe('nothing sits under the gesture bar', () => {
  it('not the field of a bot', async () => {
    await onMachine((id) => <BotScreen machineId={id} botId={SAMPLE_BOT} onDeleted={() => undefined} />);
    expect(roomUnder(screen.getByLabelText('New assignment'))).toBeGreaterThanOrEqual(BAR);
  });

  it('not the end of a new bot, nor its folder picker', async () => {
    await onMachine((id) => <BotsScreen machineId={id} onOpenBot={() => undefined} />);
    await fireEvent.press(screen.getByLabelText('New bot'));
    expect(roomUnder(screen.getByLabelText('Create bot'))).toBeGreaterThanOrEqual(BAR);
    await fireEvent.press(screen.getByLabelText('Choose a folder'));
    await pump();
    expect(roomUnder(screen.getByLabelText(/^Open a session in/))).toBeGreaterThanOrEqual(BAR);
  });

  it('not the folder picker of Git', async () => {
    await onMachine((id) => <GitScreen machineId={id} />);
    await fireEvent.press(screen.getByLabelText('Choose a folder…'));
    await pump();
    expect(roomUnder(screen.getByLabelText(/^Open a session in/))).toBeGreaterThanOrEqual(BAR);
  });

  it.each(['left', 'right'] as const)('not what the %s drawer holds', async (side) => {
    await render(
      overBar(
        <Drawer side={side} open onOpen={() => undefined} onClose={() => undefined} label="Panel" top={0}>
          <Text accessibilityLabel="foot">Foot</Text>
        </Drawer>,
      ),
    );
    expect(roomUnder(screen.getByLabelText('foot'))).toBe(BAR);
  });

  it('not what a docked panel holds, whose card already ends a little over the edge', async () => {
    await render(
      overBar(
        <Docked side="right" width={260} label="Panel">
          <Text accessibilityLabel="foot">Foot</Text>
        </Docked>,
      ),
    );
    expect(roomUnder(screen.getByLabelText('foot'))).toBe(BAR - 6);
  });
});
