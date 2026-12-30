import type { LetterKind } from '../../relay/protocol';

export const TRAVEL = 420;
export const ARRIVAL = 220;
export const SHOWN = 2700;
export const WAITS = 2000;
export const LEAST_MS = 16;
const AT_ONCE = 4;
const PAIRS = 6;
const REMEMBERED = 64;

export type Party = { at: 'you' } | { at: 'session'; key: string } | { at: 'agent'; key: string; id: string } | { at: 'away' };

export interface Message {
  from: Party;
  to: Party;
  names: readonly [string, string];
  kind: LetterKind;
  text: string;
  when: number;
}

export interface Written {
  id: number;
  message: Message;
}

export interface Light extends Written {
  count: number;
  since: number;
  comes: number;
  read: number;
  leaving: boolean;
}

export interface Tie extends Written {
  since: number;
  joined: number;
}

export interface Scene {
  ties: readonly Tie[];
  gone: readonly Tie[];
  lights: readonly Light[];
  latest: Written | null;
  before: Written | null;
  told: number;
  written: readonly Written[];
}

export interface Telling {
  id?: string;
  by?: string;
  seen: boolean;
  lit?: boolean;
}

interface Half {
  id: string;
  by: string;
  written: Written;
}

const NOTHING: Scene = { ties: [], gone: [], lights: [], latest: null, before: null, told: -ARRIVAL, written: [] };

function same(one: Party, name: string, other: Party, called: string): boolean {
  if (one.at === 'away' || one.at === 'you' || other.at === 'away' || other.at === 'you') return one.at === other.at && (one.at === 'you' || name === called);
  if (one.key !== other.key) return false;
  return one.at === 'agent' ? other.at === 'agent' && one.id === other.id : other.at === 'session';
}

const sameWay = (one: Message, other: Message): boolean => same(one.from, one.names[0], other.from, other.names[0]) && same(one.to, one.names[1], other.to, other.names[1]);

const opposite = (one: Message, other: Message): boolean => same(one.from, one.names[0], other.to, other.names[1]) && same(one.to, one.names[1], other.from, other.names[0]);

export const along = (one: Message, other: Message): boolean => sameWay(one, other) || opposite(one, other);

const sameReader = (one: Message, other: Message): boolean => same(one.to, one.names[1], other.to, other.names[1]);

const betweenSessions = ({ from, to }: Message): boolean => (from.at === 'session' && (to.at === 'session' || to.at === 'away')) || (from.at === 'away' && to.at === 'session');

const moves = (light: Light, now: number): boolean => now < light.since + TRAVEL + ARRIVAL;

const lastOf = <T>(all: readonly T[], most: number): T[] => all.slice(Math.max(0, all.length - most));

export const settled = (since: number, now: number): boolean => now >= since + ARRIVAL;

export class LightQueue {
  private shown: readonly Light[] = [];
  private waiting: Light[] = [];

  get lights(): readonly Light[] {
    return this.shown;
  }

  add(written: Written, now: number): void {
    const { message } = written;
    const ahead = this.shown.filter((light) => moves(light, now) && along(light.message, message)).length;
    const behind = this.waiting.filter((light) => along(light.message, message));
    const last = behind.at(-1);
    const light: Light = { ...written, count: 1, since: now, comes: now, read: now, leaving: false };
    const joins = last && ahead + behind.length > 1 && sameWay(message, last.message);
    this.waiting = joins ? this.waiting.map((other) => (other === last ? { ...light, count: last.count + 1 } : other)) : [...this.waiting, light];
  }

  step(now: number, found: (message: Message) => boolean): void {
    const arrived: Message[] = [];
    let lights = [...this.shown]
      .reverse()
      .filter(({ message, since, read }) => {
        const replaced = arrived.some((other) => sameReader(other, message));
        if (since + TRAVEL <= now) arrived.push(message);
        return !replaced && now < read + ARRIVAL;
      })
      .reverse()
      .map((light) => (light.read <= now && !light.leaving ? { ...light, leaving: true } : light));
    const waiting: Light[] = [];
    for (const light of this.waiting) {
      if (now >= light.since + WAITS) continue;
      const going = lights.filter((other) => moves(other, now));
      const turn = going.length < AT_ONCE && ![...going, ...waiting].some((other) => along(other.message, light.message));
      if (!turn || !found(light.message)) {
        waiting.push(light);
        continue;
      }
      const arrives = now + TRAVEL;
      const there = lights.filter((other) => other.read > now && sameReader(other.message, light.message));
      lights = lights.map((other) => (there.includes(other) && other.read < arrives ? { ...other, read: arrives } : other));
      lights.push({ ...light, since: now, comes: there.at(-1)?.comes ?? arrives, read: now + SHOWN });
    }
    this.waiting = waiting;
    if (lights.length !== this.shown.length || lights.some((light, i) => light !== this.shown[i])) this.shown = lights;
  }

  due(now: number): number | null {
    const lights = this.shown;
    const replacing = lights.filter((light) => now < light.since + TRAVEL && lights.some((other) => other !== light && sameReader(other.message, light.message)));
    const at = [
      ...lights.map(({ read }) => (read > now ? read : read + ARRIVAL)),
      ...replacing.map(({ since }) => since + TRAVEL),
      ...this.waiting.map(({ since }) => since + WAITS),
      ...(this.waiting.length ? lights.filter((light) => moves(light, now)).map(({ since }) => since + TRAVEL + ARRIVAL) : []),
    ];
    return at.length ? Math.max(0, Math.min(...at) - now) : null;
  }

