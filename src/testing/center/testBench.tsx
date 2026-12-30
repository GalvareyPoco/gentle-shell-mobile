import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { Fleet } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import type { RelayMessage, SessionEntry } from '../../relay/protocol';
import { mountShell } from '../shell/testShell';
import { setWindow } from '../shell/testWindow';
import { FakeClock } from '../fakeClock';
import { pump } from '../relayHarness';

const WIDE_WINDOW = 1300;

export const WIDE = (globalThis as { centerWide?: boolean }).centerWide === true;

export const wideIt = (name: string, run: () => Promise<void>) => {
  if (WIDE) it(name, run);
};

export const phoneIt = (name: string, run: () => Promise<void>) => {
  if (!WIDE) it(name, run);
};

export const inThisLayout = () =>
  beforeEach(async () => {
    if (WIDE) await setWindow(WIDE_WINDOW);
  });

export const leave = async () => {
  const sheet = WIDE ? null : screen.queryByTestId('center-panel');
  if (sheet) await press(within(sheet).getByRole('button', { name: /^(Close|Cerrar)$/ }));
};

export const s = (id: string, title: string, state = 'idle', over: Partial<SessionEntry> = {}): SessionEntry => ({ id, title, cwd: '/home/me/shop', state, since: Date.now() - 61_000, ...over });

export const said = (text: string): RelayMessage => ({ role: 'assistant', content: [{ type: 'text', text }], stopReason: 'stop' });
export const reads = (path: string): RelayMessage => ({ role: 'assistant', content: [{ type: 'toolCall', id: `call-${path}`, name: 'read', arguments: { path } }], stopReason: 'toolUse' });

export const agent = (id: string, state: string, over: RelayMessage = {}): RelayMessage => ({ id, name: `Worker ${id}`, agent: `gentle-ai-worker ${id}`, state, task: `Task ${id}`, needs: 'nothing', ...over });
export const crew = (rev: number, more: number, ...shown: RelayMessage[]) => ({ rev, more, shown: shown.map(({ id, name, agent: of, state, task }) => ({ id, name, agent: of, state, task })) }) as SessionEntry['subagents'];

export const CARDS_HELLO: RelayMessage = { type: 'hello', version: 1, answerListed: true };

export async function bench(sessions: SessionEntry[], { extras = true, cards = false }: { extras?: boolean; cards?: boolean } = {}) {
  const clock = new FakeClock();
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost({ extras, sessions, hello: cards ? CARDS_HELLO : undefined }));
  const store = await MachineStore.load(new MemoryStorage());
  const boxId = (await store.add({ name: 'Workstation', address: 'box' })).id;
  const fleet = new Fleet({ store, transport, clock });
  let running = fleet;
  fleet.start();
  await pump();
  const mount = (options?: { hosted?: boolean }) => mountShell(fleet, undefined, undefined, undefined, options);
  const madeAgain = async ({ unmount, store: tabs, center }: Awaited<ReturnType<typeof mountShell>>, meanwhile = () => undefined as void) => {
    await unmount();
    running.stop();
    meanwhile();
    running = new Fleet({ store, transport, clock });
    running.start();
    const again = await mountShell(running, tabs, undefined, undefined, { kept: center });
    await pump();
    return again;
  };
  const change = async (id: string, over: Partial<SessionEntry> | null) => {
    await act(async () => host.setSessions(host.sessions.flatMap((e) => (e.id !== id ? [e] : over ? [{ ...e, ...over }] : []))));
    await pump();
  };
  const conn = () => transport.connections[transport.connections.length - 1];
  const asked = () => transport.sent('request').map((m) => m.command as RelayMessage).filter((c) => c.type === 'get_session_details');
  const prompts = () => transport.sent('request').map((m) => m.command as RelayMessage).filter((c) => c.type === 'prompt').map((c) => c.message);
  const attached = () => transport.sent('attach').map((m) => m.session);
  const following = () => host.sessions.map(({ id }) => id).filter((id) => host.isAttached(id, conn()));
  return { clock, transport, host, boxId, fleet, mount, madeAgain, change, conn, asked, prompts, attached, following, stop: () => running.stop() };
}

export const home = () => screen.getByTestId('home');
export const panel = () => within(home()).getByTestId('center-panel');
export const field = () => within(home()).getByTestId('center-field');
export const note = () => within(home()).queryByTestId('center-note');
export const press = async (target: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(target);
  await pump();
};
export const card = (title: string) => within(home()).getAllByTestId('center-card').find((c) => (c.props.accessibilityLabel as string).startsWith(title))!;
export const map = () => within(home()).getByTestId('center-machine');
export const agents = (where = panel()) => within(where).queryAllByTestId('center-agent').map((row) => row.props.accessibilityLabel as string);
export const agentRow = (name: string, where = panel()) => within(where).getAllByTestId('center-agent').find((row) => (row.props.accessibilityLabel as string).startsWith(name))!;
export const inPanel = (name: string | RegExp) => within(panel()).queryByRole('button', { name });
export const write = async (text: string) => {
  await fireEvent.changeText(field(), text);
  await press(within(home()).getByRole('button', { name: 'Send' }));
};
