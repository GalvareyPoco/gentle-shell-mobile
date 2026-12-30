import { chatKey, NEW_CHAT, type ChatWork, type ChatWorks, type Held } from '../conversation/chatWork';
import { messageLine, withFiles, type AttachedFile } from '../conversation/files';
import type { AnswerPayload } from '../conversation/types';
import type { PickedImage } from '../conversation/ui/images';
import { t } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { RelayClient } from '../relay/client';
import { systemClock, type Clock } from '../relay/clock';
import { notDone, RelayRequestError } from '../relay/errors';
import type { SessionEntry, SessionQuestion, SessionSubagent } from '../relay/protocol';
import { tabKey } from '../state/tabs';
import { answerInWords, answerQuestion, type WordsReply } from './answer';
import { deliver, reasonOf } from './deliver';
import { marksOne, ownWords, saidWith } from './question';
import { isGone, type CenterSession, type Place } from './rules';
import { oneLine } from './text';
import { fillEach } from './words';

const SAID_LETTERS = 120;
const NO_IMAGES: readonly PickedImage[] = [];
const NO_FILES: readonly AttachedFile[] = [];

const OWN_SCREEN: ReadonlySet<string> = new Set(['/reload', '/exit', '/quit']);

export interface TalkHosts {
  client(machineId: string): RelayClient | undefined;
}

export interface SessionRef {
  machineId: string;
  sessionId: string;
  title: string;
  cwd?: string;
}

export interface Recipient extends SessionRef {
  key: string;
  draft: string;
  subagent?: SessionSubagent;
}

export interface Note {
  kind: 'sent' | 'info' | 'refused';
  text: string;
  open?: SessionRef;
  undo?: string;
}

export interface Answered {
  more: boolean;
  marked?: boolean;
  behind: readonly string[];
}

export interface Screen {
  id: object;
  wide: boolean;
}

interface Over {
  under: Recipient | null;
}

export interface TalkState {
  chosen: Recipient | null;
  sheet: Over | null;
  panelOver: Over | null;
  screen: Screen | null;
  reading: SessionQuestion | null;
  answered: Answered | null;
  replying: readonly string[];
  passing: readonly string[];
  place: Place | null;
  sending: readonly string[];
  note: Note | null;
}

export interface TalkOptions {
  chats: ChatWorks<PickedImage>;
  clock?: Clock;
  onSent?(to: { key: string; title: string }, text: string, sent?: string): void;
}

export const askKey = (sessionKey: string, id: string): string => JSON.stringify([sessionKey, id]);

export function laidOut(state: TalkState, screen: Screen): TalkState {
  const { chosen, screen: was, sheet, panelOver } = state;
  if (was?.id === screen.id && was.wide === screen.wide) return state;
  if (screen.wide) return { ...state, screen, sheet: null, panelOver: sheet ?? panelOver };
  const narrowed = was?.id === screen.id && was.wide && chosen ? { under: null } : null;
  return { ...state, screen, sheet: sheet ?? panelOver ?? narrowed, panelOver: null };
}

export function fieldsOf({ chosen, sheet }: TalkState, sessions: readonly CenterSession[]): { dock: Recipient | null; over: Recipient | null } {
  const drawn = sheet && chosen && sessions.some((session) => session.key === chosen.key);
  return drawn ? { dock: sheet.under, over: chosen } : { dock: chosen, over: null };
}

function aboutSubagent({ agent, task }: SessionSubagent, text: string): string {
  return task ? t('command_center.about_task', { name: agent, task, text }) : t('command_center.about', { name: agent, text });
}

export class Talk {
  private state: TalkState = { chosen: null, sheet: null, panelOver: null, screen: null, reading: null, answered: null, replying: [], passing: [], place: null, sending: [], note: null };
  private readonly out = new Map<string, Held<PickedImage>>();
  private readonly passing = new Map<string, { question: SessionQuestion; ref: SessionRef; stop(why: 'kept' | 'lost'): void }>();
  private readonly done = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly chats: ChatWorks<PickedImage>;
  private readonly clock: Clock;
  private readonly onSent: NonNullable<TalkOptions['onSent']>;
  private machines: readonly MachineView[] | null = null;
  private said: { draft: string; text: string } | null = null;

  constructor(options: TalkOptions) {
    this.chats = options.chats;
    this.clock = options.clock ?? systemClock;
    this.onSent = options.onSent ?? (() => undefined);
    void this.chats.load().then(() => this.set({}));
  }

  snapshot = (): TalkState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  text = (draft: string): string => this.out.get(draft)?.text ?? this.chats.chat(draft).draft?.text ?? '';

