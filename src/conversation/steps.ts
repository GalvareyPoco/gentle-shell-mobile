import { t, type PluralKey } from '../i18n';
import type { Item } from './types';

export type StepKind = 'read' | 'search' | 'edit' | 'command' | 'delegate' | 'web' | 'other';

export function stepKindOf(name: string): StepKind {
  switch (name) {
    case 'read':
      return 'read';
    case 'grep':
    case 'find':
    case 'ls':
      return 'search';
    case 'edit':
    case 'write':
      return 'edit';
    case 'bash':
    case 'bash_background':
    case 'monitor':
    case 'codemode':
      return 'command';
  }
  if (name.startsWith('subagent')) return 'delegate';
  if (name.includes('search')) return 'search';
  if (name.startsWith('web') || name.includes('fetch') || name.includes('browser')) return 'web';
  return 'other';
}

const LABELS: Record<StepKind, PluralKey> = {
  read: 'session.steps.read',
  search: 'session.steps.search',
  edit: 'session.steps.edit',
  command: 'session.steps.command',
  delegate: 'session.steps.delegate',
  web: 'session.steps.web',
  other: 'session.steps.tool',
};

export function runLabel(kind: StepKind, count: number): string {
  return t.n(LABELS[kind], count);
}

export const GENUI_TOOL = 'gentle_ui';

/**
 * A tool step that finished and folds to its quiet line (no pictures to show, not the generative-UI
 * tool).
 */
export function groupable(item: Item): boolean {
  return item.kind === 'tool' && item.status === 'done' && item.images.length === 0 && item.name !== GENUI_TOOL;
}

export function itemVisible(item: Item, thinking = true): boolean {
  if (item.kind !== 'assistant') return true;
  return (
    item.streaming ||
    !!item.error ||
    item.blocks.some((b) => (b.type === 'text' || (thinking && b.type === 'thinking')) && b.text.trim() !== '')
  );
}

const inRun = (item: Item, thinking: boolean) => groupable(item) || !itemVisible(item, thinking);

export interface Span {
  start: number;
  end: number;
}

/**
 * The run of groupable steps around item `ix`, from its first groupable item to just past its last,
 * flowing across items that show nothing (with `thinking` shown or hidden).
 */
export function stepRun(items: readonly Item[], ix: number, thinking = true): Span | null {
  const at = items[ix];
  if (!at || !inRun(at, thinking)) return null;
  let lo = ix;
  while (lo > 0 && inRun(items[lo - 1], thinking)) lo--;
  let hi = ix;
  while (hi < items.length && inRun(items[hi], thinking)) hi++;
  let start = -1;
  let end = -1;
  let count = 0;
  for (let i = lo; i < hi; i++) {
    if (!groupable(items[i])) continue;
    if (start < 0) start = i;
    end = i + 1;
    count++;
  }
  return count >= 2 && ix >= start && ix < end ? { start, end } : null;
}

export function runSummary(items: readonly Item[], run: Span): [StepKind, number][] {
  const counts: [StepKind, number][] = [];
  for (const item of items.slice(run.start, run.end)) {
    if (item.kind !== 'tool') continue;
    const kind = stepKindOf(item.name);
    const known = counts.find(([k]) => k === kind);
    if (known) known[1] += 1;
    else counts.push([kind, 1]);
  }
  return counts;
}

export function stepOpenByDefault(item: Item): boolean | null {
  if (item.kind === 'tool') return item.name === GENUI_TOOL ? null : item.status === 'failed' || item.images.length > 0;
  if (item.kind === 'custom') return item.customType === 'gentle-ui.event' ? null : false;
  return null;
}

export function followsStep(items: readonly Item[], ix: number, thinking = true): boolean {
  const isStep = (item: Item) => stepOpenByDefault(item) !== null;
  if (!items[ix] || !isStep(items[ix])) return false;
  for (let i = ix - 1; i >= 0; i--) if (itemVisible(items[i], thinking)) return isStep(items[i]);
  return false;
}
