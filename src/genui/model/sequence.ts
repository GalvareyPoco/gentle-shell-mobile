import type { Change } from '../events';
import type { SequenceSpec } from '../types';
import { arr, isObject } from '../util';
import type { Editable } from './diagram';

export type ParticipantKind = 'actor' | 'service' | 'db' | 'queue' | 'external';
export type MessageKind = 'sync' | 'async' | 'return' | 'self';
export type FragmentKind = 'alt' | 'opt' | 'loop' | 'par';

export const PARTICIPANT_KINDS: readonly ParticipantKind[] = ['actor', 'service', 'db', 'queue', 'external'];
export const MESSAGE_KINDS: readonly MessageKind[] = ['sync', 'async', 'return'];

export interface Participant {
  id: string;
  label: string;
  kind: ParticipantKind;
  color?: string;
  icon?: string;
}

export interface Message {
  id: string;
  from: string;
  to: string;
  label: string;
  kind: MessageKind;
  note?: string;
}

export interface Branch {
  at: string;
  label?: string;
}

export interface Fragment {
  id: string;
  kind: FragmentKind;
  label?: string;
  first: string;
  last: string;
  branches: Branch[];
}

export interface Activation {
  participant: string;
  first: string;
  last: string;
}

export interface Sequence {
  participants: Participant[];
  messages: Message[];
  fragments: Fragment[];
  activations: Activation[] | null;
}

const text = (v: unknown): string | undefined => {
  if (typeof v === 'number') return String(v);
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s ? s : undefined;
};

function participantKind(v: unknown): ParticipantKind {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if ((PARTICIPANT_KINDS as readonly string[]).includes(s)) return s as ParticipantKind;
  if (s === 'database' || s === 'store') return 'db';
  if (s === 'user' || s === 'person') return 'actor';
  return 'service';
}

function messageKind(v: unknown): MessageKind {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s === 'async' || s === 'return' || s === 'self' ? s : 'sync';
}

const fitKind = (kind: MessageKind, from: string, to: string): MessageKind => (from === to ? 'self' : kind === 'self' ? 'sync' : kind);

export function freshId(base: string, fallback: string, taken: (id: string) => boolean): string {
  let slug = '';
  for (const c of base.toLowerCase()) {
    if (/[\p{L}\p{N}_]/u.test(c)) slug += c;
    else if (slug && !slug.endsWith('-')) slug += '-';
  }
  slug = slug.replace(/-+$/, '');
  slug = slug ? [...slug].slice(0, 60).join('') : fallback;
  if (!taken(slug)) return slug;
  for (let n = 2; ; n++) if (!taken(`${slug}-${n}`)) return `${slug}-${n}`;
}

