import { screen } from '@testing-library/react-native';

import { type Change, EVENT_COMMAND, eventPrompt, type GenUiEvent } from '../../genui/events';

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

type Host = { props: Record<string, unknown>; children?: unknown[] };

export function flatStyle(el: { props: Record<string, unknown> }): Record<string, unknown> {
  return Object.assign({}, ...[el.props.style].flat(4).filter(Boolean));
}

export function lastEvent(onEvent: jest.Mock): GenUiEvent {
  const calls = onEvent.mock.calls;
  if (calls.length === 0) throw new Error('no edit was sent');
  return calls[calls.length - 1][0] as GenUiEvent;
}

export function onlyEvent(onEvent: jest.Mock): GenUiEvent {
  expect(onEvent).toHaveBeenCalledTimes(1);
  return onEvent.mock.calls[0][0] as GenUiEvent;
}

export interface Prompt {
  id: string;
  version: number;
  changes: Change[];
  summary: string[];
  spec: any;
  note?: string;
}

export function promptOf(event: GenUiEvent): Prompt {
  const text = eventPrompt(event);
  const head = `${EVENT_COMMAND} `;
  if (!text.startsWith(head)) throw new Error(`not an event prompt: ${text}`);
  return JSON.parse(text.slice(head.length)) as Prompt;
}

export const sentPrompt = (onEvent: jest.Mock): Prompt => promptOf(lastEvent(onEvent));

export const onlyPrompt = (onEvent: jest.Mock): Prompt => promptOf(onlyEvent(onEvent));

function hosts(root: unknown, keep: (props: Record<string, unknown>) => boolean): Host[] {
  const found: Host[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const n = node as Partial<Host>;
    if (n.props && keep(n.props)) found.push(n as Host);
    for (const c of n.children ?? []) walk(c);
  };
  walk(root);
  return found;
}

export function canvasScroll(): Host {
  const [scroll] = hosts(screen.getByTestId('genui-canvas'), (p) => 'scrollEnabled' in p && 'contentContainerStyle' in p);
  if (!scroll) throw new Error('the inline canvas has no scroll');
  return scroll;
}

export const drawnScale = (): number => (screen.getByTestId('genui-canvas-drawing').props.style as { transform: { scale: number }[] }).transform[0].scale;

export function zoomDrawing() {
  const el = screen.getByTestId('genui-zoom-drawing');
  const style = el.props.style as { transform: Record<string, number>[]; width: number; height: number };
  const t = style.transform;
  return { x: t[0].translateX, y: t[1].translateY, s: t[2].scale, w: style.width, h: style.height };
}
