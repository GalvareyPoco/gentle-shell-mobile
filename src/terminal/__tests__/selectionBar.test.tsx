import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { StyleSheet } from 'react-native';

import { FleetProvider } from '../../state/FleetContext';
import { pump } from '../../testing/relayHarness';
import { toolsFleet } from '../../testing/toolsHost';
import { fakeKeyboard } from '../../testing/ui/testKeyboard';
import { lastWebView, pageMessage } from '../../testing/webviewMock';
import { NOTE_MS, PAGE_COPY_LIMIT, TerminalScreen } from '../ui/TerminalScreen';

jest.mock('react-native-webview', () => jest.requireActual('../../testing/webviewMock'));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let stop: (() => void) | null = null;
beforeEach(() => jest.mocked(Clipboard.setStringAsync).mockClear());
afterEach(async () => {
  jest.useRealTimers();
  await act(async () => stop?.());
  stop = null;
});

async function open() {
  const env = await toolsFleet();
  stop = env.stop;
  await render(
    <FleetProvider fleet={env.fleet}>
      <TerminalScreen machineId={env.machineId} />
    </FleetProvider>,
  );
  await pump();
  await page({ type: 'ready', rows: 24, cols: 80 });
  await pump();
  return env;
}
const page = (message: unknown) => act(async () => pageMessage(message));
const asked = () =>
  lastWebView()
    .injected.map((code) => JSON.parse(/__gn\((.*)\);true;$/s.exec(code)![1]) as { type: string; id?: number })
    .filter((m) => ['copy', 'selectAll', 'unselect'].includes(m.type));
const copied = () => jest.mocked(Clipboard.setStringAsync).mock.calls.map(([text]) => text);
const press = async (label: string) => fireEvent.press(screen.getByLabelText(label));
const select = () => page({ type: 'selection', on: true });
const height = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style).height;