  images = (draft: string): readonly PickedImage[] => (this.out.get(draft) ?? this.chats.chat(draft).draft)?.images ?? NO_IMAGES;

  files = (draft: string): readonly AttachedFile[] => (this.out.get(draft) ?? this.chats.chat(draft).draft)?.files ?? NO_FILES;

  holds = (draft: string): boolean => this.text(draft).trim() !== '' || this.images(draft).length + this.files(draft).length > 0;

  chat = (draft: string): ChatWork<PickedImage> => this.chats.chat(draft);

  why = (draft: string): string => this.chats.chat(draft).why || (this.said?.draft === draft ? this.said.text : '');

  write(draft: string, text: string): void {
    if (this.out.has(draft)) return;
    this.chats.chat(draft).write(text);
    this.set({ note: null });
  }

  receives(draft: string): () => void {
    const off = this.chats.chat(draft).subscribe(() => this.set({}));
    this.set({});
    return off;
  }

  drawnOn(screen: Screen): void {
    const { sheet, panelOver } = laidOut(this.state, screen);
    this.set({ screen, sheet, panelOver });
  }

  open(session: SessionRef, hosts: TalkHosts, subagent?: SessionSubagent): void {
    const { chosen: under, screen } = this.state;
    const to = this.talkTo(session, hosts, subagent);
    this.set(to ? { ...to, sheet: screen?.wide ? null : { under }, note: null } : { note: null });
  }

  choose(session: SessionRef | null, hosts: TalkHosts, subagent?: SessionSubagent): void {
    const to = session && this.talkTo(session, hosts, subagent);
    if (to) return this.set({ ...to, note: null });
    const { sheet, note } = this.state;
    this.set({ ...this.under(), note: sheet && note?.kind === 'sent' ? note : null });
    this.leaveGone();
  }

  private talkTo(session: SessionRef, hosts: TalkHosts, subagent?: SessionSubagent): Pick<TalkState, 'chosen' | 'reading' | 'answered'> | null {
    const client = hosts.client(session.machineId);
    const chosen = this.recipient(session, client, subagent);
    return chosen && { chosen, reading: this.asksOf(chosen, client?.sessions), answered: null };
  }

  private under(): Pick<TalkState, 'chosen' | 'sheet' | 'panelOver' | 'reading' | 'answered'> {
    const { sheet, panelOver } = this.state;
    const chosen = (sheet ?? panelOver)?.under ?? null;
    const listed = this.machines?.find((view) => view.machine.id === chosen?.machineId)?.sessions;
    return { chosen, sheet: null, panelOver: null, reading: chosen && this.asksOf(chosen, listed), answered: null };
  }

  private asksOf(to: Recipient, listed: readonly SessionEntry[] | null | undefined): SessionQuestion | null {
    return to.subagent ? null : this.toRead(to.key, asksNow(listed, to.sessionId));
  }

  setPlace(place: Place): void {
    this.set({ place, chosen: null, sheet: null, panelOver: null, reading: null, answered: null, note: null });
  }

  readOn(sessions: readonly CenterSession[]): void {
    const { chosen } = this.state;
    if (!chosen) return;
    const session = sessions.find((other) => other.key === chosen.key);
    this.set({ reading: this.toRead(chosen.key, session?.question), answered: null, note: null });
  }

  advance(sessions: readonly CenterSession[], asking: readonly CenterSession[], hosts: TalkHosts): void {
    const { chosen, reading, answered } = this.state;
    if (!chosen || chosen.subagent || this.passing.has(chosen.key)) return;
    const session = sessions.find((other) => other.key === chosen.key);
    if (!session || session.state === 'away') return;
    const asks = this.toRead(chosen.key, session.question);
    const writing = this.holds(chosen.draft) || this.chats.chat(chosen.draft).attaching;
    if (!answered) {
      if (!reading && asks && !writing) this.set({ reading: asks });
      return;
    }
    if (session.question && this.isAnswered(chosen.key, session.question.id)) return;
    const again = answered.marked && asks?.title === reading?.title;
    if (asks) return this.set(writing && !again ? { answered: null } : { reading: asks, answered: null });
    if (answered.more && session.state === 'working') return;
    if (writing || session.state === 'needs') return this.set({ reading: null, answered: null });
    const next = answered.behind.map((key) => asking.find((other) => other.key === key)).find(Boolean) ?? asking[0];
    const to = next ? this.recipient(next, hosts.client(next.machineId)) : null;
    if (to && next) return this.set({ chosen: to, reading: this.toRead(to.key, next.question), answered: null });
    this.set(this.under());
    this.leaveGone();
  }

