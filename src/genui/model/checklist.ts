import type { Change, GenUiEvent } from '../events';
import type { ChecklistItem, ChecklistSpec, ItemStatus, SurfaceOf } from '../types';
import { arr, clip, cloneJson, isObject, listNames, plural, str } from '../util';
import { changeEvent, type Editable } from './diagram';
import { freshId } from './kanban';

export type Checklist = Pick<SurfaceOf<'checklist'>, 'id' | 'version' | 'kind' | 'spec'>;

export const STATUS_MARK: Record<ItemStatus, string> = { done: '✓', running: '◐', failed: '✕', skipped: '–', pending: '' };

const STATUSES = new Set(['pending', 'running', 'done', 'failed', 'skipped']);

const MAX_ITEM_LABEL = 200;

export const statusOf = (item: Partial<ChecklistItem>): ItemStatus =>
  typeof item.status === 'string' && STATUSES.has(item.status) ? item.status : item.done ? 'done' : 'pending';

export function flatItems(items: unknown): ChecklistItem[] {
  return arr<ChecklistItem>(items).flatMap((i) => (i ? [i, ...flatItems(i.items)] : []));
}

export function normalList(spec: ChecklistSpec): ChecklistSpec {
  const seen = new Set<string>();
  const read = (raw: unknown): ChecklistItem | null => {
    const obj: Record<string, unknown> = typeof raw === 'string' ? { label: raw } : isObject(raw) ? cloneJson(raw) : {};
    if (typeof raw !== 'string' && !isObject(raw)) return null;
    const label = str(obj.label ?? obj.text ?? obj.id).trim();
    if (!label) return null;
    const id = obj.id != null ? str(obj.id) : freshId(label, 'item', (x) => seen.has(x));
    if (seen.has(id)) return null;
    seen.add(id);
    delete obj.text;
    const item = { ...obj, id, label: clip(label, MAX_ITEM_LABEL) } as ChecklistItem;
    if (obj.items !== undefined) {
      const subs = arr(obj.items).flatMap((s) => read(s) ?? []);
      if (subs.length) item.items = subs;
      else delete item.items;
    }
    return item;
  };
  return { ...cloneJson(spec), items: arr(spec.items).flatMap((i) => read(i) ?? []) };
}

export function counted(spec: ChecklistSpec): ChecklistItem[] {
  return arr<ChecklistItem>(spec.items).flatMap((i) => (i ? [i, ...arr<ChecklistItem>(i.items)] : []));
}

export const steps = (spec: ChecklistSpec): ChecklistItem[] => flatItems(spec.items).filter((i) => !arr(i.items).length);

export const nextStep = (spec: ChecklistSpec): ChecklistItem | undefined => steps(spec).find((i) => statusOf(i) === 'pending');

export const runningItem = (spec: ChecklistSpec): ChecklistItem | undefined => flatItems(spec.items).find((i) => statusOf(i) === 'running');

export function runMode(spec: ChecklistSpec): 'idle' | 'all' | 'step' | null {
  const run = spec.run;
  if (run === true || run === 'idle') return 'idle';
  if (run === 'all' || run === 'step') return run;
  return null;
}

const quoted = (item: ChecklistItem | undefined, id: string) => `“${clip(str(item?.label ?? id), 60)}”`;

const find = (spec: ChecklistSpec, id: string) => flatItems(spec.items).find((i) => i.id === id);

export function placeOf(spec: ChecklistSpec, id: string): { parent: string | null; index: number } | null {
  const items = arr<ChecklistItem>(spec.items);
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === id) return { parent: null, index: i };
    const j = arr<ChecklistItem>(items[i].items).findIndex((s) => s.id === id);
    if (j >= 0) return { parent: items[i].id, index: j };
  }
  return null;
}

export function idsUnder(spec: ChecklistSpec, parent: string | null): string[] {
  const items = arr<ChecklistItem>(spec.items);
  const list = parent == null ? items : arr<ChecklistItem>(items.find((i) => i.id === parent)?.items);
  return list.map((i) => i.id);
}

export function movedIds(spec: ChecklistSpec, id: string, parent: string | null, index: number): string[] {
  const ids = idsUnder(spec, parent).filter((i) => i !== id);
  ids.splice(Math.max(0, Math.min(index, ids.length)), 0, id);
  return ids;
}

export type ListChange =
  | { op: 'toggle'; item: string; done: boolean }
  | { op: 'edit'; item: string; label?: string; note?: string | null }
  | { op: 'add'; item: ChecklistItem; parent: string | null }
  | { op: 'remove'; item: string }
  | { op: 'order'; parent: string | null; items: string[] }
  | { op: 'status'; item: string; status: ItemStatus }
  | { op: 'run_mode'; on: boolean }
  | { op: 'run'; mode: 'all' | 'step'; item: string | null }
  | { op: 'stop' };

