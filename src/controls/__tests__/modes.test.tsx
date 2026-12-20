import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import type { FakeHostOptions } from '../../relay/fakeTransport';
import { fakeRelay, pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open(options: FakeHostOptions = {}) {
  const relay = fakeRelay({ sessions: [SESSION], ...options });
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Record<string, unknown> };
      return { method, params };
    });
  return { ...relay, desktop };
}

const status = () => screen.getByLabelText('Session status');

describe('permission mode (permissions.rs)', () => {
  it('shows the mode as its icon in the status row once read, and the picker lists the four modes with their words', async () => {
    const env = await open();
    expect(env.desktop().map((d) => d.method)).toContain('get_permission_mode');
    const chip = within(status()).getByLabelText('Permission mode: Normal');
    await fireEvent.press(chip);
    const sheet = screen.getByLabelText('Permissions sheet');
    for (const [name, words] of [
      ['Normal', 'Asks before risky actions'],
      ['Auto', "A classifier decides with the conversation's context"],
      ['YOLO', 'Ordinary work runs freely; destructive confirmations remain'],
      ['Super YOLO', 'No permission prompts; private paths stay blocked'],
    ]) {
      expect(within(sheet).getByText(name)).toBeTruthy();
      expect(within(sheet).getByText(words)).toBeTruthy();
    }
    expect(within(sheet).getByLabelText('Normal, current')).toBeTruthy();
    expect(within(sheet).getByText('Applies now to this conversation and to new ones.')).toBeTruthy();
  });

  it('a pick sends set_permission_mode with persist, as the desktop does (lifecycle.rs `choose_mode` 332-346), and the icon follows the answer', async () => {
    const env = await open();
    await fireEvent.press(within(status()).getByLabelText('Permission mode: Normal'));
    await fireEvent.press(within(screen.getByLabelText('Permissions sheet')).getByLabelText('YOLO'));
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_permission_mode')).toEqual([{ method: 'set_permission_mode', params: { mode: 'yolo', persist: true } }]);
    expect(screen.queryByLabelText('Permissions sheet')).toBeNull();
    expect(within(status()).getByLabelText('Permission mode: YOLO')).toBeTruthy();
    expect(env.host.desktop.permission).toEqual({ mode: 'yolo', default_mode: 'yolo' });
  });

  it('a refused change keeps the sheet open with the desktop’s words', async () => {
    const env = await open();
    env.host.desktop.permissionFailure = { code: 'internal_error', message: 'the policy file is read-only' };
    await fireEvent.press(within(status()).getByLabelText('Permission mode: Normal'));
    await fireEvent.press(within(screen.getByLabelText('Permissions sheet')).getByLabelText('Auto'));
    await pump();
    expect(screen.getByText('The permission mode change failed (the policy file is read-only).')).toBeTruthy();
    expect(within(status()).getByLabelText('Permission mode: Normal')).toBeTruthy();
  });

  it('is not offered when the session refuses the read', async () => {
    await open({ desktop: { refuse: ['get_permission_mode'] } });
    expect(within(status()).queryByLabelText(/^Permission mode/)).toBeNull();
  });
});

describe('review mode (review.rs)', () => {
  it('shows the switch once read; its card says what decides it and offers each scope’s flip', async () => {
    const env = await open();
    expect(env.desktop().map((d) => d.method)).toContain('get_review_mode');
    await fireEvent.press(within(status()).getByLabelText('Review on (receipt-driven development)'));
    const sheet = screen.getByLabelText('Review mode sheet');
    expect(within(sheet).getByText('On: nothing turned it off.')).toBeTruthy();
    expect(within(sheet).getByText('This repository')).toBeTruthy();
    expect(within(sheet).getByText('All repositories')).toBeTruthy();
    expect(within(sheet).getAllByText('Not set')).toHaveLength(2);
    expect(within(sheet).getByLabelText('This repository: Turn off')).toBeTruthy();
    expect(within(sheet).getByLabelText('All repositories: Turn off')).toBeTruthy(); // `global_target`: only an explicit off turns back on
    expect(within(sheet).getByText('Gentle Shell asks you to confirm before anything changes.')).toBeTruthy();
  });

  it('turning it off asks Gentle Shell’s confirmation, then resends with its token', async () => {
    const env = await open();
    await fireEvent.press(within(status()).getByLabelText('Review on (receipt-driven development)'));
    await fireEvent.press(within(screen.getByLabelText('Review mode sheet')).getByLabelText('This repository: Turn off'));
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_review_mode')).toEqual([{ method: 'set_review_mode', params: { enabled: false, scope: 'clone' } }]);
    // The confirmation, the server's words exactly.
    const confirm = screen.getByLabelText('Review mode confirmation');
    expect(within(confirm).getByText('Turn off review mode here?')).toBeTruthy();
    expect(within(confirm).getByText('Reviews stop for this repository.')).toBeTruthy();
    await fireEvent.press(within(confirm).getByLabelText('Turn off'));
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_review_mode').at(-1)).toEqual({
      method: 'set_review_mode',
      params: { enabled: false, scope: 'clone', confirmationToken: 'review-tok-1' },
    });
    expect(screen.queryByLabelText('Review mode confirmation')).toBeNull();
    expect(within(status()).getByLabelText('Review off (receipt-driven development)')).toBeTruthy();
  });

  it('Cancel sends nothing more', async () => {
    const env = await open();
    await fireEvent.press(within(status()).getByLabelText('Review on (receipt-driven development)'));
    await fireEvent.press(within(screen.getByLabelText('Review mode sheet')).getByLabelText('This repository: Turn off'));
    await pump();
    await fireEvent.press(within(screen.getByLabelText('Review mode confirmation')).getByLabelText('Cancel'));
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_review_mode')).toHaveLength(1);
    expect(within(status()).getByLabelText('Review on (receipt-driven development)')).toBeTruthy();
  });

  it('is not offered when the session refuses the read', async () => {
    await open({ desktop: { refuse: ['get_review_mode'] } });
    expect(within(status()).queryByLabelText(/^Review (on|off|\?)/)).toBeNull();
  });
});
