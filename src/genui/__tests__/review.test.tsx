import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import type { NativeKeyEvent } from '../../../modules/gentle-keys';
import { forgetHardwareKeyboard, hardwareKeyboardSeen } from '../../shell/keys';
import { phoneWindow, restoreWindow, setWindow } from '../../shell/testWindow';
import { fakeAppState, type FakeAppState } from '../../ui/testKeyboard';
import { Surface } from '../Surface';
import { reviewDetails } from '../testing/fixtures';
import { clone, lastEvent, onlyPrompt } from '../testing/surface';

const mockNative = {
  listeners: new Set<(e: NativeKeyEvent) => void>(),
  review: [] as boolean[],
  addListener(_event: 'onKey', listener: (e: NativeKeyEvent) => void) {
    this.listeners.add(listener);
    return { remove: () => void this.listeners.delete(listener) };
  },
  async setPaletteKeys() {},
  async setReviewKeys(on: boolean) {
    this.review.push(on);
  },
};
jest.mock('../../../modules/gentle-keys', () => ({ loadKeysModule: () => mockNative }));

const KEY: NativeKeyEvent = { key: '', code: '', meta: false, ctrl: false, alt: false, shift: false, repeat: false };
/** The keys module sends a key. */
const native = (key: string, extra: Partial<NativeKeyEvent> = {}) =>
  act(async () => {
    for (const l of [...mockNative.listeners]) l({ ...KEY, key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, ...extra });
  });
/** React Native's own key event, from inside the review. */
const key = (k: string, extra: Record<string, unknown> = {}) =>
  act(async () => {
    fireEvent(screen.getByTestId('genui-review'), 'keyDown', { nativeEvent: { key: k, ...extra }, stopPropagation: () => undefined });
  });
/** A finger on the review (the `at`-th one on screen). */
const touch = (at = 0) =>
  act(async () => {
    fireEvent(screen.getAllByTestId('genui-review')[at], 'touchStart', { nativeEvent: {} });
  });

const current = (id: string, at = 0) => screen.getAllByTestId(`genui-hunk-${id}`)[at].props.accessibilityState?.selected === true;
const currentHunks = () => ['h1', 'h2', 'h3', 'h4'].filter((id) => current(id));
/** A hunk's chip: Accepted, Rejected, Applied or Undecided. */
const state = (id: string, at = 0) => {
  const chip = within(screen.getAllByTestId('genui-review')[at]).queryByTestId(`genui-hunk-state-${id}`);
  return chip ? within(chip).queryByText(/Accepted|Rejected|Applied/)?.props.children : 'Undecided';
};

async function comment(hunk: string, text: string) {
  await fireEvent.press(screen.getByTestId(`genui-hunk-comment-${hunk}`));
  const input = screen.getByTestId(`genui-hunk-comment-input-${hunk}`);
  await fireEvent.changeText(input, text);
  await fireEvent(input, 'submitEditing');
}

beforeEach(() => {
  mockNative.listeners.clear();
  mockNative.review = [];
});
afterEach(async () => {
  jest.restoreAllMocks();
  forgetHardwareKeyboard();
  await restoreWindow();
});