  busy(now: number): Light[] {
    return [...this.shown.filter((light) => moves(light, now)), ...this.waiting];
  }

  clear(): void {
    this.waiting = [];
    if (this.shown.length) this.shown = [];
  }
}

export class Traffic {
  private current: Scene = NOTHING;
  private readonly queue = new LightQueue();
  private readonly known = new Map<string, string[]>();
  private halves: Half[] = [];
  private count = 0;

  get scene(): Scene {
    return this.current;
  }

  tell(message: Message, { id, by = '', seen, lit = true }: Telling, now: number): Written | null {
    if (id !== undefined && !this.remember(id, by)) return null;
    const written = { id: ++this.count, message };
    const { latest, written: all } = this.current;
    const since = seen ? now : now - ARRIVAL;
    this.set({ latest: written, before: seen ? latest : null, told: since, written: lastOf([...all, written], REMEMBERED) });
    if (betweenSessions(message)) this.join(written, since, seen);
    if (seen && lit) this.queue.add(written, now);
    this.forget(now, seen);
    return lit ? written : null;
  }

  light(message: Message, now: number): void {
    this.queue.add({ id: ++this.count, message }, now);
  }

  tellEnd(message: Message, { id, by = '', seen }: Telling, now: number): Written | null {
    if (id === undefined) return this.tell(message, { seen, lit: false }, now);
    if (this.knows(id)) {
      this.remember(id, by);
      return null;
    }
    const { written: half, by: first = by } = this.halves.find((other) => other.id === id) ?? {};
    if (!half) {
      const mine = this.halves.filter((other) => other.by === by);
      const over = mine.length < REMEMBERED ? null : mine[0];
      this.halves = [...this.halves.filter((other) => other !== over), { id, by, written: { id: this.count + 1, message } }];
      return this.tell(message, { seen, lit: false }, now);
    }
    const wrote = message.to.at === 'away';
    if (wrote === (half.message.to.at === 'away')) return null;
    this.halves = this.halves.filter((other) => other.id !== id);
    this.set({ ties: this.current.ties.filter((tie) => tie.message !== half.message), written: this.current.written.filter((one) => one.id !== half.id) });
    const [from, to] = wrote ? [message, half.message] : [half.message, message];
    const whole = this.tell({ ...from, to: to.to, names: [from.names[0], to.names[1]] }, { id, by, seen }, now);
    this.remember(id, first);
    return whole;
  }

  step(now: number, found: (message: Message) => boolean): void {
    this.queue.step(now, found);
    const { before, told } = this.current;
    if (this.queue.lights !== this.current.lights) this.set({ lights: this.queue.lights });
    if (before && settled(told, now)) this.set({ before: null });
    this.forget(now, true);
  }

  unseen(now: number): void {
    this.queue.clear();
    const { ties, gone, lights, before, told } = this.current;
    if (!gone.length && !lights.length && !before && settled(told, now) && ties.every((tie) => settled(tie.since, now))) return;
    this.set({ lights: this.queue.lights, gone: [], before: null, told: now - ARRIVAL, ties: ties.map((tie) => ({ ...tie, since: Math.min(tie.since, now - ARRIVAL) })) });
  }

  due(now: number): number | null {
    const { gone, before, told } = this.current;
    const lights = this.queue.due(now);
    const at = [...(lights === null ? [] : [now + lights]), ...gone.map(({ since }) => since + ARRIVAL), ...(before ? [told + ARRIVAL] : [])];
    return at.length ? Math.max(0, Math.min(...at) - now) : null;
  }

  private knows(id: string): boolean {
    return [...this.known.values()].some((ids) => ids.includes(id));
  }

  private remember(id: string, by: string): boolean {
    const known = this.knows(id);
    const mine = this.known.get(by) ?? [];
    if (!mine.includes(id)) this.known.set(by, lastOf([...mine, id], REMEMBERED));
    return !known;
  }

  private join(written: Written, since: number, seen: boolean): void {
    const { message } = written;
    const { ties, gone } = this.current;
    const before = ties.find((tie) => along(tie.message, message));
    const others = ties.filter((tie) => tie !== before);
    if (before && sameWay(message, before.message)) return this.set({ ties: [...others, { ...before, message }] });
    const tie: Tie = { ...written, since, joined: before?.joined ?? written.id };
    this.set({ ties: [...others, tie], gone: before && seen ? [...gone, { ...before, since }] : gone });
  }

  private forget(now: number, seen: boolean): void {
    const { ties, gone } = this.current;
    const newest = ties.at(-1);
    const half = !!newest && this.halves.some(({ written }) => written.message === newest.message);
    const busy = this.queue.busy(now);
    const over = Math.max(0, ties.length - PAIRS - (half ? 1 : 0));
    const goes = ties.filter((tie) => !busy.some((light) => along(light.message, tie.message))).slice(0, over);
    const going = gone.filter((tie) => !settled(tie.since, now));
    if (!goes.length && going.length === gone.length) return;
    this.set({ ties: goes.length ? ties.filter((tie) => !goes.includes(tie)) : ties, gone: seen ? [...going, ...goes.map((tie) => ({ ...tie, since: now }))] : going });
  }

  private set(next: Partial<Scene>): void {
    this.current = { ...this.current, ...next };
  }
}