const plain = (status: ItemStatus) => status === 'pending' || status === 'done';
const noteOf = (item: ChecklistItem): string | null => (item.note == null || item.note === '' ? null : str(item.note));

function flat(spec: ChecklistSpec): [string | null, ChecklistItem][] {
  return arr<ChecklistItem>(spec.items).flatMap((top) => [[null, top] as [string | null, ChecklistItem], ...arr<ChecklistItem>(top.items).map((s) => [top.id, s] as [string | null, ChecklistItem])]);
}

function itemValue(item: ChecklistItem): ChecklistItem {
  const status = statusOf(item);
  const out: ChecklistItem = { id: item.id, label: item.label, done: status === 'done' };
  if (!plain(status)) out.status = status;
  if (noteOf(item) != null) out.note = str(item.note);
  if (item.ref != null) out.ref = cloneJson(item.ref);
  return out;
}

function applyList(spec: ChecklistSpec, change: ListChange): ChecklistSpec | string {
  const unknown = (id: string) => `unknown item "${id}"`;
  const next = normalList(spec);
  const item = (id: string) => find(next, id);
  switch (change.op) {
    case 'toggle': {
      const it = item(change.item);
      if (!it) return unknown(change.item);
      it.done = change.done;
      it.status = change.done ? 'done' : 'pending';
      return next;
    }
    case 'status': {
      const it = item(change.item);
      if (!it) return unknown(change.item);
      if (change.status === 'pending') delete it.status;
      else it.status = change.status;
      it.done = change.status === 'done';
      return next;
    }
    case 'run_mode':
      if (change.on) next.run = runMode(next) ?? 'idle';
      else delete next.run;
      return next;
    case 'run': {
      if (change.item != null) {
        const it = item(change.item);
        if (!it) return unknown(change.item);
        it.status = 'running';
      }
      next.run = change.mode;
      return next;
    }
    case 'stop':
      if (runMode(next) != null) next.run = 'idle';
      return next;
    case 'edit': {
      const it = item(change.item);
      if (!it) return unknown(change.item);
      if (change.label !== undefined) {
        const label = change.label.trim();
        if (!label) return 'an item needs a label';
        it.label = clip(label, MAX_ITEM_LABEL);
      }
      if (change.note !== undefined) {
        const note = change.note?.trim();
        if (note) it.note = note;
        else delete it.note;
      }
      return next;
    }
    case 'add': {
      const added = cloneJson(change.item);
      if (!str(added.id).trim() || !str(added.label).trim()) return 'a new item needs an id and a label';
      if (item(added.id)) return `item "${added.id}" already exists`;
      const top = arr<ChecklistItem>(next.items);
      if (change.parent == null) {
        next.items = [...top, added];
        return next;
      }
      const owner = top.find((i) => i.id === change.parent);
      if (!owner) return `"${change.parent}" is not a top-level item`;
      if (arr(added.items).length) return "a sub-item can't have its own items";
      owner.items = [...arr<ChecklistItem>(owner.items), added];
      return next;
    }
    case 'remove': {
      if (!item(change.item)) return unknown(change.item);
      next.items = arr<ChecklistItem>(next.items)
        .filter((i) => i.id !== change.item)
        .map((i) => (arr<ChecklistItem>(i.items).some((s) => s.id === change.item) ? { ...i, items: arr<ChecklistItem>(i.items).filter((s) => s.id !== change.item) } : i));
      for (const t of arr<ChecklistItem>(next.items)) if (Array.isArray(t.items) && !t.items.length) delete t.items;
      return next;
    }
    case 'order':
      return applyOrder(next, change.parent, change.items);
  }
}