  say(note: Note | null): void {
    this.set({ note });
  }

  follow(machines: readonly MachineView[], shown = true): void {
    this.machines = machines;
    if (!shown && this.state.sheet) this.set(this.under());
    for (const { ref, stop } of [...this.passing.values()]) if (isGone(machines, ref.machineId, ref.sessionId)) stop('lost');
    this.leaveGone();
  }

  private leaveGone(lostBefore = false): void {
    const { chosen } = this.state;
    if (!chosen || !this.machines || !isGone(this.machines, chosen.machineId, chosen.sessionId)) return;
    const lost = this.chats.chat(chosen.draft).close(NEW_CHAT).lost || lostBefore;
    const closed = t('command_center.closed');
    this.set({ ...this.under(), note: { kind: 'info', text: lost ? `${closed} ${t('native.center.attached_lost')}` : closed } });
    this.leaveGone(lost);
  }

  private whyNotYet(draft: string): string | null {
    const work = this.chats.chat(draft);
    if (work.attaching) return t('native.composer.attaching');
    if (!work.filesLost) return null;
    const { why } = work;
    work.told();
    return why;
  }

  whySaid = (draft: string): void => {
    this.said = { draft, text: this.why(draft) };
    this.chats.chat(draft).told();
  };

  private hold(draft: string): Held<PickedImage> | null {
    const held = this.chats.chat(draft).hold();
    if (held) this.out.set(draft, held);
    return held;
  }

  async send(to: (SessionRef & Partial<Pick<Recipient, 'subagent' | 'draft'>>) | Place, hosts: TalkHosts): Promise<void> {
    const client = hosts.client(to.machineId);
    if (!client || client.state !== 'connected') return this.set({ note: { kind: 'refused', text: t('command_center.refused.away') } });
    const isNew = 'root' in to;
    const subagent = isNew ? undefined : to.subagent;
    const from = isNew ? NEW_CHAT : (to.draft ?? chatKey(client, to.sessionId, subagent?.id));
    const text = this.text(from).trim();
    if (this.out.has(from) || !(this.holds(from) || this.chats.chat(from).attaching)) return;
    if (!subagent && OWN_SCREEN.has(text)) return this.set({ note: { kind: 'refused', text: t('native.center.command_refused', { command: text }), open: isNew ? undefined : refOf(to) } });
    if (!subagent && text.startsWith('!')) return this.set({ note: { kind: 'refused', text: t('native.center.shell_refused'), open: isNew ? undefined : refOf(to) } });
    const notYet = this.whyNotYet(from);
    if (notYet) return this.set({ note: { kind: 'refused', text: notYet, open: isNew ? undefined : refOf(to) } });
    const held = this.hold(from);
    if (!held) return;
    this.set({ note: null });
    await this.chats.load();
    const session = isNew ? await this.start(to, client) : refOf(to);
    if (!session) return;
    held.goesTo(chatKey(client, session.sessionId, subagent?.id));
    const { images, files } = held;
    const goes = { text: subagent ? aboutSubagent(subagent, text) : text, images, files };
    const machine = isNew ? to.machineName : (this.machines?.find((view) => view.machine.id === to.machineId)?.machine.name ?? '');
    const done = await deliver(client, session.sessionId, goes, machine, this.clock);
    if (done.kind === 'sent') {
      const sent = subagent ? fillEach(t('command_center.sent_about'), session.title, subagent.name) : t('command_center.sent', session.title);
      const words = isNew ? t('command_center.sent_new', to.name) : sent;
      this.onSent({ key: tabKey(session.machineId, session.sessionId), title: isNew ? t('command_center.new_session_in', to.name) : session.title }, inWords(held), done.message);
      return this.over(from, { kind: 'sent', text: words, open: session });
    }
    const why = done.kind === 'unsure' ? 'native.conversation.queue_unsure' : 'native.conversation.queue_not_sent';
    const without = isNew && done.kind === 'notSent';
    this.failed(from, without ? t('command_center.refused.started', { machine: to.machineName, why: done.reason }) : t(why, { reason: done.reason }), session, client);
  }

