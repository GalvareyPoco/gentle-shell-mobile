import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { createGestureController } from 'react-native-gesture-handler/jest-utils';

import { Surface } from '../Surface';
import { diagramDetails, erdDetails, sequenceDetails, stateDetails, timelineDetails } from '../testing/fixtures';
import { canvasScroll, drawnScale, flatStyle, zoomDrawing } from '../testing/surface';
import { Canvas, CANVAS_BORDER, fitView, INLINE_MAX, inlineScale } from '../ui/Canvas';

const Root = ({ children }: { children: ReactNode }) => <GestureHandlerRootView>{children}</GestureHandlerRootView>;

describe('inlineScale', () => {
  it('fills the card’s width, up to 2×, and as small as the card needs to frame the whole drawing', () => {
    expect(INLINE_MAX).toBe(2);
    expect(inlineScale(1000, 800)).toBeCloseTo(0.8);
    expect(inlineScale(1000, 1500)).toBeCloseTo(1.5);
    expect(inlineScale(1000, 3000)).toBe(2);
    expect(inlineScale(1000, 300)).toBeCloseTo(0.3);
    expect(inlineScale(4000, 300)).toBeCloseTo(0.075);
    expect(inlineScale(1000, 0)).toBe(1);
  });
});

describe('the inline canvas', () => {
  const board = (w: number) => (
    <Root>
      <Canvas width={w} height={200} fit label="board">
        <View style={{ width: w, height: 200 }} />
      </Canvas>
    </Root>
  );

  // The card's width less its border: the room the drawing has.
  const inner = 800 - 2 * CANVAS_BORDER;
  const box = () => screen.getByTestId('genui-canvas-drawing').parent?.props.style as { width: number; height: number };

  it('a narrower drawing scales up to the card’s width', async () => {
    await render(board(500));
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 800, height: 240 });
    expect(drawnScale()).toBeCloseTo(inner / 500);
    expect(box().width).toBeCloseTo(inner);
    expect(box().height).toBeCloseTo((200 * inner) / 500);
    expect(canvasScroll().props.scrollEnabled).toBe(false);
  });

  it('a much narrower one stops at 2×, centred across the card’s width', async () => {
    await render(board(300));
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 800, height: 240 });
    expect(drawnScale()).toBe(2);
    expect(flatStyle({ props: { style: canvasScroll().props.contentContainerStyle } })).toMatchObject({ minWidth: inner, justifyContent: 'center' });
  });

  it('a wider drawing scales down to the card’s width', async () => {
    await render(board(1000));
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 800, height: 240 });
    expect(drawnScale()).toBeCloseTo(inner / 1000);
  });

  it('a far wider drawing scales below 60 % to frame all of it: nothing clipped, nothing to scroll, the height follows', async () => {
    await render(board(2000));
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: 400, height: 240 });
    const room = 400 - 2 * CANVAS_BORDER;
    const s = drawnScale();
    expect(s).toBeLessThan(0.6);
    expect(s).toBeCloseTo(room / 2000);
    expect(2000 * s).toBeLessThanOrEqual(room + 0.01);
    expect(box().width).toBeLessThanOrEqual(room + 0.01);
    expect(box().height).toBeCloseTo(200 * s);
    expect(canvasScroll().props.scrollEnabled).toBe(false);
  });
});

describe('every canvas kind frames its whole drawing inline', () => {
  const kinds = { diagram: diagramDetails, state: stateDetails, erd: erdDetails, sequence: sequenceDetails, timeline: timelineDetails };
  it.each(Object.entries(kinds))('%s: on a phone card the whole drawing fits the card’s width', async (_kind, details) => {
    await render(<Surface surface={details} onEvent={jest.fn()} />);
    const card = 240;
    await fireEvent.layout(screen.getByTestId('genui-canvas'), { width: card, height: 400 });
    const drawing = flatStyle(screen.getByTestId('genui-canvas-drawing')) as { width: number };
    const s = drawnScale();
    expect(drawing.width * s).toBeLessThanOrEqual(card - 2 * CANVAS_BORDER + 0.01);
    expect(canvasScroll().props.scrollEnabled).toBe(false);
  });
});

