import { render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { statsSummary } from '../../controls/stats';
import type { StatsEntry, StatsReader } from '../../controls/statsReader';
import { colors } from '../../theme';
import { UsageView } from '../UsageView';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const reader = { load: async () => undefined, loadStats: async () => undefined } as unknown as StatsReader;

function entry(): StatsEntry {
  return {
    loading: false,
    error: '',
    usage: [],
    range: '30d',
    statsLoading: false,
    statsError: '',
    stats: statsSummary(
      {
        totals: { sessions: 3, messages: 4, inputTokens: 1310, outputTokens: 155, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1465, cost: 1.76 },
        byModel: [{ model: 'claude-sonnet-4-5', messages: 4, tokens: 1465, cost: 1.76, share: 1 }],
        byProvider: [{ provider: 'anthropic', messages: 4, tokens: 1465, cost: 1.76, share: 1 }],
        byDay: [],
        byProject: [
          { name: '/home/me/shop', sessions: 2, messages: 3, tokens: 1000, cost: 1 },
          { name: 'scratch', sessions: 1, messages: 1, tokens: 465, cost: 0.76 },
        ],
      },
      '30d',
      NOW,
    ),
  };
}

const style = (el: { props: Record<string, unknown> }) => StyleSheet.flatten(el.props.style as never) as { width?: number; color?: string; padding?: number; paddingHorizontal?: number };

describe('Usage Local stats layout (view/stats.rs)', () => {
  it('sizes the number columns as the desktop does, scaled for a phone', async () => {
    await render(<UsageView reader={reader} entry={entry()} tab="stats" />);
    // Models and Providers: Messages, Tokens, Cost, Share at 64, 64, 72, 44 rem-px × 0.8.
    const widths = (table: string, labels: string[]) => labels.map((l) => style(within(screen.getByLabelText(table)).getByText(l)).width);
    expect(widths('Models', ['Messages', 'Tokens', 'Cost', 'Share'])).toEqual([51, 51, 58, 35]);
    expect(widths('Providers', ['Messages', 'Tokens', 'Cost', 'Share'])).toEqual([51, 51, 58, 35]);
    // Projects: Sessions, Messages, Tokens, Cost at 60, 64, 64, 72 × 0.8.
    expect(widths('Projects', ['Sessions', 'Messages', 'Tokens', 'Cost'])).toEqual([48, 51, 51, 58]);
    // A row's numbers sit in the same widths as their header.
    expect(style(within(screen.getByLabelText('Models')).getByText('100%')).width).toBe(35);
    expect(style(within(screen.getByLabelText('Projects')).getByText('2')).width).toBe(48);
  });

  it('pads a table card 12 and its rows 8, as table() and table_row() do', async () => {
    await render(<UsageView reader={reader} entry={entry()} tab="stats" />);
    const card = screen.getByLabelText('Models');
    expect(style(card).padding).toBe(12);
    expect(style(screen.getByTestId('usage-row-model-0')).paddingHorizontal).toBe(8);
  });

  it('draws a project as its folder’s path, faint, then its name', async () => {
    await render(<UsageView reader={reader} entry={entry()} tab="stats" />);
    expect(style(screen.getByText('/home/me/')).color).toBe(colors.faint);
    expect(style(screen.getByText('shop')).color).toBe(colors.fg);
    // A name that is no absolute path stays whole.
    expect(style(screen.getByText('scratch')).color).toBe(colors.fg);
    expect(screen.getByLabelText('/home/me/shop')).toBeTruthy();
  });
});
