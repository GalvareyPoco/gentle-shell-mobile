import { agentFigures, agentTally, formatTokens, parseAgents, parseThread } from '../../controls/controls';

describe('agentTally', () => {
  it('counts active and done, and the cost of those that carry one', () => {
    const agents = parseAgents({
      agents: [
        { id: 'a', agent: 'scout', status: 'running', usage: { total: 34000, cost: 0.042 } },
        { id: 'b', agent: 'reviewer', status: 'completed', usage: { total: 120000, cost: 0.31 } },
        { id: 'c', agent: 'planner', status: 'waiting', usage: {} },
      ],
    });
    expect(agents.map((a) => [a.tokens, a.cost])).toEqual([
      [34000, 0.042],
      [120000, 0.31],
      [null, null],
    ]);
    expect(agentTally(agents)).toBe('2 active · 1 done · $0.3520');
    expect(agentTally(parseAgents({ agents: [{ id: 'x', agent: 'a', status: 'failed', usage: {} }] }))).toBe('0 active · 1 done');
  });
});

describe('figures', () => {
  it('formats tokens as the transcript does', () => {
    expect(formatTokens(999)).toBe('999');
    expect(formatTokens(34000)).toBe('34k');
    expect(formatTokens(34500)).toBe('34.5k');
    expect(formatTokens(1_200_000)).toBe('1.2M');
  });

  it('joins what the helper carries: tokens · cost · time', () => {
    expect(agentFigures(34000, 0.27, '25.0s')).toBe('34k · $0.2700 · 25.0s');
    expect(agentFigures(null, 0.27, null)).toBe('$0.2700');
    expect(agentFigures(null, null, null)).toBe('');
  });
});

describe('parseThread', () => {
  it('reads the bounded window of items by kind', () => {
    const thread = parseThread({
      id: 'sa-1',
      version: 4,
      dropped: 2,
      truncated: false,
      items: [
        { kind: 'text', text: 'Looking at the form' },
        { kind: 'thinking', text: 'Maybe the regex' },
        { kind: 'tool', name: 'grep', args: '{"pattern":"email"}', running: false, isError: false, output: 'form.ts:12' },
        { kind: 'note', text: 'retrying (2/3)' },
        { kind: 'other' },
      ],
    });
    expect(thread).toEqual({
      version: 4,
      dropped: 2,
      truncated: false,
      items: [
        { kind: 'text', text: 'Looking at the form' },
        { kind: 'thinking', text: 'Maybe the regex' },
        { kind: 'tool', name: 'grep', args: '{"pattern":"email"}', running: false, isError: false, output: 'form.ts:12' },
        { kind: 'note', text: 'retrying (2/3)' },
      ],
    });
  });
});
