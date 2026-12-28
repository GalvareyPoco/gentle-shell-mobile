import { activityOf, inferPhase } from './activity';
import { clock, contextTone, costText, foldMessage, formatDuration, languageLabel, oneLine, providerTone } from './display';
import type { Item } from './types';

const lines = (n: number, end = '\n') => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join(end);

describe('a message you sent folds after 8 lines (view.rs BubbleText, USER_LINES 8, USER_SLACK 2)', () => {
  it('does not fold when that would hide only two lines, nor for trailing blank lines', () => {
    expect(foldMessage(lines(10))).toBeNull();
    expect(foldMessage(`${lines(10)}\n\n\n\n`)).toBeNull();
  });

  it('folds to the first eight lines and counts the rest', () => {
    const folded = foldMessage(lines(11, '\r\n'));
    expect(folded).toEqual({ head: lines(8), hidden: 3 });
  });

  it('a blank line last before the fold is hidden with the rest', () => {
    const text = `intro\n${lines(6)}\n\n${lines(4)}`;
    const folded = foldMessage(text)!;
    expect(folded.head.endsWith('line 6')).toBe(true);
    expect(folded.hidden).toBe(5);
  });
});

describe('composer figures', () => {
  it('context color: success under 70 %, warning from 70 %, danger from 90 % (composer.rs 130-135)', () => {
    expect(contextTone(69)).toBe('success');
    expect(contextTone(69.9)).toBe('success');
    expect(contextTone(70)).toBe('warning');
    expect(contextTone(89)).toBe('warning');
    expect(contextTone(90)).toBe('danger');
    expect(contextTone(null)).toBe('success');
  });

  it('cost: a dollar sign and two decimals; nothing at 0 (activity.rs 951-965)', () => {
    expect(costText(0.5512)).toBe('$0.55');
    expect(costText(3.42)).toBe('$3.42');
    expect(costText(12)).toBe('$12.00');
    expect(costText(0)).toBeNull();
    expect(costText(null)).toBeNull();
  });

  it('durations and clocks as the desktop writes them', () => {
    expect(formatDuration(840)).toBe('0.8s');
    expect(formatDuration(12_400)).toBe('12.4s');
    expect(formatDuration(63_000)).toBe('1m3s');
    expect(clock(12_900)).toBe('12s');
    expect(clock(123_000)).toBe('2m 3s');
  });

  it('a provider keeps its dot color; a language its capital', () => {
    expect(providerTone('anthropic')).toBe(providerTone('anthropic'));
    expect(providerTone('anthropic')).toBeGreaterThanOrEqual(0);
    expect(providerTone('anthropic')).toBeLessThan(5);
    expect(providerTone('a')).toBe(2);
    expect(providerTone('ab')).toBe(0);
    expect(languageLabel('ts')).toBe('Ts');
    expect(languageLabel('rust')).toBe('Rust');
    expect(oneLine('one\n  two\tthree ')).toBe('one two three');
  });
});

describe('the activity line (activity.rs, gentle_state.rs infer_phase)', () => {
  it('infers the phase from the tool', () => {
    expect(inferPhase('read', {})).toBe('exploring');
    expect(inferPhase('todo', {})).toBe('planning');
    expect(inferPhase('edit', { path: 'src/a.ts' })).toBe('implementing');
    expect(inferPhase('edit', { path: 'odd/tasks/x.md' })).toBe('planning');
    expect(inferPhase('bash', { command: 'pnpm test' })).toBe('checking');
    expect(inferPhase('bash', { command: 'git status && ls -la' })).toBe('exploring');
    expect(inferPhase('bash', { command: 'rm -rf build' })).toBeNull();
    expect(inferPhase('subagent_run', { agent: 'gentle-ai-worker' })).toBe('implementing');
  });

  it("names the turn's phase and the running tool", () => {
    const items: Item[] = [
      { kind: 'user', key: 'u', text: 'go', images: [] },
      { kind: 'tool', key: 't1', callId: '1', name: 'read', args: { path: 'a.ts' }, status: 'done', output: '', images: [], details: null, durationMs: 5 },
      { kind: 'tool', key: 't2', callId: '2', name: 'bash', args: { command: 'ls -la' }, status: 'running', output: '', images: [], details: null, durationMs: null },
    ];
    expect(activityOf(items)).toEqual({ phase: 'exploring', tool: 'Bash ls -la' });
    expect(activityOf(items.slice(0, 2))).toEqual({ phase: 'exploring', tool: null });
  });

  it('names a running file tool by its whole path, as tools.rs summarize does (activity.rs 60-69)', () => {
    const items: Item[] = [{ kind: 'tool', key: 't', callId: '1', name: 'read', args: { path: 'src/deep/a.ts' }, status: 'running', output: '', images: [], details: null, durationMs: null }];
    expect(activityOf(items).tool).toBe('Read src/deep/a.ts');
  });

  it('leaves out the tool the live title already names, never another one at work', () => {
    const read = (key: string, path: string): Item => ({ kind: 'tool', key, callId: key, name: 'read', args: { path }, status: 'running', output: '', images: [], details: null, durationMs: null });
    const items = [read('1', 'a.ts'), read('2', 'b.ts')];
    expect(activityOf(items, items[1])).toEqual({ phase: 'exploring', tool: null });
    expect(activityOf(items, items[0])).toEqual({ phase: 'exploring', tool: 'Read b.ts' });
  });
});
