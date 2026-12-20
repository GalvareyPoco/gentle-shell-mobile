import { render, screen } from '@testing-library/react-native';

import { composerBar, statusIcons } from '../chips';
import { ContextRing } from '../ComposerControls';
import type { ControlsState, SessionStats } from '../controls';

const stats = (percent: number | null, cost: number | null): SessionStats => ({
  percent,
  tokens: null,
  contextWindow: null,
  input: null,
  output: null,
  cacheRead: null,
  cacheWrite: null,
  cost,
  messages: null,
  toolCalls: null,
  totalTokens: null,
  userMessages: null,
  assistantMessages: null,
  toolResults: null,
});

const base: ControlsState = {
  model: null,
  thinking: null,
  modelRefused: false,
  effortRefused: false,
  autoCompaction: null,
  stats: { status: 'unknown' },
  agents: { status: 'unknown' },
  jobs: { status: 'unknown' },
  changes: { status: 'unknown' },
  profiles: { status: 'unknown' },
  profile: null,
  commands: null,
  permission: { status: 'unknown' },
  review: { status: 'unknown' },
  reviewConfirm: null,
  reviewChanging: false,
  reviewError: null,
};
const agent = { model: { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic' }, thinkingLevel: 'medium' };

describe('the composer card’s row (composer.rs 776-812)', () => {
  it('names the model and the effort with its lightbulb', () => {
    const bar = composerBar(base, agent);
    expect(bar.model).toMatchObject({ name: 'Claude Sonnet 4.5', provider: 'anthropic' });
    expect(bar.effort).toMatchObject({ level: 'medium', glyph: 'lightbulb' });
    expect(composerBar({ ...base, thinking: 'high' }, agent).effort?.glyph).toBe('atom');
    // A refused list hides nothing: the desktop keeps the chips.
    expect(composerBar({ ...base, modelRefused: true, effortRefused: true }, agent)).toMatchObject({ model: { name: 'Claude Sonnet 4.5' }, effort: { level: 'medium' } });
  });

  it('tones the context ring success at 69 %, warning at 70 %, danger at 90 %', async () => {
    const tone = (p: number) => composerBar({ ...base, stats: { status: 'ok', data: stats(p, 0) } }, agent).context!.tone;
    expect(tone(69)).toBe('success');
    expect(tone(70)).toBe('warning');
    expect(tone(89.9)).toBe('warning');
    expect(tone(90)).toBe('danger');
    for (const p of [69, 70, 90]) {
      const bar = composerBar({ ...base, stats: { status: 'ok', data: stats(p, 0) } }, agent);
      const view = await render(<ContextRing context={bar.context!} onPress={() => undefined} />);
      expect(screen.getByLabelText(`Context used: ${p}%. Session stats`)).toBeTruthy();
      expect(screen.getByTestId(`context-${{ 69: 'success', 70: 'warning', 90: 'danger' }[p]}`)).toBeTruthy();
      expect(screen.getByTestId('context-arc').props.stroke).toBeDefined();
      await view.unmount();
    }
  });

  it('writes the cost as $0.55 and shows none until the session spent something', () => {
    expect(composerBar({ ...base, stats: { status: 'ok', data: stats(10, 0.5512) } }, agent).cost).toBe('$0.55');
    expect(composerBar({ ...base, stats: { status: 'ok', data: stats(10, 0) } }, agent).cost).toBeNull();
    expect(composerBar(base, agent).cost).toBeNull();
  });
});

describe('the status row (activity.rs 233-367)', () => {
  it('shows only the controls the session offers, in the desktop’s order', () => {
    expect(statusIcons(base)).toEqual([]);
    const offered: ControlsState = {
      ...base,
      changes: { status: 'ok', data: { roots: [], files: [{ root: 'r', path: 'a', status: 'M', added: 1, deleted: 0 }], truncated: false } },
      jobs: { status: 'ok', data: [{ id: 'j', label: 'dev', status: 'exited', exitCode: 0, startedAt: null, endedAt: null }] },
      agents: { status: 'refused' },
    };
    expect(statusIcons(offered).map((i) => [i.kind, i.text, i.textTone])).toEqual([
      ['changes', '1', 'warning'],
      ['jobs', '0', 'muted'],
    ]);
    // A clean tree has no changes button.
    expect(statusIcons({ ...offered, changes: { status: 'ok', data: { roots: [], files: [], truncated: false } } }).map((i) => i.kind)).toEqual(['jobs']);
  });
});

describe('the review and permission icons (activity.rs 358-364)', () => {
  it('come last, the review switch then the mode, each its icon alone in the desktop’s color', () => {
    const review = { effective: 'disabled', source: 'clone', scopes: { global: 'unset', clone: 'disabled' } } as const;
    const icons = statusIcons({
      ...base,
      changes: { status: 'ok', data: { roots: [], files: [{ root: 'r', path: 'a', status: 'M', added: 1, deleted: 0 }], truncated: false } },
      review: { status: 'ok', data: review },
      permission: { status: 'ok', data: { mode: 'super-yolo', defaultMode: 'super-yolo' } },
    });
    expect(icons.map((i) => [i.kind, i.glyph, i.tone, i.text, i.label])).toEqual([
      ['changes', 'diff', 'faint', '1', 'Review changes · 1 file'],
      ['review', 'eye-off', 'warning', '', 'Review off (receipt-driven development)'],
      ['permission', 'flame', 'danger', '', 'Permission mode: Super YOLO'],
    ]);
    const tones = (['normal', 'auto', 'yolo', 'super-yolo'] as const).map(
      (mode) => statusIcons({ ...base, permission: { status: 'ok', data: { mode, defaultMode: mode } } })[0],
    );
    // Normal quiet (faint), Auto info, YOLO warning, Super YOLO danger.
    expect(tones.map((i) => [i.glyph, i.tone])).toEqual([
      ['shield', 'faint'],
      ['sparkles', 'info'],
      ['zap', 'warning'],
      ['flame', 'danger'],
    ]);
    // A live mode that differs from the default says when it switches.
    expect(statusIcons({ ...base, permission: { status: 'ok', data: { mode: 'normal', defaultMode: 'yolo' } } })[0].label).toBe(
      'Normal → YOLO · switches to YOLO when the current turn ends',
    );
  });
});
