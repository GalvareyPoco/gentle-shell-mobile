import { render } from '@testing-library/react-native';

import { Fleet } from '../machines/fleet';
import { MachineStore, MemoryStorage } from '../machines/store';
import { FakeHost, FakeTransport } from '../relay/fakeTransport';
import type { SessionEntry } from '../relay/protocol';
import { FleetProvider } from '../state/FleetContext';
import type { BrowserStore } from '../browser/store';
import { LayoutStore } from '../state/layout';
import { TabStore } from '../state/tabs';
import { TabsProvider } from '../state/TabsContext';
import { pump } from '../testing/relayHarness';
import { Shell } from './Shell';
import type { ScreenRoute } from './routes';
import { phoneWindow } from './testWindow';

// The shell's tests run on a phone's window (drawers), not Jest's 750 dp one (testWindow.ts).
phoneWindow();

export const MARK_SESSIONS: SessionEntry[] = [
  { id: 'w1', title: 'Busy one', cwd: '/home/me/shop', state: 'working', since: 4 },
  { id: 'n1', title: 'Asks a question', cwd: '/home/me/shop', state: 'waiting', since: 3 },
  { id: 'f1', title: 'Broke the build', cwd: '/home/me/api', state: 'error', error: 'npm test failed', since: 2 },
  { id: 'i1', title: 'Quiet one', cwd: '/home/me/docs', state: 'idle', since: 1 },
];

/** Workstation (`box`) with sessions in every state, and an Old desk nobody answers. */
export async function marksFleet() {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: MARK_SESSIONS.map((s) => ({ ...s })) }));
  const store = await MachineStore.load(new MemoryStorage());
  const ws = await store.add({ name: 'Workstation', address: 'box' });
  const desk = await store.add({ name: 'Old desk', address: 'gone-box' });
  const fleet = new Fleet({ store, transport });
  fleet.start();
  await pump();
  const sent = (type: string) => transport.sent(type);
  return { transport, host, fleet, machineId: ws.id, deskId: desk.id, sent, stop: () => fleet.stop() };
}

/** `layout`: the sidebars' choices (a fresh one on memory by default, so no test sees another's); `browser`: the browser's pages (the app's own by default). */
export async function mountShell(fleet: Fleet, tabs?: TabStore, layout?: LayoutStore, browser?: BrowserStore) {
  const store = tabs ?? (await TabStore.load(new MemoryStorage()));
  const sidebars = layout ?? (await LayoutStore.load(new MemoryStorage()));
  const screens: ScreenRoute[] = [];
  await render(
    <FleetProvider fleet={fleet}>
      <TabsProvider store={store}>
        <Shell onScreen={(route) => screens.push(route)} layout={sidebars} browser={browser} />
      </TabsProvider>
    </FleetProvider>,
  );
  await pump();
  return { store, screens };
}
