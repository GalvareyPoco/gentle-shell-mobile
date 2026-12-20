import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { fakeBack } from '../../shell/testBack';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { SessionsSheet } from '../SessionsSheet';

const HOUR = 3_600_000;

describe('SessionsSheet', () => {
  it('lists the machine’s past conversations and switches scope, search and close', async () => {
    const back = fakeBack();
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    await pump();
    const now = Date.now();
    relay.host.desktop.savedSessions = [
      { id: 'a', name: 'Checkout validation', modified: now - 2 * HOUR, messageCount: 12, firstMessage: 'Validate the form', project: 'shop', current: true },
      { id: 'b', modified: now - 26 * HOUR, messageCount: 1, firstMessage: 'Add retries', project: 'shop', current: false },
      { id: 'c', name: 'Blog draft', modified: now - 3 * 86_400_000, messageCount: 40, firstMessage: 'Write the post', project: 'blog', current: false },
    ];
    const link = new DesktopLink(relay.client, 's1');
    const closed: string[] = [];
    await render(<SessionsSheet link={link} cwd="/home/me/shop" machine="Workstation" top={0} bottom={0} onClose={() => closed.push('closed')} />);
    await pump();
    expect(screen.getByText('Sessions')).toBeTruthy();
    expect(screen.getByText('/home/me/shop · Workstation')).toBeTruthy();
    expect(screen.getByPlaceholderText('Search by name, first message or path')).toBeTruthy();
    expect(screen.getByText('THIS PROJECT')).toBeTruthy();
    expect(screen.getByText('Checkout validation')).toBeTruthy();
    expect(screen.getByText('current')).toBeTruthy();
    expect(screen.getByText('12 msgs · 2h ago')).toBeTruthy();
    expect(screen.getByText('Add retries')).toBeTruthy();
    expect(screen.queryByText('Blog draft')).toBeNull();
    expect(screen.getByRole('button', { name: 'New session' })).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'All' })));
    await pump();
    expect(screen.getByText('Every project')).toBeTruthy();
    expect(screen.getByText('ALL PROJECTS')).toBeTruthy();
    expect(screen.getByText('Blog draft')).toBeTruthy();
    expect(screen.getByText('blog · Write the post')).toBeTruthy();

    await act(async () => fireEvent.changeText(screen.getByPlaceholderText('Search by name, first message or path'), 'zzz'));
    expect(screen.getByText('No sessions match.')).toBeTruthy();

    await act(async () => expect(back.press()).toBe(true));
    expect(closed).toEqual(['closed']);
    back.restore();
    link.stop();
    relay.client.close();
  });

  it('closing the screen while New session waits for the session sends nothing, then or later', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    await pump();
    // The link outlives the screen: only the screen's own cancel stops the write.
    const link = new DesktopLink(relay.client, 's1');
    const view = await render(<SessionsSheet link={link} cwd="/home/me/shop" machine="Workstation" top={0} bottom={0} onClose={() => undefined} />);
    await pump();
    // The session is reconnecting: the write waits.
    const status = (s: string) => (link.conversation as unknown as { update(patch: object): void }).update({ status: s });
    await act(async () => status('reconnecting'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'New session' })));
    await act(async () => view.unmount());
    await act(async () => status('live'));
    await pump();
    expect(relay.commands().filter((c) => c.type === 'new_session')).toEqual([]);
    link.stop();
    relay.client.close();
  });
});
