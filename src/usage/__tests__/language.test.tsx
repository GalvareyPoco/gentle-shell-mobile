import { act, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { statsSummary, subscriptionCards } from '../../controls/stats';
import type { StatsEntry, StatsReader } from '../../controls/statsReader';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { colors } from '../../theme';
import { UsageView } from '../UsageView';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

/** A reader that never loads: the entry is already there. */
const reader = { load: async () => undefined, loadStats: async () => undefined } as unknown as StatsReader;

afterEach(() => resetLanguageForTest());

function entry(): StatsEntry {
  return {
    loading: false,
    error: '',
    usage: subscriptionCards({ providers: [{ provider: 'openai-codex', status: 'pending', limits: [] }] }, null, NOW),
    range: '30d',
    statsLoading: false,
    statsError: '',
    stats: statsSummary(
      {
        totals: { sessions: 3, messages: 4, inputTokens: 1310, outputTokens: 155, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: 1465, cost: 1.76 },
        byModel: [],
        byDay: [],
        byProject: [],
      },
      '30d',
      NOW,
    ),
  };
}

const tileColor = (value: string) => StyleSheet.flatten(screen.getByText(value).props.style).color;

describe('Usage after a live language switch', () => {
  it('keeps the pending card’s spinner when its data was read in English', async () => {
    const data = entry();
    expect(data.usage![0].status?.label).toBe('pending');
    await render(<UsageView reader={reader} entry={data} tab="subscription" />);
    expect(screen.getByTestId('usage-card-pending')).toBeTruthy();

    await act(async () => setLanguageForTest('es'));
    // The cached card still says "pending"; the spinner follows its status.
    expect(screen.getByText('pending')).toBeTruthy();
    expect(screen.getByTestId('usage-card-pending')).toBeTruthy();
  });

  it('keeps the Cost tile’s colour when its data was read in English', async () => {
    const data = entry();
    expect(data.stats!.tiles[1]).toEqual({ id: 'cost', label: 'Cost', value: '$1.76' });
    await render(<UsageView reader={reader} entry={data} tab="stats" />);
    expect(tileColor('$1.76')).toBe(colors.champagne);
    expect(tileColor('3')).toBe(colors.fg);

    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('COST')).toBeTruthy();
    expect(tileColor('$1.76')).toBe(colors.champagne);
    expect(tileColor('3')).toBe(colors.fg);
  });

  it('marks the tiles and cards read in Spanish the same way', async () => {
    setLanguageForTest('es');
    const data = entry();
    expect(data.stats!.tiles[1].label).toBe('Costo');
    await render(<UsageView reader={reader} entry={data} tab="stats" />);
    expect(tileColor('$1.76')).toBe(colors.champagne);
    await screen.unmount();
    await render(<UsageView reader={reader} entry={data} tab="subscription" />);
    expect(screen.getByText('pendiente')).toBeTruthy();
    expect(screen.getByTestId('usage-card-pending')).toBeTruthy();

    await act(async () => setLanguageForTest('en'));
    expect(screen.getByTestId('usage-card-pending')).toBeTruthy();
  });

  it('goes by the id, whatever words the label holds', async () => {
    const data = entry();
    const [card] = data.usage!;
    // A pending card whose label reads like another status, and a stale card labelled "pending".
    const usage = [
      { ...card, id: 'a', title: 'A', status: { ...card.status!, label: 'error' } },
      { ...card, id: 'b', title: 'B', status: { id: 'stale' as const, label: 'pending', tone: 'warning' as const } },
    ];
    await render(<UsageView reader={reader} entry={{ ...data, usage }} tab="subscription" />);
    expect(screen.getAllByTestId('usage-card-pending')).toHaveLength(1);
    expect(within(screen.getByLabelText('A usage')).getByTestId('usage-card-pending')).toBeTruthy();
    await screen.unmount();

    // The Tokens tile labelled "Cost" is not coloured; the Cost tile labelled "Tokens" is.
    const tiles = [
      { id: 'tokens' as const, label: 'Cost', value: '111' },
      { id: 'cost' as const, label: 'Tokens', value: '222' },
    ];
    await render(<UsageView reader={reader} entry={{ ...data, stats: { ...data.stats!, tiles } }} tab="stats" />);
    expect(tileColor('111')).toBe(colors.fg);
    expect(tileColor('222')).toBe(colors.champagne);
  });
});
