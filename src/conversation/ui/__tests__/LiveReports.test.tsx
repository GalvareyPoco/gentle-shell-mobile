import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import * as liveActivity from '../../../liveActivity';
import { keepPendingAnswer, takePendingAnswer } from '../../../notifications/answers';
import { asksNow } from '../../../notifications/live/asks';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

afterEach(() => {
  void takePendingAnswer('m1', 's-1');
  jest.clearAllMocks();
});

async function askConfirm() {
  const relay = fakeRelay({ sessions: [SESSION] });
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" machineId="m1" tabKey="m1/s-1" onBack={() => undefined} />);
  await pump();
  await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'Please confirm before you run it');
  await fireEvent.press(screen.getByLabelText('Send'));
  await pump();
  await act(() => relay.host.conversation('s-1').playUntil('extension_ui_request'));
  await pump();
  return relay;
}

describe('the conversation and the Live Activities', () => {
  it('the live module has the confirm while it is open, by its id, and nothing once answered', async () => {
    expect(liveActivity).not.toHaveProperty('reportLiveAsk');
    await askConfirm();
    expect(asksNow().get('m1/s-1')).toEqual({ questionId: expect.any(String), kind: 'confirm' });
    await fireEvent.press(within(screen.getByLabelText('Question from the agent')).getByLabelText('Yes'));
    await pump();
    expect(asksNow().has('m1/s-1')).toBe(false);
  });

  it('a live update’s Approve shows preselected on its question and is sent only when pressed', async () => {
    keepPendingAnswer('m1', 's-1', { questionId: 'q-1', confirmed: true });
    const relay = await askConfirm();
    const dialog = screen.getByLabelText('Question from the agent');
    expect(within(dialog).getByLabelText('Yes').props.accessibilityState).toMatchObject({ selected: true });
    expect(relay.sent('answer')).toEqual([]);
    await fireEvent.press(within(dialog).getByLabelText('Yes'));
    await pump();
    expect(relay.sent('answer')).toEqual([{ type: 'answer', session: 's-1', id: 'q-1', confirmed: true }]);
  });
});
