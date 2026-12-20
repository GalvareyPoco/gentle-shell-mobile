import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import { colors } from '../../theme';
import { effortCopy, effortGeometry, effortName, effortShort } from '../sheets/EffortSheet';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { fakeRelay, pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open() {
  const relay = fakeRelay({ sessions: [SESSION] });
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  return relay;
}

const color = (node: { props: Record<string, unknown> }) => (StyleSheet.flatten(node.props.style as never) as { color?: string }).color;

describe('the effort card (effort.rs)', () => {
  it('says the level’s headline and cost, and draws a slider with a stop and a short label per level', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Effort: medium. Change it'));
    await pump();
    const card = screen.getByLabelText('Effort sheet');
    // The header: the level's icon, EFFORT, and its name in mono.
    expect(within(card).getByText('EFFORT')).toBeTruthy();
    expect(within(card).getByTestId('effort-level').props.children).toBe('medium');
    // effort_copy: the headline in petal, what it costs in muted.
    expect(color(within(card).getByText('Balanced'))).toBe(colors.petal);
    expect(within(card).getByText('Thinks it through without dragging')).toBeTruthy();
    expect(within(card).getByTestId('effort-track')).toBeTruthy();
    // effort_labels: the short names under the stops, the current one in petal.
    expect(within(card).getByText('min')).toBeTruthy();
    expect(color(within(card).getByText('med'))).toBe(colors.petal);
    expect(color(within(card).getByText('high'))).toBe(colors.faint);
  });

  it('a stop sets the level and the card stays, its headline following (effort.rs `set_thinking` 147-175)', async () => {
    const relay = await open();
    await fireEvent.press(screen.getByLabelText('Effort: medium. Change it'));
    await pump();
    await fireEvent.press(within(screen.getByLabelText('Effort sheet')).getByLabelText('high'));
    await pump();
    expect(relay.commands()).toContainEqual({ type: 'set_thinking_level', level: 'high' });
    const card = screen.getByLabelText('Effort sheet');
    expect(within(card).getByText('Deep thinking')).toBeTruthy();
    expect(within(card).getByLabelText('high, current')).toBeTruthy();
    expect(screen.getByLabelText('Effort: high. Change it')).toBeTruthy();
  });

  it('the copy and names follow en.json `session.picker.effort.*`, a level it does not know keeps its id', () => {
    expect(effortCopy('max')).toEqual({ title: 'All in', detail: 'Thinks as long as it takes; slowest and costliest' });
    expect(effortCopy('xhigh')).toEqual({ title: 'Extra deep', detail: 'Long reasoning; consumes usage limits faster' });
    expect(effortCopy('ultra')).toEqual({ title: 'Thinking', detail: 'How long the model reasons before answering' });
    expect(effortShort('minimal')).toBe('min');
    expect(effortShort('medium')).toBe('med');
    expect(effortName('ultra')).toBe('ultra');
  });

  it('the slider’s geometry is the desktop’s: the knob rests inside the track and at max the fill reaches its end', () => {
    const levels = ['off', 'low', 'medium', 'high', 'xhigh', 'max'];
    const track = 286;
    const low = effortGeometry(levels, 'off', track);
    // EFFORT_INSET 3, EFFORT_KNOB 34.
    expect(low.knobLeft).toBe(3);
    expect(low.fill).toBe(40);
    expect(low.stops[0]).toBe(3 + 17);
    const max = effortGeometry(levels, 'max', track);
    expect(max.fill).toBe(track);
    expect(max.knobLeft).toBe(track - 3 - 34);
    expect(max.stops.at(-1)).toBe(track - 3 - 17);
    // An unknown level sits at the start.
    expect(effortGeometry(levels, 'ultra', track).fraction).toBe(0);
  });
});

describe('the model picker (model_picker.rs)', () => {
  it('heads the island with its search row, groups by provider with its dot, and marks the current model in the accent with its chips', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it'));
    await pump();
    const picker = screen.getByLabelText('Model sheet');
    expect(within(picker).getByTestId('model-search-row')).toBeTruthy();
    expect(within(picker).getByTestId('provider-dot-anthropic')).toBeTruthy();
    expect(within(picker).getByText('ANTHROPIC')).toBeTruthy();
    expect(color(within(picker).getByText('Claude Sonnet 4.5'))).toBe(colors.accent);
    expect(color(within(picker).getByText('GPT-5'))).toBe(colors.fg);
    // ui::chip: the context window as format_tokens says it, and "reasoning" in petal.
    expect(within(picker).getAllByText('200k').length).toBeGreaterThan(0);
    expect(within(picker).getAllByText('reasoning').length).toBeGreaterThan(0);
    // In Spanish, the desktop's word (en.json `session.picker.reasoning`).
    await act(async () => setLanguageForTest('es'));
    expect(screen.getAllByText('razonamiento').length).toBeGreaterThan(0);
    expect(screen.queryAllByText('reasoning')).toEqual([]);
    await act(async () => resetLanguageForTest());
  });

  it('a search with no match says so (en.json `session.picker.no_models_match`)', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it'));
    await pump();
    await fireEvent.changeText(screen.getByLabelText('Search models…'), 'zzz');
    expect(screen.getByText('No models match.')).toBeTruthy();
  });
});