describe('fitView (canvas.rs fit_target)', () => {
  it('a small drawing shows at 100 %, centred both ways', () => {
    expect(fitView({ w: 200, h: 100 }, { w: 1000, h: 800 }, 0.6)).toEqual({ s: 1, x: 400, y: 350 });
  });

  it('a large drawing scales down to fit, with the 24-unit margin, centred on the roomier axis', () => {
    const f = fitView({ w: 1952, h: 352 }, { w: 1000, h: 800 }, 0.25)!;
    expect(f.s).toBeCloseTo(0.5);
    expect(f.x).toBeCloseTo(12);
    expect(f.y).toBeCloseTo(400 - 176 * 0.5);
  });

  it('below the floor it stays readable and starts at the content’s left edge (margin included), centred where it fits', () => {
    const f = fitView({ w: 4000, h: 300 }, { w: 1000, h: 800 }, 0.6)!;
    expect(f.s).toBe(0.6);
    expect(f.x).toBeCloseTo(24 * 0.6);
    expect(f.y).toBeCloseTo(400 - 150 * 0.6);
  });

  it('no view yet: nothing to fit', () => {
    expect(fitView({ w: 10, h: 10 }, { w: 0, h: 800 }, 0.6)).toBeNull();
  });

  it('a band kept clear at the top: the drawing fits in what is left below it', () => {
    const f = fitView({ w: 952, h: 552 }, { w: 1000, h: 800 }, 0.25, 200)!;
    expect(f.s).toBeCloseTo(1);
    expect(f.x).toBeCloseTo(24);
    expect(f.y).toBeCloseTo(200 + 24);
    const g = fitView({ w: 952, h: 1152 }, { w: 1000, h: 800 }, 0.25, 200)!;
    expect(g.s).toBeCloseTo(0.5);
    expect(g.y).toBeCloseTo(200 + 12);
    expect(g.y + 1152 * g.s).toBeLessThanOrEqual(800);
  });
});

describe('the full-screen canvas', () => {
  const board = () => (
    <Root>
      <Canvas width={600} height={400} full label="board">
        <View style={{ width: 600, height: 400 }} />
      </Canvas>
    </Root>
  );

  it('fits on open and again on every resize the user didn’t override', async () => {
    await render(board());
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 400, height: 300 });
    expect(zoomDrawing().s).toBeCloseTo(Math.min(400 / 648, 300 / 448));
    // The real size arrives later (rotation, the sheet settling): fit again.
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 800 });
    expect(zoomDrawing()).toMatchObject({ s: 1, x: 200, y: 200 });
  });

  it('once panned, a resize keeps the view; Fit fits again', async () => {
    await render(board());
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 800 });
    await fireEvent.press(screen.getByLabelText('Zoom in'));
    const zoomed = zoomDrawing();
    expect(zoomed.s).toBeCloseTo(1.4);
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 900, height: 700 });
    expect(zoomDrawing()).toEqual(zoomed);
    await fireEvent.press(screen.getByLabelText('Fit to screen'));
    expect(zoomDrawing()).toMatchObject({ s: 1, x: 150, y: 150 });
  });
});

describe('full screen opens fitted in a Modal', () => {
  const board = () => (
    <Root>
      <Canvas width={600} height={400} full label="board">
        <View style={{ width: 600, height: 400 }} />
      </Canvas>
    </Root>
  );

  it('a pan or pinch that moves nothing (before the Modal has its size) leaves the open fit on', async () => {
    await render(board());
    // Android lays a Modal's content out at 0 × 0 before its real size.
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 0, height: 0 });
    const pan = createGestureController('genui-zoom-pan');
    const pinch = createGestureController('genui-zoom-pinch');
    await act(async () => {
      pan.begin({ translationX: 0, translationY: 0 });
      pan.activate({ translationX: 0, translationY: 0 });
      pan.end({ translationX: 0, translationY: 0 });
      pinch.begin({ scale: 1, focalX: 0, focalY: 0 });
      pinch.activate({ scale: 1, focalX: 0, focalY: 0 });
      pinch.end({ scale: 1, focalX: 0, focalY: 0 });
    });
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 800 });
    expect(zoomDrawing()).toMatchObject({ s: 1, x: 200, y: 200 });
  });

  it('a pan that moved the drawing still stops the refit', async () => {
    await render(board());
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 800 });
    const pan = createGestureController('genui-zoom-pan');
    await act(async () => {
      pan.begin({ translationX: 0, translationY: 0 });
      pan.activate({ translationX: 0, translationY: 0 });
      pan.update({ translationX: 30, translationY: 10 });
      pan.end({ translationX: 30, translationY: 10 });
    });
    const moved = zoomDrawing();
    expect(moved).toMatchObject({ x: 230, y: 210 });
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 900, height: 700 });
    expect(zoomDrawing()).toEqual(moved);
  });

  it.each([
    ['the band laid out before the view', true],
    ['the view laid out before the band', false],
  ])('a diagram in the full-screen Modal opens whole below its tools (%s)', async (_order, bandFirst) => {
    await render(<Surface surface={diagramDetails} onEvent={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText(/full screen$/));
    expect(screen.getByTestId('genui-full-screen')).toBeTruthy();
    const zoom = screen.getByTestId('genui-zoom');
    const top = screen.getByTestId('genui-zoom-top');
    // First pass: the Modal at 0 × 0, the tools squeezed into no width (tall).
    await fireEvent.layout(zoom, { width: 0, height: 0 });
    await fireEvent.layout(top, { x: 8, y: 8, width: 0, height: 400 });
    // The real size: the view and the band, in either order.
    const view = { width: 412, height: 780 };
    if (bandFirst) await fireEvent.layout(top, { x: 8, y: 8, width: 396, height: 44 });
    await fireEvent.layout(zoom, view);
    if (!bandFirst) await fireEvent.layout(top, { x: 8, y: 8, width: 396, height: 44 });
    const d = zoomDrawing();
    expect(d.y).toBeGreaterThanOrEqual(52);
    expect(d.x).toBeGreaterThanOrEqual(0);
    expect(d.x + d.w * d.s).toBeLessThanOrEqual(view.width + 0.01);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(view.height + 0.01);
    // Centred in what is left below the band, as Fit would put it.
    expect(d.y - 52).toBeCloseTo(view.height - (d.y + d.h * d.s));
    const opened = zoomDrawing();
    await fireEvent.press(screen.getByLabelText('Fit to screen'));
    expect(zoomDrawing()).toEqual(opened);
  });
});

