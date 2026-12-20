import type { Change as WireChange } from '../events';
import { tintName, type TintName } from '../palette';
import { arr, isObject } from '../util';
import {
  cleanText,
  type Direction,
  type Editable,
  freshArrowId,
  freshId,
  idOf,
  MAX_LABEL,
  MAX_TEXT,
  pinOf,
  plural,
  put,
  wireEnum,
} from './diagram';

export const STATE_KINDS = ['initial', 'normal', 'final', 'choice'] as const;
export type StateKind = (typeof STATE_KINDS)[number];

const MAX_STATES = 150;
const MAX_TRANSITIONS = 300;
const MAX_GROUPS = 30;

export interface MachineState {
  id: string;
  label: string;
  kind: StateKind;
  group?: string;
  description?: string;
  x?: number;
  y?: number;
  color?: TintName;
  icon?: string;
}

export interface Transition {
  id: string;
  from: string;
  to: string;
  event?: string;
  guard?: string;
  action?: string;
}

export interface Composite {
  id: string;
  label: string;
  color?: TintName;
}

export interface Machine {
  states: MachineState[];
  transitions: Transition[];
  groups: Composite[];
  current?: string;
  direction: Direction;
}

export function transitionText(t: Pick<Transition, 'event' | 'guard' | 'action'>): string {
  return [t.event ?? '', t.guard ? `[${t.guard}]` : '', t.action ? `/ ${t.action}` : ''].filter(Boolean).join(' ');
}

export function parseMachine(spec: unknown): Machine {
  const raw = isObject(spec) ? spec : {};
  const groups: Composite[] = [];
  for (const g of arr<Record<string, unknown>>(raw.groups).slice(0, MAX_GROUPS)) {
    const id = isObject(g) ? idOf(g.id) : undefined;
    if (!id || groups.some((x) => x.id === id)) continue;
    groups.push({ id, label: cleanText(g.label, MAX_LABEL) ?? id, color: tintName(g.color) ?? undefined });
  }
  const states: MachineState[] = [];
  for (const s of arr<unknown>(raw.states).slice(0, MAX_STATES)) {
    const obj = isObject(s) ? s : {};
    const label = typeof s === 'string' ? cleanText(s, MAX_LABEL) : cleanText(obj.label, MAX_LABEL);
    const id = typeof s === 'string' ? idOf(s) : (idOf(obj.id) ?? label);
    if (!id || states.some((x) => x.id === id)) continue;
    const group = idOf(obj.group ?? obj.parent);
    states.push({
      id,
      label: label ?? id,
      kind: wireEnum(STATE_KINDS, obj.kind) ?? 'normal',
      group: group && groups.some((g) => g.id === group) ? group : undefined,
      description: cleanText(obj.description, MAX_TEXT),
      ...pinOf(obj),
      color: tintName(obj.color) ?? undefined,
      icon: typeof obj.icon === 'string' && obj.icon.trim() ? obj.icon.trim() : undefined,
    });
  }
  const explicit = arr<Record<string, unknown>>(raw.transitions).map((t) => (isObject(t) ? idOf(t.id) : undefined));
  const transitions: Transition[] = [];
  for (const t of arr<Record<string, unknown>>(raw.transitions).slice(0, MAX_TRANSITIONS)) {
    if (!isObject(t)) continue;
    const from = idOf(t.from);
    const to = idOf(t.to);
    if (!from || !to || !states.some((s) => s.id === from) || !states.some((s) => s.id === to)) continue;
    const id = idOf(t.id) ?? freshArrowId(from, to, (c) => explicit.includes(c) || transitions.some((x) => x.id === c));
    if (transitions.some((x) => x.id === id)) continue;
    transitions.push({
      id,
      from,
      to,
      event: cleanText(t.event ?? t.label, MAX_LABEL),
      guard: cleanText(t.guard, MAX_LABEL),
      action: cleanText(t.action, MAX_LABEL),
    });
  }
  const current = idOf(raw.current);
  return {
    states,
    transitions,
    groups,
    current: current && states.some((s) => s.id === current) ? current : undefined,
    direction: raw.direction === 'LR' ? 'LR' : 'TB',
  };
}