export function sequenceOf(spec: SequenceSpec): Sequence {
  const seq: Sequence = { participants: [], messages: [], fragments: [], activations: null };
  const has = (id: string) => seq.participants.some((p) => p.id === id);
  for (const raw of arr<unknown>(spec.participants)) {
    if (typeof raw === 'string' || typeof raw === 'number') {
      const id = String(raw);
      if (!has(id)) seq.participants.push({ id, label: id, kind: 'service' });
      continue;
    }
    if (!isObject(raw)) continue;
    const label = text(raw.label ?? raw.name);
    const id = text(raw.id) ?? label;
    if (!id || has(id)) continue;
    const p: Participant = { id, label: label ?? id, kind: participantKind(raw.kind) };
    if (typeof raw.color === 'string' && raw.color) p.color = raw.color;
    if (typeof raw.icon === 'string' && raw.icon) p.icon = raw.icon;
    seq.participants.push(p);
  }
  const rawMessages = arr<unknown>(spec.messages).filter(isObject);
  const explicit = rawMessages.map((m) => text(m.id)).filter((id): id is string => !!id);
  rawMessages.forEach((raw, i) => {
    const from = text(raw.from);
    const to = text(raw.to);
    if (!from || !to) return;
    for (const end of [from, to]) if (!has(end)) seq.participants.push({ id: end, label: end, kind: 'service' });
    const id = text(raw.id) ?? freshId(`m${i + 1}`, 'm', (x) => explicit.includes(x) || seq.messages.some((m) => m.id === x));
    if (seq.messages.some((m) => m.id === id)) return;
    const message: Message = { id, from, to, label: text(raw.label ?? raw.text) ?? '', kind: fitKind(messageKind(raw.kind ?? raw.type), from, to) };
    const note = text(raw.note);
    if (note) message.note = note;
    seq.messages.push(message);
  });
  const resolve = (v: unknown): string | null => {
    if (typeof v === 'number') return seq.messages[v - 1]?.id ?? null;
    const id = text(v);
    return id && seq.messages.some((m) => m.id === id) ? id : null;
  };
  arr<unknown>(spec.fragments).forEach((raw, i) => {
    if (!isObject(raw)) return;
    const a0 = resolve(raw.from);
    if (!a0) return;
    const b0 = raw.to == null ? a0 : resolve(raw.to);
    if (!b0) return;
    const [first, last] = indexOf(seq, a0) <= indexOf(seq, b0) ? [a0, b0] : [b0, a0];
    const [a, b] = [indexOf(seq, first), indexOf(seq, last)];
    const branches: Branch[] = [];
    for (const br of arr<unknown>(raw.else)) {
      if (!isObject(br)) continue;
      const at = resolve(br.at);
      if (!at) continue;
      const ix = indexOf(seq, at);
      if (ix <= a || ix > b) continue;
      const label = text(br.label);
      branches.push(label ? { at, label } : { at });
    }
    branches.sort((x, y) => indexOf(seq, x.at) - indexOf(seq, y.at));
    const id = text(raw.id) ?? freshId(`f${i + 1}`, 'f', (x) => seq.fragments.some((f) => f.id === x));
    if (seq.fragments.some((f) => f.id === id)) return;
    const kind = text(raw.kind ?? raw.type)?.toLowerCase();
    const fragment: Fragment = { id, kind: kind === 'alt' || kind === 'loop' || kind === 'par' ? kind : 'opt', first, last, branches };
    const label = text(raw.label);
    if (label) fragment.label = label;
    seq.fragments.push(fragment);
  });
  if (Array.isArray(spec.activations)) {
    seq.activations = [];
    for (const raw of spec.activations as unknown[]) {
      if (!isObject(raw)) continue;
      const participant = text(raw.participant);
      const a = resolve(raw.from);
      if (!participant || !has(participant) || !a) continue;
      const b = raw.to == null ? a : resolve(raw.to);
      if (!b) continue;
      const swap = indexOf(seq, a) > indexOf(seq, b);
      seq.activations.push({ participant, first: swap ? b : a, last: swap ? a : b });
    }
  }
  return seq;
}

export const indexOf = (seq: Sequence, id: string): number => seq.messages.findIndex((m) => m.id === id);
export const laneOf = (seq: Sequence, id: string): number => seq.participants.findIndex((p) => p.id === id);

export const who = (seq: Sequence, id: string): string => seq.participants.find((p) => p.id === id)?.label ?? id;

const cut = (s: string, max: number) => ([...s].length > max ? `${[...s].slice(0, max - 1).join('')}…` : s);

function messageName(seq: Sequence, id: string): string {
  const m = seq.messages.find((x) => x.id === id);
  if (!m) return id;
  return m.label ? `“${cut(m.label, 60)}”` : `${who(seq, m.from)} → ${who(seq, m.to)}`;
}

export const messageTitle = (seq: Sequence, m: Message): string => m.label || `${who(seq, m.from)} → ${who(seq, m.to)}`;

export function moved(ids: readonly string[], id: string, index: number): string[] {
  const out = ids.filter((i) => i !== id);
  out.splice(Math.min(index, out.length), 0, id);
  return out;
}

export function freshMessageId(seq: Sequence): string {
  return freshId(`m${seq.messages.length + 1}`, 'm', (id) => seq.messages.some((m) => m.id === id));
}

