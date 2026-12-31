import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { USAGE_TEXT } from '../../controls/stats';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { colors } from '../../theme';
import { UsageSheet } from '../UsageSheet';

describe('UsageSheet', () => {
  it('shows the subscriptions, refreshes, then the local stats by range and metric', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
    await pump();
    const link = new DesktopLink(relay.client, 's1');
    const closed: string[] = [];
    await render(<UsageSheet link={link} top={0} bottom={0} onClose={() => closed.push('x')} />);
    await pump();
    const desktop = () => relay.sent('desktop').map((m) => JSON.parse(String(m.payload)) as { method: string; params: Record<string, unknown> });

    expect(screen.getByText('Usage')).toBeTruthy();
    expect(screen.getByText('Subscription windows of signed-in providers')).toBeTruthy();
    expect(screen.getByText('SUBSCRIPTIONS')).toBeTruthy();
    const card = screen.getByLabelText('Anthropic · Claude usage');
    expect(within(card).getByText('in use')).toBeTruthy();
    expect(within(card).getByText('Max 5x')).toBeTruthy();
    expect(within(card).getByText('5-hour')).toBeTruthy();
    expect(within(card).getByText('42%')).toBeTruthy();
    expect(screen.getByText('1 provider')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Refresh' })));
    await pump();
    expect(desktop().map((d) => d.method)).toContain('refresh_subscription_usage');

    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Local stats' })));
    await pump();
    const stats = desktop().filter((d) => d.method === 'get_usage_stats');
    expect(stats[stats.length - 1].params).toEqual({ range: 'all', scope: 'all' });
    expect(screen.getByText('Token and cost totals from local sessions')).toBeTruthy();
    expect(screen.getByText('From Gentle Shell')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'All time', selected: true })).toBeTruthy();
    for (const tile of ['TOKENS', 'COST', 'SESSIONS', 'ACTIVE DAYS']) expect(screen.getAllByText(tile).length).toBeGreaterThan(0);
    expect(screen.getByText('LAST 30 DAYS')).toBeTruthy();
    expect(screen.getByText(/^peak /)).toBeTruthy();
    expect(screen.getByText('MODELS')).toBeTruthy();
    expect(screen.getByText('PROVIDERS')).toBeTruthy();
    expect(screen.getByText('claude-sonnet-4-5')).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Cost' })));
    expect(screen.getByText(/^peak \$/)).toBeTruthy();

    await act(async () => fireEvent.press(screen.getByRole('tab', { name: '7 days' })));
    await pump();
    const again = desktop().filter((d) => d.method === 'get_usage_stats');
    expect(again[again.length - 1].params).toEqual({ range: '7d', scope: 'all' });
    expect(screen.getByText('LAST 7 DAYS')).toBeTruthy();
    link.stop();
    relay.client.close();
  });

  it('a read that really failed is still an error, with its title', async () => {
    const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }], desktop: { refuse: ['get_subscription_usage'] } });
    await pump();
    const link = new DesktopLink(relay.client, 's1');
    await render(<UsageSheet link={link} top={0} bottom={0} onClose={() => undefined} />);
    await pump();
    expect(screen.getByText(USAGE_TEXT.errorRead.toUpperCase())).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText(/get_subscription_usage is not supported here/).props.style).color).toBe(colors.danger);
    link.stop();
    relay.client.close();
  });
});
