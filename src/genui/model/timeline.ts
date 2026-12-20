import type { Change } from '../events';
import type { TimelineSpec } from '../types';
import { arr, isObject, listNames } from '../util';
import type { Editable } from './diagram';
import { freshId } from './sequence';

export interface Task {
  id: string;
  label: string;
  /** Day numbers; `end` is the last day (inclusive). */
  start: number;
  end: number;
  progress?: number;
  group?: string;
  dependsOn: string[];
  milestone: boolean;
  color?: string;
}

export interface Timeline {
  tasks: Task[];
}

const MS_DAY = 86400000;

export function dayOf(s: unknown): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof s === 'string' ? s.trim() : '');
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const back = new Date(t);
  return back.getUTCMonth() === +m[2] - 1 && back.getUTCDate() === +m[3] ? Math.round(t / MS_DAY) : null;
}

export function dateOf(day: number): string {
  return new Date(day * MS_DAY).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Jan 5": the summary's dates, always in English (the agent reads them). */
export function englishDate(day: number): string {
  const d = new Date(day * MS_DAY);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

const text = (v: unknown): string | undefined => {
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s ? s : undefined;
};

function percent(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(/,/g, '')) : NaN;
  if (!Number.isFinite(n)) return undefined;
  return Math.round(Math.min(100, Math.max(0, n <= 1 ? n * 100 : n)));
}

export const days = (t: Task): number => t.end - t.start + 1;

export function timelineOf(spec: TimelineSpec): Timeline {
  const tl: Timeline = { tasks: [] };
  const wanted: string[][] = [];
  for (const raw of arr<unknown>(spec.tasks)) {
    if (!isObject(raw)) continue;
    const given = text(raw.id);
    const label = text(raw.label ?? raw.name) ?? given;
    if (!label) continue;
    const id = given ?? freshTaskId(tl, label);
    if (taskOf(tl, id)) continue;
    const start = dayOf(raw.start);
    if (start == null) continue;
    const milestone = raw.milestone === true;
    const duration = Number(raw.duration);
    const endDay = dayOf(raw.end);
    let end: number | null;
    if (milestone) end = start;
    else if (raw.end != null) end = endDay;
    else if (Number.isFinite(duration) && Math.round(duration) >= 1) end = start + Math.round(duration) - 1;
    else end = start;
    if (end == null || end < start) continue;
    const deps = raw.dependsOn ?? raw.depends_on ?? raw.after;
    wanted.push((Array.isArray(deps) ? deps : deps != null ? [deps] : []).map(text).filter((d): d is string => !!d));
    const task: Task = { id, label, start, end, dependsOn: [], milestone };
    const progress = raw.progress == null ? undefined : percent(raw.progress);
    if (progress != null) task.progress = progress;
    const group = text(raw.group);
    if (group) task.group = group;
    if (typeof raw.color === 'string' && raw.color) task.color = raw.color;
    tl.tasks.push(task);
  }
  tl.tasks.forEach((task, i) => {
    for (const dep of wanted[i]) if (dep !== task.id && taskOf(tl, dep) && !task.dependsOn.includes(dep)) task.dependsOn.push(dep);
  });
  return tl;
}

export const taskOf = (tl: Timeline, id: string): Task | undefined => tl.tasks.find((t) => t.id === id);
export const taskIndex = (tl: Timeline, id: string): number => tl.tasks.findIndex((t) => t.id === id);
export const freshTaskId = (tl: Timeline, label: string): string => freshId(label, 'task', (id) => !!taskOf(tl, id));

export function groupsOf(tl: Timeline): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (const t of tl.tasks) if (!out.includes(t.group)) out.push(t.group);
  return out;
}

export function late(tl: Timeline): [number, number][] {
  const out: [number, number][] = [];
  tl.tasks.forEach((t, ti) => {
    for (const dep of t.dependsOn) {
      const di = taskIndex(tl, dep);
      if (di < 0) continue;
      const d = tl.tasks[di];
      if (t.start < d.end + (d.milestone ? 0 : 1)) out.push([di, ti]);
    }
  });
  return out;
}

export function criticalPath(tl: Timeline): string[] {
  if (!tl.tasks.length) return [];
  let at = 0;
  tl.tasks.forEach((t, i) => {
    if (t.end > tl.tasks[at].end) at = i;
  });
  const chain = [tl.tasks[at].id];
  for (;;) {
    let prev = -1;
    for (const d of tl.tasks[at].dependsOn) {
      const i = taskIndex(tl, d);
      if (i >= 0 && (prev < 0 || tl.tasks[i].end > tl.tasks[prev].end)) prev = i;
    }
    if (prev < 0 || chain.includes(tl.tasks[prev].id)) break;
    chain.push(tl.tasks[prev].id);
    at = prev;
  }
  return chain.reverse();
}