export function bars(seq: Sequence): [number, number, number][] {
  const span = (first: string, last: string): [number, number] | null => {
    const a = indexOf(seq, first);
    const b = indexOf(seq, last);
    return a < 0 || b < 0 ? null : [Math.min(a, b), Math.max(a, b)];
  };
  if (seq.activations) {
    return seq.activations.flatMap((a): [number, number, number][] => {
      const s = span(a.first, a.last);
      const lane = laneOf(seq, a.participant);
      return s && lane >= 0 ? [[lane, s[0], s[1]]] : [];
    });
  }
  const open: [string, number][] = [];
  const out: [number, number, number][] = [];
  const close = (p: string, at: number, first: number) => {
    const lane = laneOf(seq, p);
    if (lane >= 0) out.push([lane, first, at]);
  };
  seq.messages.forEach((m, i) => {
    if (m.kind === 'sync') open.push([m.to, i]);
    else if (m.kind === 'return') {
      let at = -1;
      for (let k = open.length - 1; k >= 0; k--) if (open[k][0] === m.from) {
        at = k;
        break;
      }
      if (at >= 0) {
        const [p, first] = open.splice(at, 1)[0];
        close(p, i, first);
      }
    }
  });
  for (const [p, first] of open) {
    let last = first;
    for (let j = seq.messages.length - 1; j >= first; j--) {
      if (seq.messages[j].from === p || seq.messages[j].to === p) {
        last = j;
        break;
      }
    }
    close(p, last, first);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return out;
}

const clone = (seq: Sequence): Sequence => JSON.parse(JSON.stringify(seq)) as Sequence;

function takeMessage(seq: Sequence, id: string): boolean {
  const at = indexOf(seq, id);
  if (at < 0) return false;
  const ids = seq.messages.map((m) => m.id);
  const pos = (m: string) => ids.indexOf(m);
  const shrink = (r: { first: string; last: string }): boolean => {
    let a = pos(r.first);
    let b = pos(r.last);
    if (a < 0 || b < 0) return false;
    [a, b] = [Math.min(a, b), Math.max(a, b)];
    if (a === at && b === at) return false;
    if (a === at) a += 1;
    if (b === at) b -= 1;
    r.first = ids[a];
    r.last = ids[b];
    return true;
  };
  seq.fragments = seq.fragments.filter((f) => {
    if (!shrink(f)) return false;
    const start = Math.max(0, pos(f.first));
    const end = Math.max(0, pos(f.last));
    for (const br of f.branches) {
      if (br.at === id) br.at = at < end ? (ids[at + 1] ?? '') : '';
    }
    f.branches = f.branches.filter((br) => {
      const ix = pos(br.at);
      return ix > start && ix <= end;
    });
    f.branches = f.branches.filter((br, i) => i === 0 || f.branches[i - 1].at !== br.at);
    return true;
  });
  if (seq.activations) seq.activations = seq.activations.filter((a) => shrink(a));
  seq.messages.splice(at, 1);
  return true;
}

const participantValue = (p: Participant) => {
  const v: Record<string, unknown> = { id: p.id, label: p.label, kind: p.kind };
  if (p.color) v.color = p.color;
  if (p.icon) v.icon = p.icon;
  return v;
};

const messageValue = (m: Message) => {
  const v: Record<string, unknown> = { id: m.id, from: m.from, to: m.to, label: m.label, kind: m.kind };
  if (m.note) v.note = m.note;
  return v;
};

const fragmentValue = (f: Fragment) => {
  const v: Record<string, unknown> = { id: f.id, kind: f.kind };
  if (f.label) v.label = f.label;
  v.from = f.first;
  v.to = f.last;
  if (f.branches.length) v.else = f.branches.map((b) => (b.label ? { at: b.at, label: b.label } : { at: b.at }));
  return v;
};

export function sequenceValue(seq: Sequence): Record<string, unknown> {
  const v: Record<string, unknown> = {
    participants: seq.participants.map(participantValue),
    messages: seq.messages.map(messageValue),
    fragments: seq.fragments.map(fragmentValue),
  };
  if (seq.activations) v.activations = seq.activations.map((a) => ({ participant: a.participant, from: a.first, to: a.last }));
  return v;
}

export type SequenceChange =
  | { op: 'add_participant'; participant: Participant }
  | { op: 'remove_participant'; participant: string }
  | { op: 'order_participants'; participants: string[] }
  | { op: 'update_participant'; participant: string; label?: string; kind?: ParticipantKind }
  | { op: 'add_message'; message: Message; index: number }
  | { op: 'remove_message'; message: string }
  | { op: 'order_messages'; messages: string[] }
  | { op: 'update_message'; message: string; label?: string; kind?: MessageKind; from?: string; to?: string; note?: string | null }
  | { op: 'set_structure'; fragments: Fragment[]; activations: Activation[] | null };

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const json = (v: unknown) => JSON.stringify(v);
const participantOf = (seq: Sequence, id: string) => seq.participants.find((p) => p.id === id);
const messageOf = (seq: Sequence, id: string) => seq.messages.find((m) => m.id === id);
const activationValue = (a: Activation) => ({ participant: a.participant, from: a.first, to: a.last });

function reordered<T extends { id: string }>(items: T[], listed: readonly string[]): T[] {
  const out: T[] = [];
  for (const id of listed) {
    const item = items.find((x) => x.id === id);
    if (item && !out.includes(item)) out.push(item);
  }
  return [...out, ...items.filter((x) => !listed.includes(x.id))];
}

function applySequence(seq: Sequence, change: SequenceChange): Sequence | string {
  const noParticipant = (id: string) => `unknown participant "${id}"`;
  const noMessage = (id: string) => `unknown message "${id}"`;
  const next = clone(seq);
  switch (change.op) {
    case 'add_participant': {
      const p = { ...change.participant };
      if (!p.id.trim() || !p.label.trim()) return 'a new participant needs an id and a label';
      if (participantOf(next, p.id)) return `participant "${p.id}" already exists`;
      p.label = p.label.trim();
      next.participants.push(p);
      return next;
    }
    case 'remove_participant': {
      const lane = laneOf(next, change.participant);
      if (lane < 0) return noParticipant(change.participant);
      const gone = next.messages.filter((m) => m.from === change.participant || m.to === change.participant).map((m) => m.id);
      for (const m of gone) takeMessage(next, m);
      if (next.activations) next.activations = next.activations.filter((a) => a.participant !== change.participant);
      next.participants.splice(lane, 1);
      return next;
    }
    case 'order_participants': {
      const missing = change.participants.find((id) => !participantOf(next, id));
      if (missing) return noParticipant(missing);
      next.participants = reordered(next.participants, change.participants);
      return next;
    }
    case 'update_participant': {
      const p = participantOf(next, change.participant);
      if (!p) return noParticipant(change.participant);
      if (change.label !== undefined) {
        const label = change.label.trim();
        if (!label) return 'a participant needs a label';
        p.label = label;
      }
      if (change.kind !== undefined) p.kind = change.kind;
      return next;
    }
    case 'add_message': {
      const m = { ...change.message };
      if (!m.id.trim()) return 'a new message needs an id';
      if (messageOf(next, m.id)) return `message "${m.id}" already exists`;
      for (const end of [m.from, m.to]) if (!participantOf(next, end)) return noParticipant(end);
      m.label = m.label.trim();
      m.kind = fitKind(m.kind, m.from, m.to);
      next.messages.splice(Math.min(Math.max(0, change.index), next.messages.length), 0, m);
      return next;
    }
    case 'remove_message':
      return takeMessage(next, change.message) ? next : noMessage(change.message);
    case 'order_messages': {
      const missing = change.messages.find((id) => !messageOf(next, id));
      if (missing) return noMessage(missing);
      next.messages = reordered(next.messages, change.messages);
      return next;
    }
    case 'update_message': {
      for (const end of [change.from, change.to]) if (end !== undefined && !participantOf(next, end)) return noParticipant(end);
      const at = indexOf(next, change.message);
      if (at < 0) return noMessage(change.message);
      const m = { ...next.messages[at] };
      if (change.label !== undefined) m.label = change.label.trim();
      if (change.from !== undefined) m.from = change.from;
      if (change.to !== undefined) m.to = change.to;
      if (change.kind !== undefined) {
        if (change.kind === 'self' && m.from !== m.to) return 'only a message to its own sender can be a self call';
        m.kind = change.kind;
      }
      m.kind = fitKind(m.kind, m.from, m.to);
      if (change.note !== undefined) {
        const note = change.note?.trim();
        if (note) m.note = note;
        else delete m.note;
      }
      next.messages[at] = m;
      return next;
    }
    case 'set_structure': {
      const ends = [...change.fragments.flatMap((f) => [f.first, f.last, ...f.branches.map((b) => b.at)]), ...(change.activations ?? []).flatMap((a) => [a.first, a.last])];
      const missing = ends.find((id) => !messageOf(next, id));
      if (missing) return noMessage(missing);
      const nobody = (change.activations ?? []).find((a) => !participantOf(next, a.participant));
      if (nobody) return noParticipant(nobody.participant);
      next.fragments = JSON.parse(json(change.fragments)) as Fragment[];
      next.activations = change.activations ? (JSON.parse(json(change.activations)) as Activation[]) : null;
      return next;
    }
  }
}

function diffSequence(old: Sequence, now: Sequence): SequenceChange[] {
  const changes: SequenceChange[] = [];
  let sim = clone(old);
  const push = (change: SequenceChange) => {
    const r = applySequence(sim, change);
    if (typeof r !== 'string') sim = r;
    changes.push(change);
  };
  for (const p of now.participants) if (!participantOf(sim, p.id)) push({ op: 'add_participant', participant: { ...p } });
  for (const p of old.participants) if (!participantOf(now, p.id)) push({ op: 'remove_participant', participant: p.id });
  const lanes = (s: Sequence) => s.participants.map((p) => p.id);
  if (!same(lanes(sim), lanes(now))) push({ op: 'order_participants', participants: lanes(now) });
  for (const m of old.messages) if (!messageOf(now, m.id) && messageOf(sim, m.id)) push({ op: 'remove_message', message: m.id });
  now.messages.forEach((m, index) => {
    if (!messageOf(sim, m.id)) push({ op: 'add_message', message: { ...m }, index });
  });
  const order = (s: Sequence) => s.messages.map((m) => m.id);
  if (!same(order(sim), order(now))) push({ op: 'order_messages', messages: order(now) });
  for (const p of now.participants) {
    const before = participantOf(sim, p.id);
    if (!before || json(participantValue(before)) === json(participantValue(p))) continue;
    const change: SequenceChange = { op: 'update_participant', participant: p.id };
    if (before.label !== p.label) change.label = p.label;
    if (before.kind !== p.kind) change.kind = p.kind;
    push(change);
  }
  for (const m of now.messages) {
    const before = messageOf(sim, m.id);
    if (!before || json(messageValue(before)) === json(messageValue(m))) continue;
    const change: SequenceChange = { op: 'update_message', message: m.id };
    if (before.label !== m.label) change.label = m.label;
    if (before.kind !== m.kind) change.kind = m.kind;
    if (before.from !== m.from) change.from = m.from;
    if (before.to !== m.to) change.to = m.to;
    if ((before.note ?? null) !== (m.note ?? null)) change.note = m.note ?? null;
    push(change);
  }
  const structure = (s: Sequence) => json([s.fragments.map(fragmentValue), s.activations?.map(activationValue) ?? null]);
  if (structure(sim) !== structure(now)) push({ op: 'set_structure', fragments: JSON.parse(json(now.fragments)) as Fragment[], activations: now.activations ? (JSON.parse(json(now.activations)) as Activation[]) : null });
  return changes;
}

function sequenceChangeValue(change: SequenceChange): Change {
  switch (change.op) {
    case 'add_participant':
      return { op: change.op, participant: participantValue(change.participant) };
    case 'add_message':
      return { op: change.op, message: messageValue(change.message), index: change.index };
    case 'set_structure': {
      const v: Change = { op: change.op, fragments: change.fragments.map(fragmentValue) };
      if (change.activations) v.activations = change.activations.map(activationValue);
      return v;
    }
    default:
      return { ...change };
  }
}

const KIND_WORDS: Record<MessageKind, string> = { sync: 'a sync call', async: 'async', return: 'a return', self: 'a self call' };

function describeSequence(change: SequenceChange, before: Sequence, after: Sequence): string {
  switch (change.op) {
    case 'add_participant':
      return `added participant “${change.participant.label}”`;
    case 'remove_participant': {
      const gone = before.messages.filter((m) => m.from === change.participant || m.to === change.participant).length;
      const name = who(before, change.participant);
      return gone ? `removed participant “${name}” (and its ${gone} ${gone === 1 ? 'message' : 'messages'})` : `removed participant “${name}”`;
    }
    case 'order_participants':
      return `reordered the participants: ${after.participants.map((p) => p.label).join(', ')}`;
    case 'update_participant': {
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed participant “${who(before, change.participant)}” to “${change.label}”`);
      if (change.kind !== undefined) parts.push(`made “${who(after, change.participant)}” a ${change.kind}`);
      return parts.join(', ');
    }
    case 'add_message': {
      const ends = `from ${who(after, change.message.from)} to ${who(after, change.message.to)}`;
      const step = change.index + 1;
      return change.message.label ? `added message “${change.message.label}” ${ends} (step ${step})` : `added a message ${ends} (step ${step})`;
    }
    case 'remove_message':
      return `removed message ${messageName(before, change.message)}`;
    case 'order_messages': {
      const old = before.messages.map((m) => m.id);
      const without = (list: readonly string[], id: string) => list.filter((i) => i !== id);
      const one = change.messages.find((id) => same(without(old, id), without(change.messages, id)) && indexOf(before, id) !== indexOf(after, id));
      return one && indexOf(after, one) >= 0 ? `moved message ${messageName(after, one)} to step ${indexOf(after, one) + 1}` : 'reordered the messages';
    }
    case 'update_message': {
      const parts: string[] = [];
      if (change.label !== undefined) parts.push(`renamed message ${messageName(before, change.message)} to “${change.label}”`);
      const m = messageOf(after, change.message);
      if ((change.from !== undefined || change.to !== undefined) && m) parts.push(`made ${messageName(after, change.message)} go from ${who(after, m.from)} to ${who(after, m.to)}`);
      if (change.kind !== undefined) parts.push(`made ${messageName(after, change.message)} ${KIND_WORDS[change.kind]}`);
      if (change.note !== undefined) parts.push(change.note ? `updated the note on ${messageName(after, change.message)}` : `cleared the note on ${messageName(after, change.message)}`);
      return parts.join(', ');
    }
    case 'set_structure':
      return 'adjusted the fragments and activations';
  }
}

export const sequenceKind: Editable<Sequence, SequenceChange> = {
  diff: diffSequence,
  apply: applySequence,
  changeValue: sequenceChangeValue,
  describe: describeSequence,
  toValue: sequenceValue,
};

export function orderParticipantsChange(seq: Sequence, order: string[]): SequenceChange | null {
  return same(order, seq.participants.map((p) => p.id)) ? null : { op: 'order_participants', participants: order };
}

export function orderMessagesChange(seq: Sequence, order: string[]): SequenceChange | null {
  return same(order, seq.messages.map((m) => m.id)) ? null : { op: 'order_messages', messages: order };
}

export function addMessageChange(seq: Sequence, from: string, to: string, index: number): SequenceChange | null {
  if (laneOf(seq, from) < 0 || laneOf(seq, to) < 0) return null;
  const message: Message = { id: freshMessageId(seq), from, to, label: '', kind: fitKind('sync', from, to) };
  return { op: 'add_message', message, index: Math.min(Math.max(0, index), seq.messages.length) };
}

export function messageKindChange(seq: Sequence, id: string, kind: MessageKind): SequenceChange | null {
  const m = messageOf(seq, id);
  if (!m || m.from === m.to || m.kind === kind || kind === 'self') return null;
  return { op: 'update_message', message: id, kind };
}
