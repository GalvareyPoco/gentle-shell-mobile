import { act } from '@testing-library/react-native';
import { createGestureController, type GestureController } from 'react-native-gesture-handler/jest-utils';

import { dragPhase, type DragPhase, LONG_PRESS_MS } from '../ui/drag';

type Element = { props: Record<string, unknown>; parent?: Element | null };
type Point = { x: number; y: number };

const ORIGIN = 100;

type Resolved = { handlerType: string; enabled: boolean | undefined };

function gesturesOf(target: Element): { pan?: GestureController; tap?: GestureController } {
  let node: Element | null | undefined = target;
  while (node && !Array.isArray(node.props?.handlerTags)) node = node.parent;
  if (!node) throw new Error(`no gesture detector holds ${String(target.props?.testID)}`);
  const found: { pan?: GestureController; tap?: GestureController } = {};
  for (const tag of node.props.handlerTags as number[]) {
    const controller: GestureController = createGestureController({ handlerTag: tag, detectorCallbacks: {} } as never) as unknown as GestureController;
    const data = (controller as unknown as { resolveHandlerData(): Resolved }).resolveHandlerData();
    if (data.enabled === false) continue;
    if (data.handlerType === 'PanGestureHandler') found.pan = controller;
    else if (data.handlerType === 'TapGestureHandler') found.tap = controller;
  }
  return found;
}

export function finger(target: Element, local: Point = { x: 4, y: 4 }) {
  const { pan, tap } = gesturesOf(target);
  let phase: DragPhase = 'idle';
  let tapping = false;
  let at = { dx: 0, dy: 0 };
  const event = () => ({
    x: local.x + at.dx,
    y: local.y + at.dy,
    absoluteX: ORIGIN + local.x + at.dx,
    absoluteY: ORIGIN + local.y + at.dy,
    translationX: at.dx,
    translationY: at.dy,
    numberOfPointers: 1,
  });
  const run = async (step: () => void) => {
    await act(async () => {
      step();
    });
  };
  return {
    async down() {
      at = { dx: 0, dy: 0 };
      phase = dragPhase('idle', { type: 'down' });
      tapping = !!tap;
      await run(() => {
        pan?.begin(event());
        tap?.begin(event());
      });
    },
    async rest(ms = LONG_PRESS_MS + 20) {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
      if (phase !== 'pressing' || ms < LONG_PRESS_MS || !pan) return;
      phase = dragPhase(phase, { type: 'armed' });
      await run(() => {
        pan.activate(event());
        if (tapping) tap?.cancel(event());
        tapping = false;
      });
    },
    async moveTo(dx: number, dy: number) {
      at = { dx, dy };
      const was = phase;
      phase = dragPhase(phase, { type: 'move', dx, dy });
      if (phase === 'dragging') return run(() => pan?.update(event()));
      if (phase === 'scrolling' && was === 'pressing') {
        // A move before the long press: the scroll's; the item's gestures fail.
        await run(() => {
          pan?.fail(event());
          if (tapping) tap?.fail(event());
          tapping = false;
        });
      }
    },
    async up() {
      const was = phase;
      phase = dragPhase(phase, { type: 'up' });
      await run(() => {
        if (was === 'dragging') pan?.end(event());
        else if (was === 'pressing') pan?.fail(event());
        if (tapping && was === 'pressing') {
          tap?.activate(event());
          tap?.end(event());
        }
        tapping = false;
      });
    },
    async drag(dx: number, dy: number, steps = 2) {
      await this.down();
      await this.rest();
      for (let i = 1; i <= steps; i++) await this.moveTo((dx * i) / steps, (dy * i) / steps);
      await this.up();
    },
    async tap() {
      await this.down();
      await this.up();
    },
    async swipe(dx: number, dy: number) {
      await this.down();
      await this.moveTo(dx, dy);
      await this.up();
      await this.rest();
    },
  };
}

export async function tap(target: Element, local: Point = { x: 4, y: 4 }) {
  await finger(target, local).tap();
}

export async function drag(target: Element, dx: number, dy: number, local: Point = { x: 4, y: 4 }) {
  await finger(target, local).drag(dx, dy);
}

export async function touchTap(target: Element) {
  await tap(target);
}
