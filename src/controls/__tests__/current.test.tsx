import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import { fakeRelay, pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Botón de agregar a Wallet ausente', cwd: '/home/me/wallet', state: 'idle', since: 1 };
const model = (id: string, name: string, contextWindow: number) => ({ id, name, provider: 'anthropic', contextWindow, reasoning: true, input: ['text', 'image'] });
// Two models share a name prefix with the current one, which is not first.
const MODELS = [
  model('claude-opus-4-5', 'Claude Opus 4.5 (latest)', 200000),
  model('claude-opus-4-5-20251101', 'Claude Opus 4.5', 200000),
  model('claude-opus-5-5', 'Claude Opus 5.5', 1000000),
  model('claude-sonnet-4-5', 'Claude Sonnet 4.5', 200000),
];
// A real session's stats: the tokens totals are cumulative (5.1M here); the context is the last turn's (398k of 1M).
const STATS = {
  sessionId: 'x',
  userMessages: 41,
  assistantMessages: 160,
  toolCalls: 230,
  toolResults: 230,
  totalMessages: 431,
  tokens: { input: 820000, output: 96000, cacheRead: 4100000, cacheWrite: 120000, total: 5136000 },
  cost: 18.42,
  contextUsage: { tokens: 398000, contextWindow: 1000000, percent: 39.8 },
};

async function open() {
  const relay = fakeRelay({ sessions: [SESSION] });
  const agent = relay.host.conversation('s-1').controls;
  agent.models = MODELS;
  agent.model = MODELS[2];
  agent.stats = STATS;
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="x" machineName="Desktop" onBack={() => undefined} />);
  await pump();
  return { relay, agent };
}

it('the chip names the session’s model as get_state does, matched by provider and id, also once the list is read', async () => {
  await open();
  expect(screen.getByLabelText('Model: Claude Opus 5.5. Change it')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Model: Claude Opus 5.5. Change it'));
  await pump();
  expect(within(screen.getByLabelText('Model sheet')).getByLabelText('Claude Opus 5.5, current')).toBeTruthy();
  await fireEvent.press(screen.getByLabelText('Close'));
  expect(screen.getByLabelText('Model: Claude Opus 5.5. Change it')).toBeTruthy();
  expect(screen.queryByLabelText('Model: Claude Opus 4.5 (latest). Change it')).toBeNull();
});

it('a model changed elsewhere (the desktop, /model) shows after the next turn, as refresh_state reads it', async () => {
  const { relay, agent } = await open();
  agent.model = MODELS[1];
  await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'go');
  await fireEvent.press(screen.getByLabelText('Send'));
  await pump();
  await act(() => relay.host.conversation('s-1').playUntil('text_delta'));
  await pump();
  await act(() => relay.host.conversation('s-1').playAll());
  await pump();
  expect(screen.getByLabelText('Model: Claude Opus 4.5. Change it')).toBeTruthy();
});

it('the ring is the context’s share (contextUsage), not the cumulative tokens over the window', async () => {
  await open();
  expect(screen.getByLabelText('Context used: 40%. Session stats')).toBeTruthy();
  expect(screen.getByTestId('context-success')).toBeTruthy();
});

it('without a reported percent, it is the context tokens over the window of the current model', async () => {
  const relay = fakeRelay({ sessions: [SESSION] });
  const agent = relay.host.conversation('s-1').controls;
  agent.models = MODELS;
  agent.model = MODELS[2];
  agent.stats = { ...STATS, contextUsage: { tokens: 398000, contextWindow: null, percent: null } };
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="x" machineName="Desktop" onBack={() => undefined} />);
  await pump();
  expect(screen.getByLabelText('Context used: 40%. Session stats')).toBeTruthy();
});