export const stateOf = (m: Machine, id: string) => m.states.find((s) => s.id === id);
export const transitionOf = (m: Machine, id: string) => m.transitions.find((t) => t.id === id);
export const freshStateId = (m: Machine, label: string) => freshId(label, 'state', (id) => !!stateOf(m, id));
export const freshTransitionId = (m: Machine, from: string, to: string) => freshArrowId(from, to, (id) => !!transitionOf(m, id));

function stateValue(s: MachineState): Record<string, unknown> {
  const out: Record<string, unknown> = { id: s.id, label: s.label, kind: s.kind };
  put(out, 'group', s.group);
  put(out, 'description', s.description);
  if (s.x !== undefined && s.y !== undefined) {
    out.x = Math.round(s.x);
    out.y = Math.round(s.y);
  }
  put(out, 'color', s.color);
  put(out, 'icon', s.icon);
  return out;
}

function transitionValue(t: Transition): Record<string, unknown> {
  const out: Record<string, unknown> = { id: t.id, from: t.from, to: t.to };
  put(out, 'event', t.event);
  put(out, 'guard', t.guard);
  put(out, 'action', t.action);
  return out;
}

export function machineValue(m: Machine): Record<string, unknown> {
  const out: Record<string, unknown> = {
    direction: m.direction,
    groups: m.groups.map((g) => (g.color ? { id: g.id, label: g.label, color: g.color } : { id: g.id, label: g.label })),
    states: m.states.map(stateValue),
    transitions: m.transitions.map(transitionValue),
  };
  put(out, 'current', m.current);
  return out;
}

export type StateChange =
  | { op: 'move'; state: string; x: number; y: number }
  | { op: 'add_state'; state: MachineState }
  | { op: 'remove_state'; state: string }
  | { op: 'update_state'; state: string; label?: string; kind?: StateKind; group?: string | null; description?: string | null }
  | { op: 'add_transition'; transition: Transition }
  | { op: 'remove_transition'; transition: string }
  | { op: 'update_transition'; transition: string; event?: string | null; guard?: string | null; action?: string | null }
  | { op: 'set_current'; state: string | null };

function name(m: Machine, id: string): string {
  const s = stateOf(m, id);
  if (!s) return id;
  if (s.kind === 'initial') return 'the initial state';
  if (s.kind === 'final' && s.label === s.id) return 'a final state';
  return `“${cleanText(s.label, 60) ?? s.label}”`;
}

function arrow(m: Machine, t: Transition): string {
  const label = transitionText(t);
  const ends = `${name(m, t.from)} → ${name(m, t.to)}`;
  return label ? `“${label}” (${ends})` : ends;
}

