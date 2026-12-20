import { barTone, dayKey, formatStatsCost, humanizeProvider, providerTitle, shortDate, statsSummary, subscriptionCards, updatedLine } from '../../controls/stats';
import { colors } from '../../theme';

const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);

describe('subscription cards', () => {
  it('titles providers as the desktop does', () => {
    expect(providerTitle('openai-codex')).toBe('ChatGPT · Codex');
    expect(providerTitle('anthropic')).toBe('Anthropic · Claude');
    expect(providerTitle('claude-bridge')).toBe('Claude Code · bridge');
    expect(providerTitle('nan')).toBe('NaN Cloud');
    expect(providerTitle('opencode-go')).toBe('OpenCode Go');
    expect(humanizeProvider('deepseek')).toBe('DeepSeek');
  });

  it('maps each status to its card, the session’s provider first and marked in use', () => {
    const cards = subscriptionCards(
      {
        providers: [
          { provider: 'openai-codex', status: 'pending', limits: [] },
          { provider: 'anthropic', status: 'ok', plan: 'Max 5x', fetchedAt: NOW - 3 * 60_000, limits: [{ name: 'Claude', limitReached: true, windows: [{ label: '5-hour', usedPercent: 96.4, resetAt: NOW + 30 * 60_000 }, { label: '', usedPercent: 10, resetAt: null }] }] },
          { provider: 'nan', status: 'unavailable', refresh: 'unsupported', limits: [] },
          { provider: 'xai', status: 'failed', limits: [] },
          { provider: 'openai', status: 'stale', limits: [] },
          { provider: 'zai', status: 'ok', limits: [] },
        ],
      },
      'claude',
      NOW,
    );
    expect(cards.map((c) => [c.title, c.inUse])).toEqual([
      ['Anthropic · Claude', true],
      ['ChatGPT · Codex', false],
      ['NaN Cloud', false],
      ['xAI', false],
      ['OpenAI · ChatGPT', false],
      ['Zai', false],
    ]);
    const claude = cards[0];
    expect(claude.plan).toBe('Max 5x');
    expect(claude.status).toBeNull();
    expect(claude.updated).toBe('updated 3m ago');
    expect(claude.limits[0]).toEqual({
      name: 'Claude',
      reached: true,
      windows: [
        { label: '5-hour', percent: 96.4, text: '96%', reset: 'resets in 30m' },
        { label: 'period', percent: 10, text: '10%', reset: '' },
      ],
    });
    expect(cards[1]).toMatchObject({ status: { id: 'pending', label: 'pending', tone: 'info' }, note: 'Fetching usage…', updated: null });
    expect(cards[2]).toMatchObject({ status: { id: 'unavailable', label: 'unavailable', tone: 'muted' }, refresh: 'refresh unsupported', note: 'No subscription usage is available for this provider.' });
    expect(cards[3]).toMatchObject({ status: { id: 'error', label: 'error', tone: 'danger' }, note: 'Usage could not be read for this provider.' });
    expect(cards[4]).toMatchObject({ status: { id: 'stale', label: 'stale', tone: 'warning' }, note: 'No subscription usage reported yet.' });
    expect(cards[5]).toMatchObject({ status: null, note: 'This provider reported no rate-limit windows for this plan.' });
  });

  it('colors a meter by how much is spent and says how fresh it is', () => {
    expect(barTone(96)).toBe(colors.danger);
    expect(barTone(85)).toBe(colors.warning);
    expect(barTone(50)).toBe(colors.accent);
    expect(barTone(10)).toBe(colors.success);
    expect(updatedLine(NOW - 20_000, NOW)).toBe('updated just now');
    expect(updatedLine(NOW - 125 * 60_000, NOW)).toBe('updated 125m ago');
  });
});

describe('local stats', () => {
  const today = dayKey(NOW);
  const twoDaysAgo = dayKey(NOW - 2 * 86_400_000);
  const data = {
    range: '30d',
    scope: 'all',
    totals: { sessions: 3, messages: 4, inputTokens: 1310, outputTokens: 155, cacheReadTokens: 1000, cacheWriteTokens: 200, totalTokens: 2665, cost: 1.76 },
    byModel: [
      { model: 'claude-opus-5-5', messages: 2, tokens: 1365, cost: 0.51, share: 0.512 },
      { model: 'gpt-5.5', messages: 2, tokens: 1300, cost: 1.25, share: 0.488 },
    ],
    byDay: [
      { day: twoDaysAgo, tokens: 1300, cost: 1.25 },
      { day: today, tokens: 1365, cost: 0.51 },
    ],
    byProvider: [{ provider: 'anthropic', messages: 4, tokens: 2665, cost: 1.76, share: 1 }],
    byProject: [{ name: 'alpha', sessions: 2, messages: 3, tokens: 2365, cost: 1.51 }],
    truncated: { byModel: true, byDay: false, byProvider: false, byProject: false },
  };

  it('reads the totals, tiles and tables', () => {
    const s = statsSummary(data, '30d', NOW);
    expect(s.tiles).toEqual([
      { id: 'tokens', label: 'Tokens', value: '2.7k' },
      { id: 'cost', label: 'Cost', value: '$1.76' },
      { id: 'sessions', label: 'Sessions', value: '3' },
      { id: 'messages', label: 'Messages', value: '4' },
      { id: 'active_days', label: 'Active days', value: '2' },
    ]);
    expect(s.details).toEqual([
      { label: 'input', value: '1.3k' },
      { label: 'output', value: '155' },
      { label: 'cache read', value: '1k' },
      { label: 'cache write', value: '200' },
    ]);
    expect(s.models).toEqual([
      { name: 'claude-opus-5-5', messages: '2', tokens: '1.4k', cost: '$0.51', share: '51%' },
      { name: 'gpt-5.5', messages: '2', tokens: '1.3k', cost: '$1.25', share: '49%' },
    ]);
    expect(s.providers).toEqual([{ name: 'anthropic', messages: '4', tokens: '2.7k', cost: '$1.76', share: '100%' }]);
    expect(s.projects).toEqual([{ name: 'alpha', sessions: '2', messages: '3', tokens: '2.4k', cost: '$1.51' }]);
    expect(s.notes).toEqual(['Only the 50 largest models are listed; the totals count every model.']);
  });

  it('charts 30 days (7 for a week) ending today, with cost only when every day carries it', () => {
    const s = statsSummary(data, '30d', NOW);
    expect(s.days).toHaveLength(30);
    expect(s.days[29]).toEqual({ day: today, tokens: 1365, cost: 0.51 });
    expect(s.days[27]).toEqual({ day: twoDaysAgo, tokens: 1300, cost: 1.25 });
    expect(s.dayCost).toBe(true);
    expect(statsSummary(data, '7d', NOW).days).toHaveLength(7);
    const old = statsSummary({ ...data, byDay: [{ day: today, tokens: 5 }], byProvider: undefined }, 'all', NOW);
    expect(old.dayCost).toBe(false);
    expect(old.providers).toBeNull();
  });

  it('formats the stats’ cost and dates as the desktop', () => {
    expect(formatStatsCost(0)).toBe('$0');
    expect(formatStatsCost(0.004)).toBe('$0.0040');
    expect(formatStatsCost(1.756)).toBe('$1.76');
    expect(shortDate('2026-12-03')).toBe('Dec 3');
  });
});
