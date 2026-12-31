import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';

import { MemoryStorage } from '../../../machines/store';
import { chatWith } from '../../../testing/chatWork';
import { applyAppearance, DEFAULT_APPEARANCE, setStyle, type InputStyle } from '../../../theme/appearance';
import { Composer } from '../Composer';
import { blowKiss, KISS, kissFrame, kissPlays, noise } from '../kisses';

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {}, ImageManipulator: {} }));

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

const controls = { model: <Text>model-chip</Text>, effort: <Text>effort-chip</Text>, context: <Text>context-ring</Text>, cost: <Text>$0.55</Text> };

function composer(over: Partial<Parameters<typeof Composer>[0]> = {}) {
  const sent: string[] = [];
  const stopped: number[] = [];
  const props = { work: chatWith(), disabled: false, working: false, onSend: async (text: string) => void sent.push(text), onStop: async () => void stopped.push(1), controls, ...over };
  return { props, sent, stopped };
}

const styled = (inputStyle: InputStyle) => applyAppearance({ ...DEFAULT_APPEARANCE, inputStyle });

describe('the input styles', () => {
  it('Card (the default): the floating card with its controls inside', async () => {
    await render(<Composer {...composer().props} />);
    expect(screen.getByTestId('composer-shell')).toBeTruthy();
    const card = screen.getByTestId('composer-card');
    for (const c of ['model-chip', 'effort-chip', 'context-ring', '$0.55']) expect(within(card).getByText(c)).toBeTruthy();
  });

  it.each(['card', 'bar', 'prompt', 'pill', 'soft'] as const)('%s sends what was typed and stops the agent', async (style) => {
    styled(style);
    const c = composer();
    const view = await render(<Composer {...c.props} />);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'hello');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Send' })));
    expect(c.sent).toEqual(['hello']);
    await view.rerender(<Composer {...c.props} working />);
    const stop = style === 'card' || style === 'pill' ? 'Stop the agent' : 'Stop';
    await act(async () => fireEvent.press(screen.getByRole('button', { name: stop })));
    expect(c.stopped).toEqual([1]);
    expect(screen.getByLabelText('Attach images')).toBeTruthy();
  });

  it.each(['card', 'bar', 'prompt', 'pill', 'soft'] as const)('%s keeps a Stop of its own while the agent works and something is written, which stays written', async (style) => {
    styled(style);
    const c = composer({ working: true });
    const view = await render(<Composer {...c.props} />);
    expect(screen.queryByTestId('stop-beside')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'not that file');
    const stop = screen.getByTestId('stop-beside');
    expect(stop).toHaveProp('accessibilityLabel', 'Stop the agent');
    await act(async () => fireEvent.press(stop));
    expect([c.stopped, c.sent]).toEqual([[1], []]);
    expect(screen.getByLabelText('Message to the agent')).toHaveProp('value', 'not that file');
    await view.rerender(<Composer {...c.props} working={false} />);
    expect(screen.queryByTestId('stop-beside')).toBeNull();
    await view.rerender(<Composer {...c.props} disabled />);
    expect(screen.queryByTestId('stop-beside')).toBeNull();
  });

  it('a change of style starts its field afresh, with what was written', async () => {
    styled('prompt');
    await render(<Composer {...composer().props} />);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'not that file');
    const before = screen.getByTestId('composer-body');
    await act(async () => styled('pill'));
    expect(screen.getByTestId('composer-body')).not.toBe(before);
    expect(screen.getByLabelText('Message to the agent')).toHaveProp('value', 'not that file');
  });

  it('Pill: Stop, the microphone and Send share one line', async () => {
    styled('pill');
    await render(<Composer {...composer({ working: true }).props} />);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'not that file');
    expect(screen.getByTestId('pill-tools')).toHaveStyle({ flexDirection: 'row' });
    expect(within(screen.getByTestId('pill-tools')).getByTestId('stop-beside')).toBeTruthy();
  });

  it('Bar: docked on a hairline, the chips then attach in one row, a ↵ key to send; no floating card', async () => {
    styled('bar');
    await render(<Composer {...composer().props} />);
    expect(screen.queryByTestId('composer-shell')).toBeNull();
    const bar = screen.getByTestId('composer-bar');
    expect(within(bar).getByText('↵')).toBeTruthy();
    expect(within(bar).getByText('model-chip')).toBeTruthy();
  });

  it('Prompt: a ❯ line, with the model, the spend and the keys on the status strip under it', async () => {
    styled('prompt');
    await render(<Composer {...composer().props} />);
    expect(within(screen.getByTestId('composer-prompt')).getByText('❯')).toBeTruthy();
    const strip = screen.getByTestId('composer-strip');
    for (const c of ['❀', 'model-chip', '$0.55', '↵']) expect(within(strip).getByText(c)).toBeTruthy();
  });

  it('Pill: attach, text and send in the pill; the model and the spend in a quiet row below it', async () => {
    styled('pill');
    await render(<Composer {...composer().props} />);
    const pill = screen.getByTestId('composer-pill');
    expect(within(pill).getByLabelText('Message to the agent')).toBeTruthy();
    expect(within(pill).getByRole('button', { name: 'Send' })).toBeTruthy();
    expect(within(pill).queryByText('model-chip')).toBeNull();
    expect(screen.getByText('model-chip')).toBeTruthy();
  });

  it('Soft: a rounded box, the text on top, the controls and a filled send below', async () => {
    styled('soft');
    await render(<Composer {...composer().props} />);
    const soft = screen.getByTestId('composer-soft');
    for (const c of ['model-chip', '$0.55']) expect(within(soft).getByText(c)).toBeTruthy();
    expect(within(soft).getByRole('button', { name: 'Send' })).toBeTruthy();
  });

  it('a new style applies at once, keeping what was typed', async () => {
    await render(<Composer {...composer().props} />);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'draft');
    await act(() => setStyle(new MemoryStorage(), { inputStyle: 'pill' }));
    expect(screen.getByTestId('composer-pill')).toBeTruthy();
    expect(screen.getByLabelText('Message to the agent').props.value).toBe('draft');
  });
});

