import { act } from '@testing-library/react-native';
import { createGestureController, type GestureController } from 'react-native-gesture-handler/jest-utils';

type Element = { props: Record<string, unknown>; parent?: Element | null };

const HELD = { x: 4, y: 4, absoluteX: 104, absoluteY: 104, duration: 500, numberOfPointers: 1 };

export async function hold(target: Element): Promise<void> {
  for (let node: Element | null | undefined = target; node; node = node.parent) {
    const tags = node.props?.handlerTags;
    if (!Array.isArray(tags)) continue;
    for (const tag of tags as number[]) {
      const finger = createGestureController({ handlerTag: tag, detectorCallbacks: {} } as never) as unknown as GestureController;
      const { handlerType, enabled } = (finger as unknown as { resolveHandlerData(): { handlerType: string; enabled?: boolean } }).resolveHandlerData();
      if (handlerType !== 'LongPressGestureHandler' || enabled === false) continue;
      await act(async () => {
        finger.begin(HELD);
        finger.activate(HELD);
        finger.end(HELD);
      });
      return;
    }
  }
  throw new Error(`nothing answers a long press on ${String(target.props?.testID)}`);
}