describe('full screen leaves the top overlay’s band clear', () => {
  const board = () => (
    <Root>
      <Canvas width={600} height={400} full label="board" top={<View style={{ height: 60 }} />}>
        <View style={{ width: 600, height: 400 }} />
      </Canvas>
    </Root>
  );
  const top = (height: number) => fireEvent.layout(screen.getByTestId('genui-zoom-top'), { x: 8, y: 8, width: 300, height });

  it('fits below the tools, the hint and the changes bar, and again as they grow until the user pans', async () => {
    await render(board());
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 500 });
    await top(60);
    let d = zoomDrawing();
    expect(d.y).toBeGreaterThanOrEqual(68);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(500 + 0.01);
    // The changes bar showed up: the band grew, the drawing fits again below it.
    await top(140);
    d = zoomDrawing();
    expect(d.y).toBeGreaterThanOrEqual(148);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(500 + 0.01);
    await fireEvent.press(screen.getByLabelText('Zoom in'));
    const zoomed = zoomDrawing();
    await top(60);
    expect(zoomDrawing()).toEqual(zoomed);
    await fireEvent.press(screen.getByLabelText('Fit to screen'));
    d = zoomDrawing();
    expect(d.y).toBeGreaterThanOrEqual(68);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(500 + 0.01);
  });

  it('an editable diagram opens whole below its tools', async () => {
    await render(<Surface surface={diagramDetails} onEvent={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText(/full screen$/));
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1180, height: 400 });
    await top(40);
    const d = zoomDrawing();
    expect(d.y).toBeGreaterThanOrEqual(48);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(400 + 0.01);
    expect(screen.getAllByTestId('genui-add-node').length).toBeGreaterThan(0);
  });

  it('a drawing far wider than the view still opens whole (below the readable zoom, down to the minimum)', async () => {
    await render(
      <Root>
        <Canvas width={3000} height={300} full label="board">
          <View style={{ width: 3000, height: 300 }} />
        </Canvas>
      </Root>,
    );
    await fireEvent.layout(screen.getByTestId('genui-zoom'), { width: 1000, height: 800 });
    const d = zoomDrawing();
    expect(d.x).toBeGreaterThanOrEqual(0);
    expect(d.x + d.w * d.s).toBeLessThanOrEqual(1000 + 0.01);
  });
});

describe('every canvas kind opens whole on an iPad', () => {
  const kinds = { diagram: diagramDetails, state: stateDetails, erd: erdDetails, sequence: sequenceDetails, timeline: timelineDetails };
  it.each(Object.entries(kinds))('%s: the whole drawing is in view, at 100 % at most', async (_kind, details) => {
    await render(<Surface surface={details} onEvent={jest.fn()} />);
    await fireEvent.press(screen.getByLabelText(/full screen$/));
    const view = { width: 1180, height: 760 };
    await fireEvent.layout(screen.getByTestId('genui-zoom'), view);
    const d = zoomDrawing();
    expect(d.s).toBeLessThanOrEqual(1);
    expect(d.x).toBeGreaterThanOrEqual(0);
    expect(d.y).toBeGreaterThanOrEqual(0);
    expect(d.x + d.w * d.s).toBeLessThanOrEqual(view.width + 0.01);
    expect(d.y + d.h * d.s).toBeLessThanOrEqual(view.height + 0.01);
    // Centred: the space left and right is the same.
    expect(d.x).toBeCloseTo(view.width - (d.x + d.w * d.s));
  });
});