function applyOrder(before: ChecklistSpec, parent: string | null, items: readonly string[]): ChecklistSpec | string {
  const missing = items.find((id) => !find(before, id));
  if (missing) return `unknown item "${missing}"`;
  if (parent != null) {
    if (items.includes(parent)) return `"${parent}" can't go under itself`;
    if (!arr<ChecklistItem>(before.items).some((t) => t.id === parent)) return `"${parent}" is not a top-level item`;
    const nested = items.map((id) => find(before, id)).find((i) => arr(i?.items).length);
    if (nested) return `"${nested.label}" has sub-items, so it can't become one`;
  }
  const next = cloneJson(before);
  const top = arr<ChecklistItem>(next.items);
  const take = (id: string): ChecklistItem | null => {
    const i = top.findIndex((t) => t.id === id);
    if (i >= 0) return top.splice(i, 1)[0];
    for (const t of top) {
      const j = arr<ChecklistItem>(t.items).findIndex((s) => s.id === id);
      if (j >= 0) return arr<ChecklistItem>(t.items).splice(j, 1)[0];
    }
    return null;
  };
  // Listed sub-items first, so a listed parent taken out doesn't carry one of them away.
  const subsFirst = [...items].sort((a, b) => Number(placeOf(before, b)?.parent != null) - Number(placeOf(before, a)?.parent != null));
  const found = new Map<string, ChecklistItem>();
  for (const id of subsFirst) {
    const it = take(id);
    if (it) found.set(id, it);
  }
  const taken = items.flatMap((id) => found.get(id) ?? []);
  if (parent == null) {
    next.items = [...taken, ...top];
  } else {
    const owner = top.find((t) => t.id === parent);
    if (owner) owner.items = [...taken, ...arr<ChecklistItem>(owner.items)];
    next.items = top;
  }
  for (const t of arr<ChecklistItem>(next.items)) if (Array.isArray(t.items) && !t.items.length) delete t.items;
  return next;
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function diffList(old: ChecklistSpec, now: ChecklistSpec): ListChange[] {
  const changes: ListChange[] = [];
  let sim = normalList(old);
  const step = (change: ListChange) => {
    const r = applyList(sim, change);
    if (typeof r !== 'string') sim = r;
    changes.push(change);
  };
  const was = runMode(old);
  const is = runMode(now);
  if (was == null && is === 'idle') step({ op: 'run_mode', on: true });
  else if (was != null && is == null) step({ op: 'run_mode', on: false });
  const started =
    flatItems(now.items).find((i) => {
      if (statusOf(i) !== 'running') return false;
      const before = find(old, i.id);
      return !before || statusOf(before) !== 'running';
    })?.id ?? null;
  let run: ListChange | null = null;
  if ((is === 'all' || is === 'step') && (was !== is || started != null)) run = { op: 'run', mode: is, item: started };
  else if (is === 'idle' && (was === 'all' || was === 'step')) run = { op: 'stop' };
  const startedStep = run?.op === 'run' ? started : null;
  for (const [parent, item] of flat(now)) if (!find(old, item.id)) step({ op: 'add', item: itemValue(item), parent });
  for (const parent of [null, ...arr<ChecklistItem>(now.items).map((i) => i.id)]) {
    const wanted = idsUnder(now, parent);
    const held = idsUnder(sim, parent).filter((id) => (placeOf(now, id)?.parent ?? null) === parent && placeOf(now, id) != null);
    if (!sameIds(held, wanted)) step({ op: 'order', parent, items: wanted });
  }
  for (const [parent, item] of flat(old)) {
    const parentGone = parent != null && !find(now, parent);
    if (!find(now, item.id) && !(parentGone && !find(sim, item.id))) step({ op: 'remove', item: item.id });
  }
  const toggles: ListChange[] = [];
  for (const [, item] of flat(now)) {
    const before = find(sim, item.id);
    if (!before) continue;
    if (str(before.label) !== str(item.label) || noteOf(before) !== noteOf(item)) {
      const edit: ListChange = { op: 'edit', item: item.id };
      if (str(before.label) !== str(item.label)) edit.label = str(item.label);
      if (noteOf(before) !== noteOf(item)) edit.note = noteOf(item);
      changes.push(edit);
    }
    const from = statusOf(before);
    const to = statusOf(item);
    if (from !== to) {
      if (plain(from) && plain(to)) toggles.push({ op: 'toggle', item: item.id, done: to === 'done' });
      else if (startedStep !== item.id) toggles.push({ op: 'status', item: item.id, status: to });
    }
  }
  changes.push(...toggles);
  if (run) changes.push(run);
  return changes;
}

function describeList(change: ListChange, before: ChecklistSpec, after: ChecklistSpec): string {
  const name = (id: string) => quoted(find(after, id) ?? find(before, id), id);
  switch (change.op) {
    case 'toggle':
      return `${change.done ? 'checked' : 'unchecked'} ${name(change.item)}`;
    case 'edit': {
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed “${str(find(before, change.item)?.label ?? change.item)}” to “${change.label}”`);
      if (change.note !== undefined) parts.push(change.note ? `updated the note on ${name(change.item)}` : `cleared the note on ${name(change.item)}`);
      return parts.join(', ');
    }
    case 'add':
      return change.parent != null ? `added ${name(change.item.id)} under ${name(change.parent)}` : `added ${name(change.item.id)}`;
    case 'remove': {
      const subs = arr(find(before, change.item)?.items).length;
      return subs ? `removed ${name(change.item)} (and its ${plural(subs, 'sub-item', 'sub-items')})` : `removed ${name(change.item)}`;
    }
    case 'order': {
      const moved = change.items.filter((id) => (placeOf(before, id)?.parent ?? null) !== change.parent).map(name);
      const place = change.parent != null ? `under ${name(change.parent)}` : 'to the top level';
      if (moved.length) return `moved ${listNames(moved, 5)} ${place}`;
      return change.parent != null ? `reordered the items under ${name(change.parent)}` : 'reordered the list';
    }
    case 'status':
      if (change.status === 'skipped') return `skipped ${name(change.item)}`;
      if (change.status === 'pending') return `set ${name(change.item)} back to pending`;
      return `marked ${name(change.item)} as ${change.status}`;
    case 'run_mode':
      return change.on ? 'turned on Run plan' : 'turned off Run plan';
    case 'run': {
      if (change.item == null) return 'ran the plan';
      const n = steps(after).findIndex((s) => s.id === change.item) + 1;
      const label = `step ${n} ${name(change.item)}`;
      return change.mode === 'step' ? `asked the agent to do ${label} next` : `ran the plan from ${label}`;
    }
    case 'stop':
      return 'stopped the plan';
  }
}

export const listKind: Editable<ChecklistSpec, ListChange> = {
  diff: diffList,
  apply: applyList,
  changeValue: (change) => cloneJson(change) as Change,
  describe: describeList,
  toValue: (spec) => spec,
};

export const toggleChange = (id: string, done: boolean): ListChange => ({ op: 'toggle', item: id, done });

export const skipChange = (id: string, skip: boolean): ListChange => ({ op: 'status', item: id, status: skip ? 'skipped' : 'pending' });

export function runChange(spec: ChecklistSpec, mode: 'all' | 'step'): ListChange {
  return { op: 'run', mode, item: nextStep(spec)?.id ?? null };
}

export function renameChange(spec: ChecklistSpec, id: string, label: string): ListChange | null {
  const item = find(spec, id);
  const clean = label.trim();
  if (!item || !clean || clean === item.label) return null;
  return { op: 'edit', item: id, label: clean };
}

export function addChange(spec: ChecklistSpec, label: string, parent: string | null): ListChange | null {
  const clean = clip(label.trim(), MAX_ITEM_LABEL);
  if (!clean || (parent != null && !arr<ChecklistItem>(spec.items).some((i) => i.id === parent))) return null;
  const all = flatItems(spec.items);
  const id = freshId(clean, 'item', (x) => all.some((i) => i.id === x));
  return { op: 'add', item: { id, label: clean, done: false }, parent };
}

export function indentChange(spec: ChecklistSpec, id: string): ListChange | null {
  const place = placeOf(spec, id);
  if (!place || place.parent != null || place.index === 0) return null;
  const item = arr<ChecklistItem>(spec.items)[place.index];
  if (arr(item.items).length) return null;
  const previous = arr<ChecklistItem>(spec.items)[place.index - 1];
  return { op: 'order', parent: previous.id, items: [...idsUnder(spec, previous.id), id] };
}

export function outdentChange(spec: ChecklistSpec, id: string): ListChange | null {
  const place = placeOf(spec, id);
  if (!place || place.parent == null) return null;
  const at = (placeOf(spec, place.parent)?.index ?? -1) + 1;
  return { op: 'order', parent: null, items: movedIds(spec, id, null, at) };
}

export function ordered(spec: ChecklistSpec, parent: string | null, items: readonly string[]): ChecklistSpec | null {
  const next = applyOrder(normalList(spec), parent, items);
  return typeof next === 'string' ? null : next;
}

const one = (surface: Checklist, change: ListChange | null): GenUiEvent | null => change && changeEvent(listKind, surface, normalList(surface.spec), change);

export const toggleEvent = (surface: Checklist, id: string, done: boolean): GenUiEvent => one(surface, toggleChange(id, done))!;
export const skipEvent = (surface: Checklist, id: string, skip: boolean): GenUiEvent => one(surface, skipChange(id, skip))!;
export const runEvent = (surface: Checklist, mode: 'all' | 'step'): GenUiEvent => one(surface, runChange(normalList(surface.spec), mode))!;
export const stopEvent = (surface: Checklist): GenUiEvent => one(surface, { op: 'stop' })!;
export const runModeEvent = (surface: Checklist, on: boolean): GenUiEvent => one(surface, { op: 'run_mode', on })!;
export const renameEvent = (surface: Checklist, id: string, label: string) => one(surface, renameChange(normalList(surface.spec), id, label));
export const addEvent = (surface: Checklist, label: string, parent: string | null) => one(surface, addChange(normalList(surface.spec), label, parent));
export const removeEvent = (surface: Checklist, id: string) => one(surface, { op: 'remove', item: id });
export const orderEvent = (surface: Checklist, parent: string | null, items: readonly string[]): GenUiEvent => one(surface, { op: 'order', parent, items: [...items] })!;
export const indentEvent = (surface: Checklist, id: string) => one(surface, indentChange(normalList(surface.spec), id));
export const outdentEvent = (surface: Checklist, id: string) => one(surface, outdentChange(normalList(surface.spec), id));
