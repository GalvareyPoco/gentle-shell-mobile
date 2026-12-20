import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { fakeBack } from '../../../shell/testBack';
import type { ToolItem, UserItem } from '../../types';
import { Expanded, ExpandedContext } from '../hooks';
import { ImageFetchContext, ImageFetches } from '../RefImage';
import { StepRow } from '../StepRow';
import { UserBubble } from '../UserBubble';

type Element = ReturnType<typeof screen.getByTestId>;

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const PNG = { mimeType: 'image/png', data: 'iVBORw0KGgo=' };

const userItem = (images: UserItem['images']): UserItem => ({ kind: 'user', key: 'u-1', text: 'look', images });
const readStep = (images: ToolItem['images']): ToolItem => ({
  kind: 'tool',
  key: 'tool-read',
  callId: 'c1',
  name: 'read',
  args: { path: '/home/me/shot.png' },
  status: 'done',
  output: 'Read image file [image/png]',
  images,
  details: null,
  durationMs: null,
});

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(() => back.restore());

const viewer = () => screen.queryByTestId('image-viewer');

async function openFirst(name = 'Open Image 1 large') {
  await act(async () => fireEvent.press(screen.getByRole('button', { name })));
}

describe('the image viewer', () => {
  it('a message’s image opens large on a tap, with its label; Close closes it', async () => {
    await render(<UserBubble item={userItem([PNG])} />);
    expect(viewer()).toBeNull();
    await openFirst();
    const shown = viewer()!;
    expect(shown).toBeTruthy();
    expect(within(shown).getByLabelText('Image 1')).toBeTruthy();
    expect(within(shown).getByRole('button', { name: 'Close image' })).toBeTruthy();
    await act(async () => fireEvent.press(within(shown).getByRole('button', { name: 'Close image' })));
    expect(viewer()).toBeNull();
  });

  it('Android Back closes it first, and only it', async () => {
    await render(<UserBubble item={userItem([PNG, PNG])} />);
    await openFirst('Open Image 2 large');
    expect(viewer()).toBeTruthy();
    let handled = false;
    await act(async () => {
      handled = back.press();
    });
    expect(handled).toBe(true);
    expect(viewer()).toBeNull();
    // Nothing left listening: the next Back is the shell's.
    expect(back.count()).toBe(0);
  });

  it('a step’s result image (a Read of an image) opens large', async () => {
    const expanded = new Expanded();
    const item = readStep([PNG]);
    await render(
      <ExpandedContext.Provider value={expanded}>
        <StepRow item={item} />
      </ExpandedContext.Provider>,
    );
    if (!screen.queryByRole('button', { name: 'Open Image 1 large' })) await act(async () => expanded.toggle(item.key));
    await openFirst();
    expect(viewer()).toBeTruthy();
  });

  it('an image fetched by reference opens large once it came; one the server no longer has does not', async () => {
    const fetches = new ImageFetches(async (ref) => (ref === 'img-1' ? PNG : null));
    await render(
      <ImageFetchContext.Provider value={fetches}>
        <UserBubble item={userItem([{ mimeType: 'image/png', ref: 'img-1' }, { mimeType: 'image/png', ref: 'gone' }])} />
      </ImageFetchContext.Provider>,
    );
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: 'Open Image 2 large' })).toBeNull();
    await openFirst();
    expect(viewer()).toBeTruthy();
  });
});

describe('zooming in the viewer', () => {
  const surface = () => screen.getByTestId('image-viewer-zoom');
  const zoomText = () => (surface().props.accessibilityValue as { text: string }).text;
  const touch = (x: number, y: number) => ({ pageX: x, pageY: y, locationX: x, locationY: y });
  const event = (touches: ReturnType<typeof touch>[], timestamp: number, changed = touches) => ({ nativeEvent: { touches, changedTouches: changed, timestamp, pageX: changed[0].pageX, pageY: changed[0].pageY } });

  async function shown() {
    await render(<UserBubble item={userItem([PNG])} />);
    await openFirst();
    await act(async () => fireEvent(surface(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } } }));
  }

  async function tap(target: Element, x: number, y: number, at: number) {
    await act(async () => {
      fireEvent(target, 'responderGrant', event([touch(x, y)], at));
      fireEvent(target, 'responderRelease', event([], at + 50, [touch(x, y)]));
    });
  }

  it('starts at 100 %; a double tap zooms in, another zooms back out', async () => {
    await shown();
    expect(zoomText()).toBe('Zoom 100%');
    await tap(surface(), 150, 200, 1000);
    await tap(surface(), 150, 200, 1200);
    expect(zoomText()).toBe('Zoom 250%');
    await tap(surface(), 150, 200, 3000);
    await tap(surface(), 150, 200, 3200);
    expect(zoomText()).toBe('Zoom 100%');
  });

  it('two taps far apart in time are no double tap', async () => {
    await shown();
    await tap(surface(), 150, 200, 1000);
    await tap(surface(), 150, 200, 2000);
    expect(zoomText()).toBe('Zoom 100%');
  });

  it('a pinch zooms by the fingers’ spread', async () => {
    await shown();
    await act(async () => {
      fireEvent(surface(), 'responderGrant', event([touch(100, 200)], 1000));
      fireEvent(surface(), 'responderMove', event([touch(100, 200), touch(200, 200)], 1010));
      fireEvent(surface(), 'responderMove', event([touch(50, 200), touch(250, 200)], 1100));
      fireEvent(surface(), 'responderRelease', event([], 1200, [touch(50, 200)]));
    });
    expect(zoomText()).toBe('Zoom 200%');
  });

  it('a screen reader zooms in and out with the adjust actions', async () => {
    await shown();
    await act(async () => fireEvent(surface(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } }));
    expect(zoomText()).toBe('Zoom 150%');
    await act(async () => fireEvent(surface(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } }));
    expect(zoomText()).toBe('Zoom 100%');
  });
});