describe('on a phone (one column, no file list)', () => {
  beforeEach(() => phoneWindow());

  describe('review decisions', () => {
    it('marks applied hunks and sends accept and reject decisions together', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
      expect(screen.getByText('Applied')).toBeTruthy();
      expect(screen.queryByLabelText('Accept hunk 2 of src/lib.rs')).toBeNull();
      expect(screen.getByText('Send decisions')).toBeTruthy();
      await fireEvent.press(screen.getByText('Send decisions'));
      expect(onEvent).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByLabelText('Accept hunk 1 of src/lib.rs'));
      await fireEvent.press(screen.getByLabelText('Reject hunk 3 of src/lib.rs'));
      await fireEvent.press(screen.getByLabelText('Accept hunk 1 of README.md'));
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt).toMatchObject({ id: 'rv', version: 2 });
      expect(lastEvent(onEvent).kind).toBe('review');
      expect(prompt.changes).toEqual([
        { op: 'decide', hunk: 'h1', decision: 'accepted' },
        { op: 'decide', hunk: 'h3', decision: 'rejected' },
        { op: 'decide', hunk: 'h4', decision: 'accepted' },
      ]);
      expect(prompt.summary).toEqual(['accepted hunk 1 of src/lib.rs', 'rejected hunk 3 of src/lib.rs', 'accepted README.md']);
      expect(prompt.spec.files[0].hunks[2].decision).toBe('rejected');
      expect(screen.getByText('Sent to the agent')).toBeTruthy();
    });

    it('shows added, removed and context lines, and is read-only when closed', async () => {
      await render(<Surface surface={{ ...reviewDetails, closed: true }} onEvent={jest.fn()} />);
      expect(screen.getByText('new')).toBeTruthy();
      expect(screen.getByText('old')).toBeTruthy();
      expect(screen.getByText('keep')).toBeTruthy();
      expect(screen.queryByText('Send decisions')).toBeNull();
      expect(screen.getByText('Closed')).toBeTruthy();
    });

    it('shows each hunk’s state as a chip and the progress', async () => {
      await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
      // "Undecided", "1 of 4 hunks decided" (genui.review.*).
      expect(screen.getAllByTestId(/^genui-hunk-undecided-/)).toHaveLength(3);
      expect(screen.getByTestId('genui-review-progress').props.children).toMatch(/^1 \S+ 4 \S+ \S+$/);
      await fireEvent.press(screen.getByTestId('genui-hunk-accept-h1'));
      expect(screen.getByTestId('genui-hunk-state-h1')).toBeTruthy();
      expect(screen.getAllByText('Accepted').length).toBeGreaterThan(0);
      expect(screen.getByTestId('genui-review-progress').props.children).toMatch(/^2 \S+ 4 /);
    });

    it('takes a decision back with a second tap, sending it undecided', async () => {
      const onEvent = jest.fn();
      const surface = clone(reviewDetails);
      Object.assign(surface.spec.files[0].hunks[0], { decision: 'accepted' });
      await render(<Surface surface={surface} onEvent={onEvent} />);
      await fireEvent.press(screen.getByTestId('genui-hunk-accept-h1'));
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt.changes).toEqual([{ op: 'decide', hunk: 'h1', decision: null }]);
      expect(prompt.summary).toEqual(['left hunk 1 of src/lib.rs undecided']);
    });

    it('accepts all hunks still open everywhere, as one decide per hunk', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
      await fireEvent.press(screen.getByTestId('genui-review-accept-all'));
      await fireEvent.press(screen.getByText('Send decisions'));
      expect(onlyPrompt(onEvent).changes).toEqual([
        { op: 'decide', hunk: 'h1', decision: 'accepted' },
        { op: 'decide', hunk: 'h3', decision: 'accepted' },
        { op: 'decide', hunk: 'h4', decision: 'accepted' },
      ]);
    });

    it('rejects all of one file, leaving the others alone', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
      await fireEvent.press(screen.getByTestId('genui-review-reject-file-src/lib.rs'));
      expect(screen.getByText('3/3')).toBeTruthy();
      expect(screen.getByText('0/1')).toBeTruthy();
      await fireEvent.press(screen.getByText('Send decisions'));
      expect(onlyPrompt(onEvent).changes).toEqual([
        { op: 'decide', hunk: 'h1', decision: 'rejected' },
        { op: 'decide', hunk: 'h3', decision: 'rejected' },
      ]);
    });

    it('decides hunks the agent left unnamed by the desktop’s ids', async () => {
      const onEvent = jest.fn();
      const surface = clone(reviewDetails);
      // The first hunk has no id and h1 is taken: it is the first free h<n> from its place.
      delete (surface.spec.files[0].hunks[0] as { id?: string }).id;
      surface.spec.files[1].hunks[0].id = 'h1';
      await render(<Surface surface={surface} onEvent={onEvent} />);
      await fireEvent.press(screen.getByTestId('genui-hunk-accept-h4'));
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt.changes).toEqual([{ op: 'decide', hunk: 'h4', decision: 'accepted' }]);
      expect(prompt.summary).toEqual(['accepted hunk 1 of src/lib.rs']);
      expect(prompt.spec.files[0].hunks[0]).toMatchObject({ id: 'h4', decision: 'accepted' });
    });
  });

  describe('review comments', () => {
    it('comments on a hunk and sends the comment in its decide op', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
      await comment('h1', '  Use a const  ');
      expect(screen.queryByTestId('genui-hunk-comment-input-h1')).toBeNull();
      expect(screen.getByText('Use a const')).toBeTruthy();
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt.changes).toEqual([{ op: 'decide', hunk: 'h1', decision: null, comment: 'Use a const' }]);
      expect(prompt.summary).toEqual(['commented on hunk 1 of src/lib.rs: “Use a const”']);
      expect(prompt.spec.files[0].hunks[0].comment).toBe('Use a const');
    });

    it('sends a decision with its comment together', async () => {
      const onEvent = jest.fn();
      await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
      await fireEvent.press(screen.getByTestId('genui-hunk-reject-h3'));
      await comment('h3', 'Keep this line');
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt.changes).toEqual([{ op: 'decide', hunk: 'h3', decision: 'rejected', comment: 'Keep this line' }]);
      expect(prompt.summary).toEqual(['rejected hunk 3 of src/lib.rs, commenting “Keep this line”']);
    });

    it('opens the comment with the agent’s comment, and removing it is a change', async () => {
      const onEvent = jest.fn();
      const surface = clone(reviewDetails);
      Object.assign(surface.spec.files[0].hunks[0], { comment: 'Old note' });
      await render(<Surface surface={surface} onEvent={onEvent} />);
      expect(screen.getByText('Old note')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('genui-hunk-comment-h1'));
      expect(screen.getByTestId('genui-hunk-comment-input-h1').props.value).toBe('Old note');
      await fireEvent.changeText(screen.getByTestId('genui-hunk-comment-input-h1'), '');
      await fireEvent(screen.getByTestId('genui-hunk-comment-input-h1'), 'submitEditing');
      await fireEvent.press(screen.getByText('Send decisions'));
      const prompt = onlyPrompt(onEvent);
      expect(prompt.changes).toEqual([{ op: 'decide', hunk: 'h1', decision: null }]);
      expect(prompt.summary).toEqual(['removed the comment on hunk 1 of src/lib.rs']);
    });

    it('offers no comment or decision on an applied hunk', async () => {
      await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
      expect(screen.queryByTestId('genui-hunk-comment-h2')).toBeNull();
      expect(screen.queryByTestId('genui-hunk-accept-h2')).toBeNull();
    });
  });
});

