import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Keyboard, StyleSheet } from 'react-native';

import { focusCalls, keyboardUp } from '../../../testing/keyboard';
import { fakeAppState, fakeKeyboard } from '../../../testing/ui/testKeyboard';
import { fakeRelay, pump } from '../../../testing/relayHarness';
import { ConversationView } from '../ConversationView';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

let mockKeyboardHeight = 0;
jest.mock('react-native-reanimated', () => {
  const actual = jest.requireActual('react-native-reanimated');
  return { __esModule: true, ...actual, useAnimatedKeyboard: () => ({ height: { value: mockKeyboardHeight }, state: { value: mockKeyboardHeight ? 2 : 0 } }) };
});

const SESSION = { id: 's-1', title: 'Tidy the repo', cwd: '/home/me/shop', state: 'idle', since: 1 };

async function open() {
  const relay = fakeRelay({ sessions: [SESSION] });
  await pump();
  await render(<ConversationView relay={relay.client} sessionId="s-1" title="Tidy the repo" machineName="Workstation" onBack={() => undefined} />);
  await pump();
  return relay;
}

let up: jest.SpyInstance | null = null;
const shownNow = () => {
  up = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
};
afterEach(() => {
  mockKeyboardHeight = 0;
  up?.mockRestore();
  up = null;
});

const CHIPS: [string, string][] = [
  ['Model: Claude Sonnet 4.5. Change it', 'Model sheet'],
  ['Effort: medium. Change it', 'Effort sheet'],
  ['Context used: 64%. Session stats', 'Context sheet'],
  ['Session cost: $3.42', 'Usage sheet'],
  ['Review changes · 2 files', 'Changes sheet'],
  ['Helpers: 2 active of 3', 'Helpers sheet'],
  ['Background jobs: 1 running of 3', 'Background jobs sheet'],
  ['Profile: balanced. Change it', 'Profiles sheet'],
  ['Permission mode: Normal', 'Permissions sheet'],
  ['Review on (receipt-driven development)', 'Review mode sheet'],
];

describe('sheets opened from the composer with the keyboard up', () => {
  it.each(CHIPS)('%s: lowers the keyboard before its sheet shows and gives the composer its focus back on close', async (chip, sheet) => {
    await open();
    const keyboard = keyboardUp();
    try {
      await fireEvent.press(screen.getByLabelText(chip));
      expect(keyboard.dismiss).toHaveBeenCalledTimes(1);
      const shown = screen.getByLabelText(sheet);
      expect(shown).toBeTruthy();
      const before = focusCalls();
      await fireEvent.press(screen.getAllByLabelText(/^(Close|Done)$/).at(-1)!);
      expect(screen.queryByLabelText(sheet)).toBeNull();
      expect(focusCalls()).toBe(before + 1);
    } finally {
      keyboard.restore();
    }
  });

  it('with the keyboard down, closing a sheet does not raise it', async () => {
    await open();
    await fireEvent.press(screen.getByLabelText('Effort: medium. Change it'));
    const before = focusCalls();
    await fireEvent.press(screen.getByLabelText('Close'));
    expect(focusCalls()).toBe(before);
  });

  const column = async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
    });
    const node = screen.getByTestId('conversation-column');
    const animated = (node.props.jestAnimatedStyle as { value?: { paddingBottom?: number } } | undefined)?.value ?? {};
    return { ...(StyleSheet.flatten(node.props.style) as { paddingBottom: number }), ...animated }.paddingBottom;
  };

  it('the composer sits above the keyboard', async () => {
    mockKeyboardHeight = 300;
    shownNow();
    await open();
    expect(await column()).toBe(300);
  });

  it('without the keyboard the composer sits on the screen’s edge', async () => {
    await open();
    expect(await column()).toBe(0);
  });

  describe.each(['ios', 'android'] as const)('back from the background on %s', (os) => {
    const trip = async (shownOnReturn: number | null) => {
      const keyboard = fakeKeyboard(os);
      const app = fakeAppState();
      mockKeyboardHeight = 300;
      await open();
      await keyboard.show(300);
      expect(await column()).toBe(300);
      await app.set('background');
      keyboard.behind(shownOnReturn);
      await app.set('active');
      return { keyboard, app };
    };

    it('the composer is back on the screen’s edge when the keyboard is gone, and rises with the next keyboard', async () => {
      const { keyboard, app } = await trip(null);
      try {
        expect(await column()).toBe(0);
        await keyboard.show(300);
        expect(await column()).toBe(300);
      } finally {
        keyboard.restore();
        app.restore();
      }
    });

    it('the composer stays above a keyboard still up on return', async () => {
      const { keyboard, app } = await trip(300);
      try {
        expect(await column()).toBe(300);
      } finally {
        keyboard.restore();
        app.restore();
      }
    });
  });

  it('an island sits above the keyboard’s frame, not under it (the model search raises the keyboard inside the sheet)', async () => {
    await open();
    mockKeyboardHeight = 300;
    shownNow();
    await fireEvent.press(screen.getByLabelText('Model: Claude Sonnet 4.5. Change it'));
    await pump();
    const place = StyleSheet.flatten(screen.getByTestId('island-place').props.style) as { bottom: number };
    expect(place.bottom).toBeGreaterThanOrEqual(300 + 12);
    expect(within(screen.getByLabelText('Model sheet')).getByLabelText('Search models…')).toBeTruthy();
  });
});
