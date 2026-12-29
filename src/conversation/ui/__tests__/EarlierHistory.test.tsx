import { act, render, screen } from '@testing-library/react-native';

import { fakeRelay, pump } from '../../../testing/relayHarness';
import { userMessage } from '../../../testing/conversation/testFixtures';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

it('scrolling up past a compaction reaches the first message, saying where it was compacted', async () => {
  const relay = fakeRelay({ sessions: [{ id: 's-1', title: 'T', cwd: '/r', state: 'idle', since: 1 }] });
  const conversation = relay.host.conversation('s-1');
  conversation.earlier.push(...Array.from({ length: 60 }, (_, i) => userMessage(`old ${i}`)));
  conversation.messages.push({ role: 'compactionSummary', summary: 'x', tokensBefore: 200_000, timestamp: 1 }, userMessage('kept'));
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="T" machineName="Box" onBack={() => undefined} />);
  await pump();
  const keys = () => (screen.getByTestId('transcript').props.data as { key: string }[]).map((row) => row.key);
  expect(screen.getByText('Context compacted from 200k')).toBeTruthy();
  const first = keys();
  for (let i = 0; i < 4; i++) {
    await act(async () => screen.getByTestId('transcript').props.onEndReached?.({ distanceFromEnd: 0 }));
    await pump();
  }
  expect(keys()).toHaveLength(62);
  expect(keys().slice(0, 2)).toEqual(first.slice(0, 2));
  expect(screen.getByTestId('transcript').props.onEndReached).toBeUndefined();
  expect(relay.commands().filter((c) => c.type === 'get_earlier_history').map((c) => c.before)).toEqual(['e60', 'e10']);
});