describe('the selection bar', () => {
  it('takes the place of the keys, as tall as them, while something is selected', async () => {
    await open();
    const keys = height('terminal-keys');
    expect(keys).toEqual(expect.any(Number));
    await select();
    expect(screen.queryByLabelText('Esc')).toBeNull();
    expect(['Copy', 'Select all', 'Cancel'].map((label) => screen.getByRole('button', { name: label }))).toHaveLength(3);
    expect(height('terminal-selection')).toBe(keys);
    for (const label of ['Copy', 'Select all', 'Cancel']) expect(StyleSheet.flatten(screen.getByLabelText(label).props.style)).toMatchObject({ minHeight: 44, minWidth: 44 });
    await page({ type: 'selection', on: false });
    expect(screen.getByLabelText('Esc')).toBeTruthy();
  });

  it('Copy asks the page, puts the text in the clipboard without trailing spaces, says so and clears', async () => {
    await open();
    await select();
    expect(asked()).toEqual([]);
    jest.useFakeTimers();
    await press('Copy');
    const [{ id }] = asked();
    expect(asked()).toEqual([{ type: 'copy', id }]);
    expect(copied()).toEqual([]);
    await page({ type: 'copy', id, text: 'one  \ntwo\t \n\u202e\u0007three' });
    expect(copied()).toEqual(['one\ntwo\nthree']);
    expect(asked().at(-1)).toEqual({ type: 'unselect' });
    await page({ type: 'selection', on: false });
    expect(screen.getByText('Copied to the clipboard.')).toBeTruthy();
    expect(screen.queryByLabelText('Esc')).toBeNull();
    await act(async () => void jest.advanceTimersByTime(NOTE_MS));
    expect(screen.getByLabelText('Esc')).toBeTruthy();
  });

  it('shows its buttons again for what is selected while it still says that it copied', async () => {
    await open();
    await select();
    await press('Copy');
    await page({ type: 'copy', id: asked()[0]!.id, text: 'one' });
    await page({ type: 'selection', on: false });
    expect(screen.getByText('Copied to the clipboard.')).toBeTruthy();
    await select();
    expect(screen.queryByText('Copied to the clipboard.')).toBeNull();
    expect(screen.getByLabelText('Copy')).toBeTruthy();
  });

  it('copies a long run of blanks inside a line without stalling', async () => {
    await open();
    await select();
    await press('Copy');
    const text = `a${' '.repeat(200_000)}b`;
    const start = performance.now();
    await page({ type: 'copy', id: asked()[0]!.id, text: `${text}  ` });
    expect(performance.now() - start).toBeLessThan(1000);
    expect(copied()).toEqual([text]);
  });

  it('Select all and Cancel ask the page, and touch no clipboard', async () => {
    const env = await open();
    const typed = env.sent('terminal_input').length;
    await select();
    await press('Select all');
    await press('Cancel');
    expect(asked()).toEqual([{ type: 'selectAll' }, { type: 'unselect' }]);
    expect(copied()).toEqual([]);
    expect(env.sent('terminal_input')).toHaveLength(typed);
  });

  it('ignores a text it didn’t ask for, a second answer, and a malformed one', async () => {
    await open();
    await page({ type: 'copy', id: 1, text: 'stolen' });
    await select();
    await page({ type: 'copy', id: 1, text: 'stolen' });
    await press('Copy');
    const { id } = asked()[0];
    for (const bad of [{ id: id! + 1, text: 'x' }, { id: String(id), text: 'x' }, { id, text: 5 }, { id }, { id, text: 'x'.repeat(PAGE_COPY_LIMIT + 1) }]) await page({ type: 'copy', ...bad });
    await page({ type: 'selection', on: 'yes' });
    expect(copied()).toEqual([]);
    await page({ type: 'copy', id, text: 'mine' });
    await page({ type: 'copy', id, text: 'again' });
    expect(copied()).toEqual(['mine']);
  });

  it('leaves the clipboard alone when only blanks were selected', async () => {
    await open();
    await select();
    await press('Copy');
    await page({ type: 'copy', id: asked()[0].id, text: '  \n ' });
    expect(copied()).toEqual([]);
    expect(asked().at(-1)).toEqual({ type: 'unselect' });
    expect(screen.queryByText('Copied to the clipboard.')).toBeNull();
  });

  it.each([
    ['is too long', 'Too much text to copy. Select less.', { tooLong: true }],
    ['could not be copied', 'Couldn’t copy it.', { text: 'mine' }],
  ])('says so when the text %s, and keeps the selection', async (_, says, answer) => {
    if (!('tooLong' in answer)) jest.mocked(Clipboard.setStringAsync).mockRejectedValueOnce(new Error('no'));
    await open();
    await select();
    jest.useFakeTimers();
    await press('Copy');
    await page({ type: 'copy', id: asked()[0].id, ...answer });
    expect(screen.getByText(says)).toBeTruthy();
    expect(asked()).toHaveLength(1);
    await act(async () => void jest.advanceTimersByTime(NOTE_MS));
    expect(screen.getByLabelText('Copy')).toBeTruthy();
  });

  it('tells the page whether the keyboard is up, also once it is ready', async () => {
    const keyboard = fakeKeyboard('android');
    try {
      await open();
      const told = () => lastWebView().injected.filter((code) => code.includes('"keyboard"')).map((code) => JSON.parse(/__gn\((.*)\);true;$/s.exec(code)![1]).up);
      expect(told()).toEqual([false]);
      await keyboard.show(300);
      await keyboard.hide();
      expect(told()).toEqual([false, true, false]);
    } finally {
      keyboard.restore();
    }
  });

  it('goes when the page is loaded again, and an answer on its way with it', async () => {
    await open();
    await select();
    await press('Copy');
    const { id } = asked()[0];
    await act(async () => lastWebView().props.onLoadStart());
    expect(screen.getByLabelText('Esc')).toBeTruthy();
    await page({ type: 'copy', id, text: 'late' });
    expect(copied()).toEqual([]);
  });
});