function apply(m: Machine, change: StateChange): Machine | string {
  const unknown = (id: string) => `unknown state "${id}"`;
  const noTransition = (id: string) => `unknown transition "${id}"`;
  switch (change.op) {
    case 'move':
      if (!stateOf(m, change.state)) return unknown(change.state);
      return { ...m, states: m.states.map((s) => (s.id === change.state ? { ...s, x: change.x, y: change.y } : s)) };
    case 'add_state': {
      const s = change.state;
      if (!s.id.trim() || !s.label.trim()) return 'a new state needs an id and a label';
      if (stateOf(m, s.id)) return `state "${s.id}" already exists`;
      if (s.group && !m.groups.some((g) => g.id === s.group)) return `unknown group "${s.group}"`;
      if (m.states.length >= MAX_STATES) return `too many states (at most ${MAX_STATES})`;
      return { ...m, states: [...m.states, s] };
    }
    case 'remove_state':
      if (!stateOf(m, change.state)) return unknown(change.state);
      return {
        ...m,
        states: m.states.filter((s) => s.id !== change.state),
        transitions: m.transitions.filter((t) => t.from !== change.state && t.to !== change.state),
        current: m.current === change.state ? undefined : m.current,
      };
    case 'update_state': {
      if (typeof change.group === 'string' && !m.groups.some((g) => g.id === change.group)) return `unknown group "${change.group}"`;
      const s = stateOf(m, change.state);
      if (!s) return unknown(change.state);
      const next = { ...s };
      if (change.label !== undefined) {
        const label = cleanText(change.label, MAX_LABEL);
        if (!label) return 'a state needs a label';
        next.label = label;
      }
      if (change.kind !== undefined) next.kind = change.kind;
      if (change.group !== undefined) next.group = change.group ?? undefined;
      if (change.description !== undefined) next.description = cleanText(change.description, MAX_TEXT);
      return { ...m, states: m.states.map((x) => (x.id === s.id ? next : x)) };
    }
    case 'add_transition': {
      const t = change.transition;
      for (const end of [t.from, t.to]) if (!stateOf(m, end)) return unknown(end);
      if (!t.id.trim()) return 'a new transition needs an id';
      if (transitionOf(m, t.id)) return `transition "${t.id}" already exists`;
      if (m.transitions.length >= MAX_TRANSITIONS) return `too many transitions (at most ${MAX_TRANSITIONS})`;
      return { ...m, transitions: [...m.transitions, t] };
    }
    case 'remove_transition':
      if (!transitionOf(m, change.transition)) return noTransition(change.transition);
      return { ...m, transitions: m.transitions.filter((t) => t.id !== change.transition) };
    case 'update_transition': {
      if (!transitionOf(m, change.transition)) return noTransition(change.transition);
      return {
        ...m,
        transitions: m.transitions.map((t) => {
          if (t.id !== change.transition) return t;
          const out = { ...t };
          if (change.event !== undefined) out.event = cleanText(change.event, MAX_LABEL);
          if (change.guard !== undefined) out.guard = cleanText(change.guard, MAX_LABEL);
          if (change.action !== undefined) out.action = cleanText(change.action, MAX_LABEL);
          return out;
        }),
      };
    }
    case 'set_current':
      if (change.state !== null && !stateOf(m, change.state)) return unknown(change.state);
      return { ...m, current: change.state ?? undefined };
  }
}

function diff(old: Machine, next: Machine): StateChange[] {
  const out: StateChange[] = [];
  let sim = old;
  const push = (change: StateChange) => {
    const r = apply(sim, change);
    if (typeof r !== 'string') sim = r;
    out.push(change);
  };
  for (const t of old.transitions) {
    const n = transitionOf(next, t.id);
    const kept = !!n && n.from === t.from && n.to === t.to;
    const endsKept = !!stateOf(next, t.from) && !!stateOf(next, t.to);
    if (!kept && endsKept && transitionOf(sim, t.id)) push({ op: 'remove_transition', transition: t.id });
  }
  for (const s of old.states) if (!stateOf(next, s.id)) push({ op: 'remove_state', state: s.id });
  for (const s of next.states) {
    const was = stateOf(sim, s.id);
    if (!was) {
      push({ op: 'add_state', state: s });
      continue;
    }
    if (was.label !== s.label || was.kind !== s.kind || was.group !== s.group || was.description !== s.description) {
      const change: StateChange = { op: 'update_state', state: s.id };
      if (was.label !== s.label) change.label = s.label;
      if (was.kind !== s.kind) change.kind = s.kind;
      if (was.group !== s.group) change.group = s.group ?? null;
      if (was.description !== s.description) change.description = s.description ?? null;
      push(change);
    }
    if ((was.x !== s.x || was.y !== s.y) && s.x !== undefined && s.y !== undefined) push({ op: 'move', state: s.id, x: s.x, y: s.y });
  }
  for (const t of next.transitions) {
    const was = transitionOf(sim, t.id);
    if (!was) push({ op: 'add_transition', transition: t });
    else if (was.event !== t.event || was.guard !== t.guard || was.action !== t.action || was.from !== t.from || was.to !== t.to) {
      const change: StateChange = { op: 'update_transition', transition: t.id };
      if (was.event !== t.event) change.event = t.event ?? null;
      if (was.guard !== t.guard) change.guard = t.guard ?? null;
      if (was.action !== t.action) change.action = t.action ?? null;
      push(change);
    }
  }
  if (sim.current !== next.current) push({ op: 'set_current', state: next.current ?? null });
  return out;
}

