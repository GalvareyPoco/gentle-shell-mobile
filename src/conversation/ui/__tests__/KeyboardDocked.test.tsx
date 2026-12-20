import { act, render, screen, within } from '@testing-library/react-native';
import { StyleSheet, type KeyboardEventName } from 'react-native';

import { pump } from '../../../testing/relayHarness';
import { PortRelay } from '../../../testing/portRelay';
import { boxesInWindow, fakeAppState, fakeKeyboard, type FakeAppState, type FakeKeyboard } from '../../../ui/testKeyboard';
import { editorRequest, inputRequest, SESSION, snapshot } from '../../testFixtures';
import { ConversationView } from '../ConversationView';
import { fakeTimeHere } from '../../../testing/fakeTimeHere';

type ReactTestInstance = ReturnType<typeof screen.getByTestId>;

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

// Reanimated's keyboard frame: 0 by default, as it stays on the iPad.
let mockKeyboardHeight = 0;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: mockKeyboardHeight }, state: { value: mockKeyboardHeight ? 2 : 0 } }) };
});

fakeTimeHere();
afterEach(() => {
  mockKeyboardHeight = 0;
});

async function open(questions: Record<string, unknown>[] = []) {
  const relay = new PortRelay();
  await render(<ConversationView relay={relay} sessionId={SESSION} title="Tidy" machineName="Workstation" underTabStrip onBack={() => undefined} />);
  await pump();
  await act(async () => relay.deliver(snapshot({ state: { isStreaming: false }, questions })));
  await pump();
  return relay;
}

const style = (node: ReactTestInstance) => StyleSheet.flatten(node.props.style) as Record<string, unknown>;
/**
 * The column's padding now: its animated style's current values (Jest keeps them in
 * `jestAnimatedStyle`, updated once the frame runs) over its plain style.
 */
const padding = async () => {
  await act(async () => {
    jest.advanceTimersByTime(50);
  });
  const column = screen.getByTestId('conversation-column');
  return { ...style(column), ...((column.props.jestAnimatedStyle as { value?: Record<string, unknown> } | undefined)?.value ?? {}) }.paddingBottom;
};

const KEYBOARD = 320;
const WINDOWS = {
  phone: { window: { width: 390, height: 844 }, box: { y: 0, height: 844 } },
  // The docked frame: a thin title bar above, the row of cards 6 dp above the window's bottom.
  'iPad docked wide layout': { window: { width: 1180, height: 820 }, box: { y: 44, height: 820 - 44 - 6 } },
} as const;
const SHOWS: Record<'ios' | 'android', KeyboardEventName[]> = {
  ios: ['keyboardWillShow', 'keyboardWillChangeFrame', 'keyboardDidChangeFrame', 'keyboardDidShow'],
  android: ['keyboardDidShow'],
};

describe.each(['ios', 'android'] as const)('%s', (os) => {
  describe.each(Object.entries(WINDOWS))('%s', (_name, { window, box }) => {
    let keyboard: FakeKeyboard;
    let app: FakeAppState;
    let unbox: () => void;
    const overlap = box.y + box.height - (window.height - KEYBOARD);
    beforeEach(() => {
      keyboard = fakeKeyboard(os, { window });
      app = fakeAppState();
      unbox = boxesInWindow(box.y, box.height);
    });
    afterEach(() => {
      unbox();
      keyboard.restore();
      app.restore();
    });

    it.each(SHOWS[os])('the composer rides above the keyboard announced by %s even when Reanimated reports nothing', async (event) => {
      await open();
      expect(await padding()).toBe(0);
      await keyboard.show(KEYBOARD, event);
      expect(await padding()).toBe(overlap);
      await keyboard.hide();
      expect(await padding()).toBe(0);
    });

    it('with Reanimated’s frame, the column lifts by the keyboard less the room below its box (no gap left in the card)', async () => {
      mockKeyboardHeight = KEYBOARD;
      await open();
      await keyboard.show(KEYBOARD);
      expect(await padding()).toBe(overlap);
    });

    it.each(SHOWS[os])('after a background/foreground trip the lift comes back on %s', async (event) => {
      mockKeyboardHeight = KEYBOARD; // Reanimated's frame keeps its old height after the return (stale)
      await open();
      await keyboard.show(KEYBOARD);
      await app.set('background');
      keyboard.behind(null);
      await app.set('active');
      expect(await padding()).toBe(0);
      await keyboard.show(KEYBOARD, event);
      expect(await padding()).toBe(overlap);
    });

    it.each(SHOWS[os])('after a trip, with Reanimated reporting nothing, the lift comes back on %s', async (event) => {
      await open();
      await keyboard.show(KEYBOARD);
      await app.set('background');
      keyboard.behind(null);
      await app.set('active');
      expect(await padding()).toBe(0);
      await keyboard.show(KEYBOARD, event);
      expect(await padding()).toBe(overlap);
    });

    it.each([
      ['an input question', inputRequest, 'Enter a value'],
      ['an editor question', editorRequest, 'Edit some text'],
    ])('%s keeps its field above the keyboard: the dialog rides in the lifted column and gives up its scroll, not its field', async (_kind, request, label) => {
      await open([request]);
      await keyboard.show(KEYBOARD);
      expect(await padding()).toBe(overlap);
      const column = screen.getByTestId('conversation-column');
      const dialog = within(column).getByLabelText('Question from the agent');
      const field = within(dialog).getByLabelText(label);
      expect(within(dialog).getByLabelText('Submit the answer')).toBeTruthy();
      // Not inside the dialog's scroll: when the room is short the scroll shrinks, the field and Submit stay shown.
      for (let node: ReactTestInstance | null = field.parent; node && node !== dialog; node = node.parent) {
        expect(String(node.type)).not.toMatch(/ScrollView/);
      }
      // The dialog, its place and the composer's column give way when the keyboard leaves little room.
      expect(style(dialog).flexShrink).toBe(1);
      expect(style(screen.getByTestId('question-place')).flexShrink).toBe(1);
      expect(style(screen.getByTestId('composer-column')).flexShrink).toBe(1);
    });
  });
});