export function mayDepend(tl: Timeline, task: string, on: string): boolean {
  if (task === on) return false;
  const seen = [on];
  const stack = [on];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === task) return false;
    for (const dep of taskOf(tl, id)?.dependsOn ?? []) {
      if (!seen.includes(dep)) {
        seen.push(dep);
        stack.push(dep);
      }
    }
  }
  return true;
}

const cut = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join('')}…` : s);
const name = (tl: Timeline, id: string) => {
  const t = taskOf(tl, id);
  return t ? `“${cut(t.label, 60)}”` : id;
};
const plural = (n: number, one: string, other: string) => `${n} ${n === 1 ? one : other}`;
const span = (t: Task) => (t.start === t.end ? englishDate(t.start) : `${englishDate(t.start)} – ${englishDate(t.end)}`);

function taskValue(t: Task): Record<string, unknown> {
  const v: Record<string, unknown> = { id: t.id, label: t.label, start: dateOf(t.start), end: dateOf(t.end) };
  if (t.progress != null) v.progress = t.progress;
  if (t.group) v.group = t.group;
  if (t.dependsOn.length) v.dependsOn = [...t.dependsOn];
  if (t.milestone) v.milestone = true;
  if (t.color) v.color = t.color;
  return v;
}

export const timelineValue = (tl: Timeline): Record<string, unknown> => ({ tasks: tl.tasks.map(taskValue) });

const clone = (tl: Timeline): Timeline => JSON.parse(JSON.stringify(tl)) as Timeline;

export type TimelineChange =
  | { op: 'set_dates'; task: string; start: number; end: number }
  | { op: 'add_task'; task: Task }
  | { op: 'remove_task'; task: string }
  | { op: 'update_task'; task: string; label?: string; progress?: number | null; group?: string | null }
  | { op: 'add_dependency'; task: string; on: string }
  | { op: 'remove_dependency'; task: string; on: string };

function applyTimeline(tl: Timeline, change: TimelineChange): Timeline | string {
  const unknown = (id: string) => `unknown task "${id}"`;
  const next = clone(tl);
  switch (change.op) {
    case 'set_dates': {
      const t = taskOf(next, change.task);
      if (!t) return unknown(change.task);
      const end = t.milestone ? change.start : change.end;
      if (end < change.start) return "a task can't end before it starts";
      t.start = change.start;
      t.end = end;
      return next;
    }
    case 'add_task': {
      const task = clone({ tasks: [change.task] }).tasks[0];
      if (!task.id.trim() || !task.label.trim()) return 'a new task needs an id and a label';
      if (taskOf(next, task.id)) return `task "${task.id}" already exists`;
      if (task.end < task.start) return "a task can't end before it starts";
      const missing = task.dependsOn.find((d) => !taskOf(next, d));
      if (missing) return unknown(missing);
      next.tasks.push(task);
      return next;
    }
    case 'remove_task': {
      const at = taskIndex(next, change.task);
      if (at < 0) return unknown(change.task);
      next.tasks.splice(at, 1);
      for (const t of next.tasks) t.dependsOn = t.dependsOn.filter((d) => d !== change.task);
      return next;
    }
    case 'update_task': {
      const t = taskOf(next, change.task);
      if (!t) return unknown(change.task);
      if (change.label !== undefined) {
        const label = change.label.trim();
        if (!label) return 'a task needs a label';
        t.label = label;
      }
      if (change.progress !== undefined) {
        if (change.progress == null) delete t.progress;
        else t.progress = Math.min(100, change.progress);
      }
      if (change.group !== undefined) {
        const group = change.group?.trim();
        if (group) t.group = group;
        else delete t.group;
      }
      return next;
    }
    case 'add_dependency': {
      if (!taskOf(next, change.on)) return unknown(change.on);
      if (!mayDepend(next, change.task, change.on)) return `${name(next, change.task)} can't wait for ${name(next, change.on)}: that would make a loop`;
      const t = taskOf(next, change.task);
      if (!t) return unknown(change.task);
      if (!t.dependsOn.includes(change.on)) t.dependsOn.push(change.on);
      return next;
    }
    case 'remove_dependency': {
      const t = taskOf(next, change.task);
      if (!t) return unknown(change.task);
      if (!t.dependsOn.includes(change.on)) return `"${change.task}" doesn't depend on "${change.on}"`;
      t.dependsOn = t.dependsOn.filter((d) => d !== change.on);
      return next;
    }
  }
}

