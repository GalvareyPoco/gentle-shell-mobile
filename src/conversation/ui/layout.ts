import { followsStep, itemVisible, stepOpenByDefault, stepRun } from '../steps';
import type { Item } from '../types';

export const ROW_GAP = 24;
export const CARD_GAP = 8;

export type DisplayRow =
  | { kind: 'item'; key: string; item: Item; pad: number }
  | { kind: 'run'; key: string; items: Item[]; open: boolean; pad: number };

export const runKey = (first: Item) => `run:${first.key}`;

export function stepFolded(item: Item, toggled: boolean): boolean {
  const open = stepOpenByDefault(item);
  return open !== null && open === toggled;
}

/**
 * The rows again, each one that did not change kept as the same object as `previous` had it (same
 * kind, item or run members `===`, pad and fold), so a memoized row and the list's cell skip it.
 */
export function keepRows(previous: ReadonlyMap<string, DisplayRow>, next: DisplayRow[]): DisplayRow[] {
  return next.map((row) => {
    const was = previous.get(row.key);
    if (!was || was.kind !== row.kind || was.pad !== row.pad) return row;
    if (row.kind === 'item' && was.kind === 'item') return was.item === row.item ? was : row;
    if (row.kind === 'run' && was.kind === 'run') {
      return was.open === row.open && was.items.length === row.items.length && was.items.every((item, i) => item === row.items[i]) ? was : row;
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

export function layoutRows(items: readonly Item[], isOpen: (key: string) => boolean, thinking = true): DisplayRow[] {
  const rows: DisplayRow[] = [];
  const group = new Map<number, 'summary' | 'open' | 'hidden'>();
  for (let ix = 0; ix < items.length; ) {
    const run = stepRun(items, ix, thinking);
    if (!run) {
      ix++;
      continue;
    }
    const open = isOpen(runKey(items[run.start]));
    group.set(run.start, open ? 'open' : 'summary');
    if (!open) for (let m = run.start + 1; m < run.end; m++) group.set(m, 'hidden');
    ix = run.end;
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
  for (let ix = 0; ix < items.length; ix++) {
    const item = items[ix];
    const at = group.get(ix);
    if (at === 'hidden' || !itemVisible(item, thinking)) continue;
    if (at === 'summary' || at === 'open') {
      const run = stepRun(items, ix, thinking)!;
      const members = items.slice(run.start, run.end);
      rows.push({ kind: 'run', key: runKey(item), items: members, open: at === 'open', pad: padOf(ix) });
      if (at === 'open') rows.push({ kind: 'item', key: item.key, item, pad: card(ix) ? CARD_GAP : 0 });
      continue;
    }
    rows.push({ kind: 'item', key: item.key, item, pad: padOf(ix) });
  }
  return rows;
}