describe('the file list beside the diff', () => {
  it('on a wide screen lists each file with its status, counts and progress', async () => {
    await setWindow(1024);
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    const list = screen.getByTestId('genui-review-files');
    const lib = within(list).getByTestId('genui-review-file-src/lib.rs');
    expect(lib.props.accessibilityLabel).toBe('src/lib.rs');
    expect(within(lib).getByText('M')).toBeTruthy();
    expect(within(lib).getByText('lib.rs')).toBeTruthy();
    expect(within(lib).getByText('src/')).toBeTruthy();
    expect(within(lib).getByText('+2')).toBeTruthy();
    expect(within(lib).getByText('−2')).toBeTruthy();
    expect(within(lib).getByText('1/3')).toBeTruthy();
    const readme = within(list).getByTestId('genui-review-file-README.md');
    expect(within(readme).getByText('A')).toBeTruthy();
    expect(within(readme).getByText('0/1')).toBeTruthy();
  });

  it('a file whose hunks are all decided shows a check instead of its count', async () => {
    await setWindow(1024);
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('genui-hunk-accept-h4'));
    const readme = screen.getByTestId('genui-review-file-README.md');
    expect(within(readme).queryByText('1/1')).toBeNull();
    expect(within(readme).getByTestId('genui-review-file-done')).toBeTruthy();
  });

  it('tapping a file makes its first hunk the current one', async () => {
    await setWindow(1024);
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    expect(currentHunks()).toEqual([]);
    await fireEvent.press(screen.getByTestId('genui-review-file-README.md'));
    expect(currentHunks()).toEqual(['h4']);
    expect(screen.getByTestId('genui-review-file-README.md').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByTestId('genui-review-file-src/lib.rs').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('no list on a phone, nor for a single file', async () => {
    await setWindow(412);
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    expect(screen.queryByTestId('genui-review-files')).toBeNull();
    await setWindow(1024);
    const one = { ...reviewDetails, spec: { ...reviewDetails.spec, files: [reviewDetails.spec.files[0]] } };
    await render(<Surface surface={one} onEvent={jest.fn()} />);
    expect(screen.queryByTestId('genui-review-files')).toBeNull();
  });
});

describe('the review’s keys', () => {
  beforeEach(() => setWindow(1024));

  it('j / k move between hunks (the first when none); a / r decide and go on to the next undecided of the file', async () => {
    const onEvent = jest.fn();
    await render(<Surface surface={reviewDetails} onEvent={onEvent} />);
    await key('k');
    expect(currentHunks()).toEqual(['h1']);
    await key('j');
    await key('j');
    expect(currentHunks()).toEqual(['h3']);
    await key('j');
    await key('j');
    expect(currentHunks()).toEqual(['h4']);
    await key('k');
    await key('k');
    await key('k');
    expect(currentHunks()).toEqual(['h1']);
    await key('a');
    expect(state('h1')).toBe('Accepted');
    expect(currentHunks()).toEqual(['h3']);
    await key('r');
    expect(state('h3')).toBe('Rejected');
    expect(hardwareKeyboardSeen()).toBe(true);
    await fireEvent.press(screen.getByText('Send decisions'));
    expect(onlyPrompt(onEvent).changes).toEqual([
      { op: 'decide', hunk: 'h1', decision: 'accepted' },
      { op: 'decide', hunk: 'h3', decision: 'rejected' },
    ]);
  });

  it('a with no current hunk decides the first undecided one; Shift+A / Shift+R decide the current file', async () => {
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await key('a');
    expect(state('h1')).toBe('Accepted');
    await key('R', { shiftKey: true });
    expect([state('h1'), state('h3'), state('h4')]).toEqual(['Rejected', 'Rejected', 'Undecided']);
  });

  it('c comments the current hunk; keys typed then stay the field’s; Esc drops the comment', async () => {
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await key('c');
    expect(currentHunks()).toEqual(['h1']);
    expect(screen.queryByTestId('genui-hunk-comment-input-h1')).toBeNull();
    await key('c');
    const input = screen.getByTestId('genui-hunk-comment-input-h1');
    await fireEvent.changeText(input, 'draft');
    await key('a');
    await key('j');
    expect(state('h1')).toBe('Undecided');
    expect(currentHunks()).toEqual(['h1']);
    await key('Escape');
    expect(screen.queryByTestId('genui-hunk-comment-input-h1')).toBeNull();
    expect(screen.queryByText('draft')).toBeNull();
  });

  it('chords are not the review’s: Ctrl+A or ⌘A decide nothing', async () => {
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await key('a', { ctrlKey: true });
    await key('a', { metaKey: true });
    expect(state('h1')).toBe('Undecided');
  });

  it('read-only (no listener): j / k move, a / r / c do nothing', async () => {
    await render(<Surface surface={reviewDetails} />);
    await key('j');
    expect(currentHunks()).toEqual(['h1']);
    await key('a');
    await key('c');
    expect(state('h1')).toBe('Undecided');
    expect(screen.queryByTestId('genui-hunk-comment-input-h1')).toBeNull();
  });
});

describe('the keys module', () => {
  let app: FakeAppState;
  beforeEach(async () => {
    await setWindow(1024);
    app = fakeAppState();
  });
  afterEach(() => app.restore());

  it('acts only after a touch in the review, and never while a text field has the keyboard', async () => {
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await native('j');
    expect(currentHunks()).toEqual([]);
    await touch();
    await native('j');
    expect(currentHunks()).toEqual(['h1']);
    const focused = jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as ReturnType<typeof TextInput.State.currentlyFocusedInput>);
    await native('a');
    expect(state('h1')).toBe('Undecided');
    focused.mockRestore();
    await native('a');
    expect(state('h1')).toBe('Accepted');
  });

  it('a touch asks the module for the review’s keys; unmounting gives them back', async () => {
    const view = await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    expect(mockNative.review).toEqual([]);
    await touch();
    expect(mockNative.review).toEqual([true]);
    await native('j');
    expect(current('h1')).toBe(true);
    await native('a');
    expect(state('h1')).toBe('Accepted');
    await view.unmount();
    expect(mockNative.review).toEqual([true, false]);
  });

  it('the review touched last gets the keys, the other one none', async () => {
    await render(
      <View>
        <Surface surface={reviewDetails} onEvent={jest.fn()} />
        <Surface surface={reviewDetails} onEvent={jest.fn()} />
      </View>,
    );
    await touch(0);
    await touch(1);
    await native('j');
    expect([current('h1', 0), current('h1', 1)]).toEqual([false, true]);
    await native('A', { shift: true });
    expect([state('h1', 0), state('h1', 1)]).toEqual(['Undecided', 'Accepted']);
    expect(mockNative.review).toEqual([true]);
  });

  it('the app leaving the front gives the keys back until the review is touched again', async () => {
    await render(<Surface surface={reviewDetails} onEvent={jest.fn()} />);
    await touch();
    await app.set('background');
    expect(mockNative.review).toEqual([true, false]);
    await app.set('active');
    await native('j');
    expect(current('h1')).toBe(false);
    await touch();
    expect(mockNative.review).toEqual([true, false, true]);
    await native('j');
    expect(current('h1')).toBe(true);
  });

  it('letters typed into the composer never act on the review, even right after it was touched', async () => {
    function WithComposer() {
      const [text, setText] = useState('');
      return (
        <View>
          <Surface surface={reviewDetails} onEvent={jest.fn()} />
          <TextInput testID="composer" value={text} onChangeText={setText} />
        </View>
      );
    }
    await render(<WithComposer />);
    await touch();
    const composer = screen.getByTestId('composer');
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({} as ReturnType<typeof TextInput.State.currentlyFocusedInput>);
    await fireEvent(composer, 'focus');
    for (const k of ['j', 'k', 'a', 'r', 'c']) await native(k);
    await native('A', { shift: true });
    await native('R', { shift: true });
    await fireEvent.changeText(composer, 'jackarc');
    expect(currentHunks()).toEqual([]);
    expect(['h1', 'h2', 'h3', 'h4'].map((id) => state(id))).toEqual(['Undecided', 'Applied', 'Undecided', 'Undecided']);
    expect(screen.queryByTestId('genui-hunk-comment-input-h1')).toBeNull();
    expect(screen.getByTestId('composer').props.value).toBe('jackarc');
  });
});
