import { CONVERSATION_MIN, windowClass } from '../shell/layout';

export const CARD = {
  width: 560,
  height: 380,
  dockWidth: 480,
  minWidth: 320,
  minHeight: 220,
  margin: 16,
  chrome: 44 + 44,
} as const;

export type Placement = { kind: 'sheet' } | { kind: 'floating'; width: number; height: number } | { kind: 'docked'; width: number };

export function cardPlacement(window: { width: number; height: number }, docked: boolean, occupied: number): Placement {
  if (windowClass(window.width) === 'compact') return { kind: 'sheet' };
  if (docked) {
    const room = window.width - occupied - CONVERSATION_MIN;
    if (room >= CARD.minWidth) return { kind: 'docked', width: Math.min(CARD.dockWidth, room) };
  }
  return {
    kind: 'floating',
    width: Math.max(CARD.minWidth, Math.min(CARD.width, window.width - 2 * CARD.margin)),
    height: Math.max(CARD.minHeight, Math.min(CARD.height, window.height - CARD.chrome - 2 * CARD.margin)),
  };
}