  async answer(question: SessionQuestion, payload: AnswerPayload, said: string, hosts: TalkHosts, asking: readonly CenterSession[], more = false): Promise<void> {
    const at = this.mayAnswer(question, hosts);
    if (!at) return;
    const { to, client, ask } = at;
    const behind = behindOf(asking, to.key);
    this.set({ replying: [...this.state.replying, ask], note: null });
    const reply = await answerQuestion(client, to.sessionId, question.id, payload, this.clock);
    this.set({ replying: this.state.replying.filter((other) => other !== ask) });
    if (reply.kind === 'sent') {
      const marked = 'value' in payload && marksOne(question, payload.value);
      return this.answeredWith(to, question, said, { more: more || marked, marked, behind });
    }
    const here = this.state.chosen?.key === to.key;
    const why = whyNot(reply);
    if (reply.kind === 'unsure') this.done.add(ask);
    this.set({ note: { kind: 'refused', text: here ? why : `${to.title}: ${why}`, open: reply.kind === 'unsure' ? refOf(to) : undefined } });
  }

  async answerWith(question: SessionQuestion, hosts: TalkHosts, asking: readonly CenterSession[], more = false): Promise<void> {
    const at = this.mayAnswer(question, hosts);
    if (!at) return;
    const { to, client, ask } = at;
    const from = to.draft;
    const text = this.text(from).trim();
    const { attached } = this.chats.chat(from);
    if ((!text && !attached) || this.out.has(from)) return;
    const notYet = attached ? t('native.center.attached_refused') : this.whyNotYet(from);
    if (notYet) return this.set({ note: { kind: 'refused', text: notYet, open: refOf(to) } });
    const behind = behindOf(asking, to.key);
    if (!this.hold(from)) return;
    this.set({ note: null });
    await this.chats.load();
    const own = ownWords(question);
    const reply: WordsReply = own === null ? await answerQuestion(client, to.sessionId, question.id, { value: text }, this.clock) : await this.passWords(to, question, own, text, client);
    if (reply.kind === 'sent') {
      this.arrived(from);
      if (reply.line !== undefined) this.done.add(askKey(to.key, reply.line));
      return this.answeredWith(to, question, saidWith(question, text), { more, behind });
    }
    if (reply.kind === 'unsure' || reply.kind === 'lost' || reply.line !== undefined) this.done.add(ask);
    if (reply.kind === 'unsure' && reply.line !== undefined) this.done.add(askKey(to.key, reply.line));
    else if (reply.line !== undefined) this.readLine(to, question, reply.line);
    this.failed(from, whyNot(reply), refOf(to), client);
  }

  keepWords(sessionKey: string): void {
    this.passing.get(sessionKey)?.stop('kept');
  }

  private async passWords(to: Recipient, question: SessionQuestion, own: string, text: string, client: RelayClient): Promise<WordsReply> {
    const onWaiting = (stop: (why: 'kept' | 'lost') => void) => {
      this.passing.set(to.key, { question, ref: refOf(to), stop });
      this.set({ passing: [...this.passing.keys()] });
    };
    try {
      return await answerInWords(client, to.sessionId, question.id, own, text, this.clock, { onWaiting });
    } finally {
      this.passing.delete(to.key);
      this.set({ passing: [...this.passing.keys()] });
    }
  }

  private mayAnswer(question: SessionQuestion, hosts: TalkHosts): { to: Recipient; client: RelayClient; ask: string } | null {
    const { chosen: to, reading } = this.state;
    if (!to) return null;
    const ask = askKey(to.key, question.id);
    if (this.done.has(ask) || this.state.replying.includes(ask) || this.passing.has(to.key)) return null;
    const client = hosts.client(to.machineId);
    if (!client || client.state !== 'connected') {
      this.set({ note: { kind: 'refused', text: t('command_center.away') } });
      return null;
    }
    if (reading?.id === question.id && asksNow(client.sessions, to.sessionId)?.id === question.id) return { to, client, ask };
    this.set({ note: { kind: 'refused', text: t('command_center.not_sent') } });
    return null;
  }

  private readLine(to: Recipient, list: SessionQuestion, id: string): void {
    const { chosen, reading } = this.state;
    if (chosen?.key === to.key && reading?.id === list.id) this.set({ reading: { id, method: 'input', title: list.title, message: '', options: [], cut: false } });
  }

  private answeredWith(to: Recipient, question: SessionQuestion, said: string, answered: Answered): void {
    this.done.add(askKey(to.key, question.id));
    const note: Note | null = answered.marked ? null : { kind: 'sent', text: fillEach(t('command_center.sent_answer'), to.title, oneLine(said, SAID_LETTERS)) };
    const { chosen, reading } = this.state;
    const here = chosen?.key === to.key && reading?.id === question.id;
    if (note) this.onSent(to, said);
    this.set(here ? { answered, note } : { note });
  }

  private toRead(sessionKey: string, asks: SessionQuestion | undefined): SessionQuestion | null {
    const passing = this.passing.get(sessionKey);
    if (passing) return passing.question;
    return asks && !this.isAnswered(sessionKey, asks.id) ? asks : null;
  }

