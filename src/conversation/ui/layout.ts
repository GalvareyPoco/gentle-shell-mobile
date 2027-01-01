import { t } from '../../i18n';
import { followsStep, itemVisible, liveTitle, stepNow, stepOpenByDefault, stepRuns, type Span } from '../steps';
import type { Item } from '../types';

export const ROW_GAP = 24;
export const CARD_GAP = 8;

export type DisplayRow =
  | { kind: 'item'; key: string; item: Item; pad: number; underLive: boolean }
  | { kind: 'run'; key: string; items: Item[]; open: boolean; pad: number; title: string | null };

export const runKey = (member: Item) => `run:${member.key}`;

export function stepFolded(item: Item, toggled: boolean): boolean {
  const open = stepOpenByDefault(item);
  return open !== null && open === toggled;
}

export function keepRows(previous: ReadonlyMap<string, DisplayRow>, next: DisplayRow[]): DisplayRow[] {
  return next.map((row) => {
    const was = previous.get(row.key);
    if (!was || was.kind !== row.kind || was.pad !== row.pad) return row;
    if (row.kind === 'item' && was.kind === 'item') return was.item === row.item && was.underLive === row.underLive ? was : row;
    if (row.kind === 'run' && was.kind === 'run') {
      if (was.open !== row.open || was.title !== row.title) return row;
      return row.title !== null || (was.items.length === row.items.length && was.items.every((item, i) => item === row.items[i])) ? was : row;
    }
    return row;
  });
}

export class RowKeeper {
  private shown = new Map<string, DisplayRow>();

  keep(next: DisplayRow[]): DisplayRow[] {
    const rows = keepRows(this.shown, next);
    this.shown = new Map(rows.map((row) => [row.key, row]));
    return rows;
  }
}

function titleNow(items: readonly Item[], run: Span, thinking: boolean, word: string): string {
  const now = liveTitle(items, run, thinking);
  return (now && ('said' in now ? now.said : stepNow(now.step))) ?? word;
}

const nothingYet = (item: Item, thinking: boolean) => item.kind === 'assistant' && item.streaming && !(thinking && item.blocks.some((b) => b.type === 'thinking' && b.text.trim()));

export function layoutRows(items: readonly Item[], isOpen: (key: string) => boolean, thinking = true, running = false, word = t('session.view.working')): DisplayRow[] {
  const rows: DisplayRow[] = [];
  const group = new Map<number, 'summary' | 'open' | 'hidden'>();
  const runs = new Map<number, Span>();
  for (const run of stepRuns(items, thinking, running)) {
    runs.set(run.start, run);
    const open = items.slice(run.start, run.end).some((item) => isOpen(runKey(item)));
    group.set(run.start, open ? 'open' : 'summary');
    if (!open) for (let m = run.start + 1; m < run.end; m++) group.set(m, 'hidden');
  }
  const card = (ix: number) => !stepFolded(items[ix], isOpen(items[ix].key));
  const padOf = (ix: number): number => {
    if (!followsStep(items, ix, thinking)) return ROW_GAP;
    const at = group.get(ix);
    const cardTop = at === undefined && card(ix);
    let previous = -1;
    for (let i = ix - 1; i >= 0; i--)
      if (itemVisible(items[i], thinking)) {
        previous = i;
        break;
      }
    const before = previous >= 0 ? group.get(previous) : undefined;
    const cardBottom = previous >= 0 && before !== 'summary' && before !== 'hidden' && card(previous);
    return cardTop || cardBottom ? CARD_GAP : 0;
  };
  let liveFrom = items.length;
  let underLine = false;
  for (let ix = 0; ix < items.length; ix++) {
    const item = items[ix];
    const run = runs.get(ix);
    if (run) {
      const live = running && run.end === items.length;
      if (live) liveFrom = ix;
      const open = group.get(ix) === 'open';
      rows.push({ kind: 'run', key: runKey(item), items: items.slice(run.start, run.end), open, pad: padOf(ix), title: live ? titleNow(items, run, thinking, word) : null });
      underLine = open;
      if (!open) continue;
    }
    if (group.get(ix) === 'hidden' || !itemVisible(item, thinking)) continue;
    const underLive = ix >= liveFrom;
    if (underLive && nothingYet(item, thinking)) continue;
    rows.push({ kind: 'item', key: item.key, item, pad: underLine ? (card(ix) ? CARD_GAP : 0) : padOf(ix), underLive });
    underLine = false;
  }
  return rows;
}