function changeValue(change: StateChange): WireChange {
  switch (change.op) {
    case 'move':
      return { op: 'move', state: change.state, x: Math.round(change.x), y: Math.round(change.y) };
    case 'add_state':
      return { op: 'add_state', state: stateValue(change.state) };
    case 'remove_state':
      return { op: 'remove_state', state: change.state };
    case 'update_state': {
      const out: WireChange = { op: 'update_state', state: change.state };
      put(out, 'label', change.label);
      put(out, 'kind', change.kind);
      put(out, 'group', change.group);
      put(out, 'description', change.description);
      return out;
    }
    case 'add_transition':
      return { op: 'add_transition', transition: transitionValue(change.transition) };
    case 'remove_transition':
      return { op: 'remove_transition', transition: change.transition };
    case 'update_transition': {
      const out: WireChange = { op: 'update_transition', transition: change.transition };
      put(out, 'event', change.event);
      put(out, 'guard', change.guard);
      put(out, 'action', change.action);
      return out;
    }
    case 'set_current':
      return { op: 'set_current', state: change.state };
  }
}

function describe(change: StateChange, before: Machine, after: Machine): string {
  switch (change.op) {
    case 'move':
      return `moved ${name(after, change.state)}`;
    case 'add_state':
      return change.state.kind === 'normal' ? `added state “${change.state.label}”` : `added a ${change.state.kind} state “${change.state.label}”`;
    case 'remove_state': {
      const gone = before.transitions.filter((t) => t.from === change.state || t.to === change.state).length;
      return gone === 0
        ? `removed ${name(before, change.state)}`
        : `removed ${name(before, change.state)} (and its ${plural(gone, 'transition', 'transitions')})`;
    }
    case 'update_state': {
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed ${name(before, change.state)} to “${change.label}”`);
      if (change.kind !== undefined) parts.push(`made ${name(after, change.state)} a ${change.kind} state`);
      if (typeof change.group === 'string') {
        const label = after.groups.find((g) => g.id === change.group)?.label ?? change.group;
        parts.push(`moved ${name(after, change.state)} into “${label}”`);
      } else if (change.group === null) parts.push(`took ${name(after, change.state)} out of its group`);
      if (change.description !== undefined) parts.push(`changed the description of ${name(after, change.state)}`);
      return parts.join(', ');
    }
    case 'add_transition':
      return `added transition ${arrow(after, change.transition)}`;
    case 'remove_transition': {
      const t = transitionOf(before, change.transition);
      return t ? `removed transition ${arrow(before, t)}` : `removed transition ${change.transition}`;
    }
    case 'update_transition': {
      const was = transitionOf(before, change.transition);
      const now = transitionOf(after, change.transition);
      return was && now
        ? `relabeled ${name(after, now.from)} → ${name(after, now.to)} from “${transitionText(was)}” to “${transitionText(now)}”`
        : `changed transition ${change.transition}`;
    }
    case 'set_current':
      return change.state !== null ? `made ${name(after, change.state)} the current state` : 'cleared the current state';
  }
}

export const machineKind: Editable<Machine, StateChange> = { diff, apply, changeValue, describe, toValue: machineValue };