function diffTimeline(old: Timeline, now: Timeline): TimelineChange[] {
  const changes: TimelineChange[] = [];
  let sim = clone(old);
  const push = (change: TimelineChange) => {
    const r = applyTimeline(sim, change);
    if (typeof r !== 'string') sim = r;
    changes.push(change);
  };
  for (const t of old.tasks) {
    const after = taskOf(now, t.id);
    if (!after) continue;
    for (const dep of t.dependsOn) if (!after.dependsOn.includes(dep) && taskOf(now, dep)) push({ op: 'remove_dependency', task: t.id, on: dep });
  }
  for (const t of old.tasks) if (!taskOf(now, t.id)) push({ op: 'remove_task', task: t.id });
  for (const t of now.tasks) {
    const was = taskOf(sim, t.id);
    if (!was) {
      push({ op: 'add_task', task: { ...clone({ tasks: [t] }).tasks[0], dependsOn: [] } });
      continue;
    }
    if (was.start !== t.start || was.end !== t.end) push({ op: 'set_dates', task: t.id, start: t.start, end: t.end });
    const progress = (x: Task) => x.progress ?? null;
    const group = (x: Task) => x.group ?? null;
    if (was.label !== t.label || progress(was) !== progress(t) || group(was) !== group(t)) {
      const change: TimelineChange = { op: 'update_task', task: t.id };
      if (was.label !== t.label) change.label = t.label;
      if (progress(was) !== progress(t)) change.progress = progress(t);
      if (group(was) !== group(t)) change.group = group(t);
      push(change);
    }
  }
  for (const t of now.tasks) {
    for (const dep of t.dependsOn) if (!taskOf(sim, t.id)?.dependsOn.includes(dep)) push({ op: 'add_dependency', task: t.id, on: dep });
  }
  return changes;
}

function timelineChangeValue(change: TimelineChange): Change {
  switch (change.op) {
    case 'set_dates':
      return { op: change.op, task: change.task, start: dateOf(change.start), end: dateOf(change.end) };
    case 'add_task':
      return { op: change.op, task: taskValue(change.task) };
    default:
      return { ...change };
  }
}

function describeTimeline(change: TimelineChange, before: Timeline, after: Timeline): string {
  switch (change.op) {
    case 'set_dates': {
      const was = taskOf(before, change.task);
      const now = taskOf(after, change.task);
      if (!was || !now) return `changed the dates of ${change.task}`;
      if (days(was) === days(now)) {
        const by = now.start - was.start;
        return `moved ${name(after, change.task)} ${plural(Math.abs(by), 'day', 'days')} ${by > 0 ? 'later' : 'earlier'} (${span(now)})`;
      }
      return `made ${name(after, change.task)} ${plural(days(now), 'day', 'days')} (${span(now)})`;
    }
    case 'add_task':
      return `added ${change.task.milestone ? 'milestone' : 'task'} “${change.task.label}” (${span(change.task)})`;
    case 'remove_task': {
      const waiting = before.tasks.filter((t) => t.dependsOn.includes(change.task)).map((t) => name(before, t.id));
      return waiting.length ? `removed ${name(before, change.task)} (${listNames(waiting, 3)} no longer waits for it)` : `removed ${name(before, change.task)}`;
    }
    case 'update_task': {
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed ${name(before, change.task)} to “${change.label}”`);
      if (change.progress !== undefined) parts.push(change.progress != null ? `set ${name(after, change.task)} to ${change.progress}% done` : `cleared the progress of ${name(after, change.task)}`);
      if (change.group !== undefined) parts.push(change.group != null ? `moved ${name(after, change.task)} to ${change.group}` : `took ${name(after, change.task)} out of its group`);
      return parts.join(', ');
    }
    case 'add_dependency':
      return `made ${name(after, change.task)} wait for ${name(after, change.on)}`;
    case 'remove_dependency':
      return `${name(after, change.task)} no longer waits for ${name(after, change.on)}`;
  }
}

export const timelineKind: Editable<Timeline, TimelineChange> = {
  diff: diffTimeline,
  apply: applyTimeline,
  changeValue: timelineChangeValue,
  describe: describeTimeline,
  toValue: timelineValue,
};

export function setDatesChange(tl: Timeline, id: string, start: number, endDay: number): TimelineChange | null {
  const was = taskOf(tl, id);
  if (!was) return null;
  const end = was.milestone ? start : endDay;
  if (end < start || (start === was.start && end === was.end)) return null;
  return { op: 'set_dates', task: id, start, end };
}

export function addTaskChange(tl: Timeline, today: number): TimelineChange {
  const start = tl.tasks.length ? Math.max(...tl.tasks.map((t) => t.end + 1)) : today;
  const label = `Task ${tl.tasks.length + 1}`;
  return { op: 'add_task', task: { id: freshTaskId(tl, label), label, start, end: start + 4, dependsOn: [], milestone: false } };
}

export function addDependencyChange(tl: Timeline, task: string, on: string): TimelineChange | null {
  const t = taskOf(tl, task);
  if (!t || !taskOf(tl, on) || t.dependsOn.includes(on) || !mayDepend(tl, task, on)) return null;
  return { op: 'add_dependency', task, on };
}
