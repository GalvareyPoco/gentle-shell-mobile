import { t, type PluralKey, type TextKey } from '../i18n';
import { firstLine, summarize } from './tools';
import type { AssistantItem, Block, Item, ToolItem, ToolStatus } from './types';
import { basename } from './ui/format';

const NOTE_MAX = 300;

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

export const endedEarly = (status: ToolStatus): boolean => status === 'failed' || status === 'stopped';

function groupable(item: Item): item is ToolItem {
  return item.kind === 'tool' && !endedEarly(item.status) && item.images.length === 0 && item.name !== GENUI_TOOL;
}

function written(blocks: readonly Block[]): number {
  let count = 0;
  for (const block of blocks) if (block.type === 'text') count += [...block.text.trim().slice(0, 2 * NOTE_MAX + 1)].length;
  return count;
}

function note(item: Item): boolean {
  if (item.kind !== 'assistant' || item.error) return false;
  return item.streaming || (item.blocks.some((b) => b.type === 'toolCall') && written(item.blocks) <= NOTE_MAX);
}

export function itemVisible(item: Item, thinking = true): boolean {
  if (item.kind !== 'assistant') return true;
  return (
    item.streaming ||
    !!item.error ||
    item.blocks.some((b) => (b.type === 'text' || (thinking && b.type === 'thinking')) && b.text.trim() !== '')
  );
}

const inRun = (item: Item, thinking: boolean) => groupable(item) || note(item) || !itemVisible(item, thinking);

export interface Span {
  start: number;
  end: number;
}

export function stepRuns(items: readonly Item[], thinking = true, running = false): Span[] {
  const runs: Span[] = [];
  for (let start = 0; start < items.length; ) {
    let end = start;
    let steps = 0;
    let shown = 0;
    for (; end < items.length && inRun(items[end], thinking); end++) {
      if (groupable(items[end])) steps++;
      if (itemVisible(items[end], thinking)) shown++;
    }
    const live = running && end === items.length;
    if (live ? shown > 0 : steps > 0 && shown > 1) runs.push({ start, end });
    start = Math.max(end, start + 1);
  }
  return runs;
}

export function liveRun(items: readonly Item[], thinking: boolean, running: boolean): Span | null {
  if (!running) return null;
  const end = items.length;
  let start = end;
  while (start > 0 && inRun(items[start - 1], thinking)) start--;
  return items.slice(start).some((item) => itemVisible(item, thinking)) ? { start, end } : null;
}

export type LiveTitle = { said: string } | { step: ToolItem };

export function liveTitle(items: readonly Item[], run: Span, thinking: boolean): LiveTitle | null {
  const latest = (of: (block: Block, item: AssistantItem) => string | null): LiveTitle | null => {
    for (let i = run.end - 1; i >= run.start; i--) {
      const item = items[i];
      if (item.kind !== 'assistant') continue;
      for (let b = item.blocks.length - 1; b >= 0; b--) {
        const said = of(item.blocks[b], item);
        if (said) return { said };
      }
    }
    return null;
  };
  const words =
    latest((block, item) => (block.type === 'text' ? opening(block.text, item.streaming) : null)) ??
    (thinking ? latest((block) => (block.type === 'thinking' ? heading(block.text) : null)) : null);
  if (words) return words;
  for (let i = run.end - 1; i >= run.start; i--) {
    const item = items[i];
    if (groupable(item)) return { step: item };
  }
  return null;
}

function opening(text: string, streaming: boolean): string | null {
  const body = text.trimStart();
  const lineEnd = body.indexOf('\n');
  const line = (lineEnd < 0 ? body : body.slice(0, lineEnd)).replace(/^[#>\-* ]+/, '');
  const stop = line.search(/[.!?:…]\s/);
  if (streaming && stop < 0 && lineEnd < 0) return null;
  const sentence = stop < 0 ? line : line.slice(0, stop + 1);
  return sentence.replace(/\*\*|`/g, '').trim().replace(/[.:…]+$/, '').trimEnd() || null;
}

function heading(text: string): string | null {
  for (const line of text.split('\n').reverse()) {
    const inner = /^\*\*(.+)\*\*$/.exec(line.trim())?.[1].trim();
    if (inner && !inner.includes('**')) return inner;
  }
  return null;
}

const NOW: Record<StepKind, TextKey> = {
  read: 'session.steps.now.read',
  search: 'session.steps.now.search',
  edit: 'session.steps.now.edit',
  command: 'session.steps.now.command',
  delegate: 'session.steps.now.delegate',
  web: 'session.steps.now.web',
  other: 'session.steps.now.tool',
};

export function stepNow(item: ToolItem): string | null {
  const kind = stepKindOf(item.name);
  const args = item.args || {};
  const described = typeof args.description === 'string' ? args.description.trim() : '';
  if (kind === 'command' && described) return firstLine(described, 80);
  const { title, subject } = summarize(item.name, args, item.details);
  const at = kind === 'read' || kind === 'edit' ? basename(subject) : kind === 'other' ? title : subject;
  return at || kind === 'delegate' ? t(NOW[kind], at) : null;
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
  if (item.kind === 'tool') return item.name === GENUI_TOOL ? null : endedEarly(item.status) || item.images.length > 0;
  if (item.kind === 'custom') return item.customType === 'gentle-ui.event' ? null : false;
  return null;
}

export function followsStep(items: readonly Item[], ix: number, thinking = true): boolean {
  const isStep = (item: Item) => stepOpenByDefault(item) !== null;
  if (!items[ix] || !isStep(items[ix])) return false;
  for (let i = ix - 1; i >= 0; i--) if (itemVisible(items[i], thinking)) return isStep(items[i]);
  return false;
}
