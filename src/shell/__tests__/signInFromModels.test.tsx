import { act, fireEvent, screen, within } from '@testing-library/react-native';

import { MemoryStorage } from '../../machines/store';
import { resetHelperLimits } from '../../providers/session';
import { officialProvider } from '../../relay/fakeLogin';
import { TabStore } from '../../state/tabs';
import { pump } from '../../testing/relayHarness';
import { mountShell } from '../../testing/shell/testShell';
import { toolsFleet } from '../../testing/toolsHost';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('expo-screen-capture', () => ({ preventScreenCaptureAsync: jest.fn(async () => undefined), allowScreenCaptureAsync: jest.fn(async () => undefined) }));

let stop: (() => void) | null = null;
beforeEach(() => resetHelperLimits());
afterEach(async () => {
  await act(async () => stop?.());
  stop = null;
});

const press = async (name: string | RegExp, inside: Pick<typeof screen, 'getByRole'> = screen) => {
  await act(async () => fireEvent.press(inside.getByRole('button', { name })));
  await pump();
};

async function shell() {
  const env = await toolsFleet();
  stop = env.stop;
  env.host.hello = { ...env.host.hello, login: true };
  env.host.login.providers = [officialProvider('claude-code', 'signedOut')];
  env.host.conversation('ws-1').controls.unavailable = [{ provider: 'claude-code', why: "Claude isn't signed in.", signIn: true, command: 'claude auth login' }];
  const store = await TabStore.load(new MemoryStorage());
  store.open({ machineId: env.machineId, sessionId: 'ws-1', title: 'Fix the form', cwd: '/home/me/shop' });
  store.activate(`${env.machineId}/ws-1`);
  await act(async () => env.transport.connections.at(-1)?.drop('restarted'));
  await act(async () => env.fleet.client(env.machineId)?.reconnectNow());
  await mountShell(env.fleet, store);
  await pump();
  const begun = () => env.sent('login_input').map((m) => m.request).filter((r) => (r as { type: string }).type === 'login');
  return { env, begun };
}
const SIGN_IN = 'Sign in to Anthropic · subscription';

it('Sign in, in the model picker, opens that sign-in on that machine', async () => {
  const { begun } = await shell();
  await press(/^Model: /);
  await press(SIGN_IN, within(screen.getByLabelText('Model sheet')));
  expect(screen.getByLabelText('Providers screen')).toBeTruthy();
  expect(begun()).toEqual([{ type: 'login', provider: 'claude-code', authType: 'oauth' }]);
});

it('and in Profiles, which it comes back to', async () => {
  const { begun } = await shell();
  await fireEvent.press(screen.getByLabelText('Menu'));
  await fireEvent.press(within(screen.getByLabelText('Menu sheet')).getByLabelText('Profiles'));
  await pump();
  await press(/^balanced/);
  await press(/^Model for orchestrator/);
  await press(SIGN_IN);
  expect(begun()).toHaveLength(1);
  await press(/^Back to Profiles/);
  expect(screen.getByLabelText('Profiles screen')).toBeTruthy();
});

it('from the model picker, isn’t begun again by a connection that comes back', async () => {
  const { env, begun } = await shell();
  await press(/^Model: /);
  await press(SIGN_IN, within(screen.getByLabelText('Model sheet')));
  expect(begun()).toHaveLength(1);
  env.host.reachable = false;
  await act(async () => env.transport.connections.forEach((connection) => connection.drop('gone')));
  await pump();
  expect(screen.getByText(/isn.t connected/)).toBeTruthy();
  env.host.reachable = true;
  resetHelperLimits();
  await act(async () => env.fleet.client(env.machineId)?.reconnectNow());
  await pump();
  expect(screen.queryByText(/isn.t connected/)).toBeNull();
  expect(env.sent('login_input').map((m) => (m.request as { type: string }).type).at(-1)).toBe('list');
  expect(begun()).toHaveLength(1);
});

it('from Profiles with edits unsaved, asks before leaving them', async () => {
  const { begun } = await shell();
  await fireEvent.press(screen.getByLabelText('Menu'));
  await fireEvent.press(within(screen.getByLabelText('Menu sheet')).getByLabelText('Profiles'));
  await pump();
  await press(/^balanced/);
  await press(/^Model for orchestrator/);
  await press('openai/gpt-5');
  await press(/^Model for orchestrator/);
  await press(SIGN_IN);
  expect(begun()).toHaveLength(0);
  expect(screen.getAllByText(/unsaved/).length).toBeGreaterThan(0);
  await act(async () => fireEvent.press(screen.getAllByRole('button', { name: /^Discard/ }).at(-1)!));
  await pump();
  expect(begun()).toHaveLength(1);
});