  isAnswered = (sessionKey: string, id: string): boolean => this.done.has(askKey(sessionKey, id));

  private async start(place: Place, client: RelayClient): Promise<SessionRef | null> {
    let why = t('native.center.start_unsure', { reason: t('native.shell.open_no_session') });
    try {
      const sessionId = await client.open(place.root);
      if (sessionId) return { machineId: place.machineId, sessionId, title: place.name, cwd: place.root };
    } catch (error) {
      why = whyNotStarted(error, place.machineName);
    }
    this.failed(NEW_CHAT, why);
    return null;
  }

  private failed(from: string, why: string, session?: SessionRef, client?: RelayClient): void {
    const held = this.out.get(from)!;
    const gone = !!session && !!this.machines && isGone(this.machines, session.machineId, session.sessionId);
    this.out.delete(from);
    const back = held.comesBack(why, gone ? NEW_CHAT : undefined);
    const says = gone ? this.why(back) || why : why;
    const nobody = this.state.chosen === null;
    const chosen = nobody && session && !gone && from === NEW_CHAT && !this.holds(NEW_CHAT) ? this.recipient(session, client) : this.state.chosen;
    const inField = (chosen?.draft ?? NEW_CHAT) === back;
    this.set({ chosen, note: { kind: 'refused', text: inField || !session ? says : `${session.title}: ${says}`, open: gone ? undefined : session } });
  }

  private arrived(from: string): void {
    this.out.get(from)?.arrived();
    this.out.delete(from);
  }

  private over(from: string, note: Note): void {
    this.arrived(from);
    this.set({ note });
  }

  private recipient(session: SessionRef, client: RelayClient | undefined, subagent?: SessionSubagent): Recipient | null {
    if (!client) return null;
    const to: Recipient = { ...refOf(session), key: tabKey(session.machineId, session.sessionId), draft: chatKey(client, session.sessionId, subagent?.id) };
    return subagent ? { ...to, subagent } : to;
  }

  private set(next: Partial<TalkState>): void {
    const { state } = this;
    if ('note' in next) this.said = null;
    const { draft } = { ...state, ...next }.chosen ?? {};
    const elsewhere = draft !== undefined && !this.out.has(draft) && this.chats.chat(draft).onItsWay;
    const sending = [...this.out.keys(), ...(elsewhere ? [draft] : [])];
    const same = sending.length === state.sending.length && sending.every((draft, i) => draft === state.sending[i]);
    if (!same || Object.entries(next).some(([field, value]) => state[field as keyof TalkState] !== value)) {
      this.state = { ...state, ...next, sending: same ? state.sending : sending };
    }
    for (const listener of [...this.listeners]) listener();
  }
}

function inWords({ text, images, files }: Held<PickedImage>): string {
  const said = messageLine(files.length ? withFiles(text, files.map((file) => file.name)) : text);
  return said || (images.length ? t('native.conversation.images') : '');
}

function refOf({ machineId, sessionId, title, cwd }: SessionRef): SessionRef {
  return cwd === undefined ? { machineId, sessionId, title } : { machineId, sessionId, title, cwd };
}

function asksNow(listed: readonly SessionEntry[] | null | undefined, sessionId: string): SessionQuestion | undefined {
  const entry = listed?.find((session) => session.id === sessionId);
  return entry?.state === 'waiting' ? entry.question : undefined;
}

function behindOf(asking: readonly CenterSession[], sessionKey: string): string[] {
  const keys = asking.map((session) => session.key);
  const place = keys.indexOf(sessionKey) + 1;
  return [...keys.slice(place), ...keys.slice(0, place)].filter((key) => key !== sessionKey);
}

function whyNotStarted(error: unknown, machine: string): string {
  if (notDone(error)) return t('command_center.refused.there', { machine, why: reasonOf(error) });
  if (error instanceof RelayRequestError && error.kind === 'closed') return t('command_center.refused.unknown', { machine });
  return t('native.center.start_unsure', { reason: reasonOf(error) });
}

function whyNot(reply: Exclude<WordsReply, { kind: 'sent' }>): string {
  switch (reply.kind) {
    case 'over':
      return t('command_center.not_sent');
    case 'unconfirmed':
      return t('command_center.unconfirmed');
    case 'again':
      return t('command_center.own_words_again');
    case 'lost':
      return t('command_center.own_words_lost');
    case 'kept':
      return t('command_center.own_words_kept');
    case 'failed':
      return t('native.center.answer_failed', { reason: reply.reason });
    case 'unsure':
      return t('native.center.answer_unsure', { reason: reply.reason });
  }
}