describe('typing kisses (composer.rs blow_kiss)', () => {
  it('play on auto unless the system reduces motion; never when off', () => {
    expect(kissPlays('auto', false)).toBe(true);
    expect(kissPlays('auto', true)).toBe(false);
    expect(kissPlays('off', false)).toBe(false);
  });

  it('one per 90 ms at most, ten in the air, each for 900 ms, only when the text grew', () => {
    const at = { x: 0, y: 0 };
    let kisses = blowKiss([], 0, 1, 1000, at, 0);
    expect(kisses).toHaveLength(1);
    expect(blowKiss(kisses, 1, 2, 1050, at, 1)).toBe(kisses);
    expect(blowKiss(kisses, 2, 1, 1200, at, 1)).toBe(kisses);
    for (let i = 1; i < 15; i++) kisses = blowKiss(kisses, i, i + 1, 1000 + i * KISS.gap, at, i);
    expect(kisses).toHaveLength(KISS.max);
    expect(blowKiss(kisses, 20, 21, 1000 + 30 * KISS.gap, at, 20).length).toBeLessThan(KISS.max);
  });

  it('each rises and fades along the desktop’s path', () => {
    expect(noise(0, 1)).toBeGreaterThanOrEqual(0);
    expect(noise(3, 2)).toBeLessThanOrEqual(1);
    expect(noise(5, 3)).toBe(noise(5, 3));
    const start = kissFrame(2, 0);
    const end = kissFrame(2, 1);
    expect(start.dy).toBeCloseTo(0);
    expect(end.dy).toBeLessThanOrEqual(-26);
    expect(end.alpha).toBeCloseTo(0);
    expect(kissFrame(2, 0.5).alpha).toBe(1);
  });

  it('auto: typing blows kisses over the composer, hidden from the screen reader; off blows none', async () => {
    const view = await render(<Composer {...composer().props} />);
    const input = screen.getByLabelText('Message to the agent');
    await fireEvent.changeText(input, 'h');
    expect(screen.getAllByTestId('kiss', { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.queryAllByTestId('kiss')).toHaveLength(0);
    await view.unmount();
    applyAppearance({ ...DEFAULT_APPEARANCE, typingKisses: 'off' });
    await render(<Composer {...composer().props} />);
    await fireEvent.changeText(screen.getByLabelText('Message to the agent'), 'h');
    expect(screen.queryAllByTestId('kiss', { includeHiddenElements: true })).toHaveLength(0);
  });
});
