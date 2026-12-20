import type { GenUiSurface, SurfaceKind } from './types';

export const EVENT_COMMAND = '/gentle-ui:event';

export type Change = { op: string } & Record<string, unknown>;

export interface GenUiEvent {
  id: string;
  version: number;
  /** Not sent: the extension knows each id's kind. For the parent's use. */
  kind: SurfaceKind;
  changes: Change[];
  summary: string[];
  spec: unknown;
  note?: string;
}

export type OnEvent = (event: GenUiEvent) => void | Promise<unknown>;

export function makeEvent(surface: Pick<GenUiSurface, 'id' | 'version' | 'kind'>, changes: Change[], summary: string[], spec: unknown): GenUiEvent {
  return { id: surface.id, version: surface.version, kind: surface.kind, changes, summary, spec };
}

export function withNote(event: GenUiEvent, note: string | null | undefined): GenUiEvent {
  const text = (note ?? '').trim();
  if (!text) return event;
  return { ...event, note: text };
}

export function eventPrompt(event: GenUiEvent): string {
  const { id, version, changes, summary, spec } = event;
  const note = (event.note ?? '').trim();
  return `${EVENT_COMMAND} ${JSON.stringify(note ? { id, version, changes, summary, spec, note } : { id, version, changes, summary, spec })}`;
}
