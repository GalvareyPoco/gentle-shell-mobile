import type { Fleet, FleetLetters, MachineView } from '../../machines/fleet';
import { systemClock, type Clock, type TimerHandle } from '../../relay/clock';
import type { Letter, LetterEnd } from '../../relay/protocol';
import { sessionTitle } from '../../shell/sidebar';
import { tabKey } from '../../state/tabs';
import { oneLine } from '../text';
import { Flashes } from './flashes';
import { LEAST_MS, settled, Traffic, type Message, type Party, type Scene, type Written } from './traffic';

const LETTERS_MOST = 160;
const NAME_LETTERS = 80;
const ECHO_MS = 10_000;

interface Here {
  machineId: string;
  sessionId: string;
}

interface Word {
  key: string;
  text: string;
  until: number;
}

const line = (text: string): string => oneLine(text, LETTERS_MOST);
const called = (name: string | undefined): string => (name ? oneLine(name, NAME_LETTERS) : '');

export class Letters {
  readonly flashes: Flashes;
  private readonly traffic = new Traffic();
  private readonly listeners = new Set<() => void>();
  private found: (message: Message) => boolean = () => false;
  private seen = false;
  private under = false;
  private owed: Message[] = [];
  private timer: TimerHandle | null = null;
  private ours: Word[] = [];
  private theirs: Word[] = [];

  constructor(private readonly clock: Clock = systemClock) {
    this.flashes = new Flashes(clock);
  }

  snapshot = (): Scene => this.traffic.scene;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  follow(fleet: Pick<Fleet, 'subscribeLetters' | 'snapshot'>): () => void {
    return fleet.subscribeLetters((told) => this.take(told, fleet.snapshot().machines));
  }

  wrote(to: { key: string; title: string }, text: string, sent = text): void {
    const told = this.toldAlready('theirs', 'ours', to.key, sent);
    const message = this.yours(to.key, to.title, text);
    if (this.under) this.owed.push(message);
    if (!told) this.hear(() => [this.traffic.tell(message, { seen: this.seen }, message.when)]);
  }

  fresh = (since: number): boolean => !settled(since, this.clock.now());

  watch(seen: boolean, under = false): void {
    this.under = !seen && under;
    const owed = this.under ? [] : this.owed.splice(0);
    if (seen === this.seen) return;
    this.seen = seen;
    this.change(() => {
      const now = this.clock.now();
      if (!seen) return this.traffic.unseen(now);
      for (const message of owed) this.traffic.light(message, now);
    });
  }

  look(found: (message: Message) => boolean): void {
    this.found = found;
    this.change(() => undefined);
  }

  private take({ machineId, first, sessions }: FleetLetters, machines: readonly MachineView[]): void {
    const seen = this.seen && !first;
    const tell = () => sessions.flatMap(({ sessionId, letters }) => letters.map((letter) => this.tell(letter, { machineId, sessionId }, machines, seen)));
    if (first) this.change(() => void tell());
    else this.hear(tell);
  }

  private hear(tell: () => (Written | null)[]): void {
    let news: (Written | null)[] = [];
    this.change(() => void (news = tell()));
    this.flashes.hear(news.filter((written) => written !== null));
  }

  private tell(letter: Letter, here: Here, machines: readonly MachineView[], seen: boolean): Written | null {
    const now = this.clock.now();
    const [from, writes] = this.end(letter.from, here, machines);
    const [to, gets] = this.end(letter.to, here, machines);
    if (from.at === 'you' && to.at === 'session') {
      return this.toldAlready('ours', 'theirs', to.key, letter.text) ? null : this.traffic.tell(this.yours(to.key, gets, letter.text), { seen }, now);
    }
    const message: Message = { from, to, names: [writes, gets], kind: letter.kind, text: line(letter.text), when: now };
    const ends = [letter.from.at, letter.to.at];
    const ofTwo = ends.includes('session') || ends.includes('linked');
    const id = letter.id === undefined || ofTwo ? letter.id : JSON.stringify([here.machineId, here.sessionId, letter.id]);
    const telling = { id, by: here.machineId, seen };
    return ends.includes('linked') ? this.traffic.tellEnd(message, telling, now) : this.traffic.tell(message, telling, now);
  }

  private end(end: LetterEnd, { machineId, sessionId }: Here, machines: readonly MachineView[]): [Party, string] {
    const titled = (of: string, id: string) => {
      const entry = machines.find((view) => view.machine.id === of)?.sessions.find((session) => session.id === id);
      return entry ? sessionTitle(entry) : '';
    };
    switch (end.at) {
      case 'you':
        return [{ at: 'you' }, ''];
      case 'itself':
        return [{ at: 'session', key: tabKey(machineId, sessionId) }, titled(machineId, sessionId)];
      case 'subagent':
        return [{ at: 'agent', key: tabKey(machineId, sessionId), id: end.id }, called(end.name)];
      case 'linked':
        return [{ at: 'away' }, called(end.name)];
      case 'session': {
        const here = machines.filter((view) => view.machine.id === machineId);
        for (const view of [...here, ...machines]) {
          const entry = view.sessions.find((session) => !session.closed && session.piId === end.id);
          if (entry) return [{ at: 'session', key: tabKey(view.machine.id, entry.id) }, sessionTitle(entry)];
        }
        return [{ at: 'away' }, called(end.name)];
      }
    }
  }

  private yours(key: string, title: string, text: string): Message {
    return { from: { at: 'you' }, to: { at: 'session', key }, names: ['', title], kind: 'message', text: line(text), when: this.clock.now() };
  }

  private toldAlready(by: 'ours' | 'theirs', other: 'ours' | 'theirs', key: string, text: string): boolean {
    const now = this.clock.now();
    const words = line(text);
    this[by] = this[by].filter((word) => word.until > now);
    const told = this[by].find((word) => word.key === key && word.text === words);
    if (told) this[by] = this[by].filter((word) => word !== told);
    else this[other] = [...this[other].filter((word) => word.until > now), { key, text: words, until: now + ECHO_MS }];
    return !!told;
  }

  private change(what: () => void): void {
    const was = this.traffic.scene;
    what();
    const now = this.clock.now();
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
    if (this.seen) {
      this.traffic.step(now, this.found);
      const due = this.traffic.due(now);
      if (due !== null) this.timer = this.clock.setTimeout(() => this.change(() => undefined), Math.max(LEAST_MS, due));
    }
    if (this.traffic.scene !== was) for (const listener of [...this.listeners]) listener();
  }
}
