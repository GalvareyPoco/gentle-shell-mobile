import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { AgentsDock } from '../AgentsDock';

describe('AgentsDock', () => {
  it('lists the helpers, opens one’s activity and stops an active one', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    await pump();
    const link = new DesktopLink(relay.client, 's1');
    await render(<AgentsDock link={link} />);
    await pump();
    expect(screen.getByText('Agents')).toBeTruthy();
    expect(screen.getByText('2 active · 1 done · $0.3520')).toBeTruthy();
    expect(screen.getByLabelText('Agents working')).toBeTruthy();
    expect(screen.getByText('scout')).toBeTruthy();
    expect(screen.getByText('claude-haiku-4-5 · low')).toBeTruthy();
    expect(screen.getByText('34k · $0.0420')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'scout' })));
    await pump();
    const asked = relay.sent('desktop').map((m) => JSON.parse(String(m.payload))).filter((p) => p.method === 'get_subagent_thread');
    expect(asked[0].params).toEqual({ id: 'sa-1' });
    expect(screen.getByText('Looking at the checkout form')).toBeTruthy();
    expect(screen.getByText('running')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Stop' })));
    await pump();
    expect(relay.host.desktop.agents.find((a) => a.id === 'sa-1')?.status).toBe('cancelled');

    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back to agents' })));
    await pump();
    expect(screen.getByText('reviewer')).toBeTruthy();
    link.stop();
    relay.client.close();
  });

  it('says so when the session has no helpers', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    relay.host.desktop.agents = [];
    await pump();
    const link = new DesktopLink(relay.client, 's1');
    await render(<AgentsDock link={link} />);
    await pump();
    expect(screen.getByText('No subagents yet. When el Gentleman delegates work, helpers appear here live.')).toBeTruthy();
    link.stop();
    relay.client.close();
  });
});
