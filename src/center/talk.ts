import { draftKey, sessionDraftKey, type DraftStore, type Returned } from '../conversation/drafts';
import type { AnswerPayload } from '../conversation/types';
import type { PickedImage } from '../conversation/ui/images';
import { t } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { RelayClient } from '../relay/client';
import { systemClock, type Clock } from '../relay/clock';
import { notDone, RelayRequestError } from '../relay/errors';
import type { SessionQuestion, SessionSubagent } from '../relay/protocol';
import { tabKey } from '../state/tabs';
import { answerInWords, answerQuestion, type WordsReply } from './answer';
import { deliver, reasonOf } from './deliver';
import { marksOne, ownWords, saidWith } from './question';
import { isGone, type CenterSession, type Place } from './rules';
import { oneLine } from './text';
import { fillEach } from './words';

export const NEW_DRAFT = draftKey('center', 'new');
const OUT_DRAFT = draftKey('center', 'out');
const SAID_LETTERS = 120;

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

export interface TalkState {
  chosen: Recipient | null;
  reading: SessionQuestion | null;
  answered: Answered | null;
  replying: readonly string[];
  passing: readonly string[];
  place: Place | null;
  sending: readonly string[];
  note: Note | null;
}

export interface TalkOptions {
  drafts: DraftStore<PickedImage>;
  clock?: Clock;
}

interface Out {
  text: string;
  draft: string;
}

function readOut(raw: string | undefined): Out[] {
  try {
    const saved: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(saved) ? saved.filter((out): out is Out => typeof out?.text === 'string' && typeof out.draft === 'string') : [];
  } catch {
    return [];
  }
}

export const askKey = (sessionKey: string, id: string): string => JSON.stringify([sessionKey, id]);

function draftOf(client: Pick<RelayClient, 'host' | 'port'>, sessionId: string, subagent?: SessionSubagent): string {
  const own = sessionDraftKey(client, sessionId);
  return subagent ? draftKey(own, subagent.id) : own;
}

function aboutSubagent({ agent, task }: SessionSubagent, text: string): string {
  return task ? t('command_center.about_task', { name: agent, task, text }) : t('command_center.about', { name: agent, text });
}

export class Talk {
  private state: TalkState = { chosen: null, reading: null, answered: null, replying: [], passing: [], place: null, sending: [], note: null };
  private readonly out = new Map<string, Out>();
  private readonly passing = new Map<string, { question: SessionQuestion; ref: SessionRef; stop(why: 'kept' | 'lost'): void }>();
  private readonly done = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly drafts: DraftStore<PickedImage>;
  private readonly clock: Clock;
  private readonly ready: Promise<void>;
  private machines: readonly MachineView[] | null = null;

  constructor(options: TalkOptions) {
    this.drafts = options.drafts;
    this.clock = options.clock ?? systemClock;
    this.ready = this.drafts.load().then(() => this.recover());
  }

  snapshot = (): TalkState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  text = (draft: string): string => this.out.get(draft)?.text ?? this.drafts.get(draft)?.text ?? '';

  why = (draft: string): string => this.drafts.get(draft)?.notes?.join(' ') ?? '';

  write(draft: string, text: string): void {
    if (this.out.has(draft)) return;
    this.drafts.set(draft, text, this.drafts.get(draft)?.images);
    this.set({ note: null });
  }

  receives(draft: string): () => void {
    const take = (back: Returned<PickedImage>) => {
      off();
      this.drafts.giveBack(draft, back);
      off = this.drafts.onReturned(draft, take);
      this.set({});
    };
    let off = this.drafts.onReturned(draft, take);
    return () => off();
  }

  choose(session: SessionRef | null, hosts: TalkHosts, subagent?: SessionSubagent): void {
    const client = session ? hosts.client(session.machineId) : undefined;
    const chosen = session && this.recipient(session, client, subagent);
    const reading = chosen && !subagent ? this.toRead(chosen.key, asksNow(client, chosen.sessionId)) : null;
    this.set({ chosen, reading, answered: null, note: null });
  }

  setPlace(place: Place): void {
    this.set({ place, chosen: null, reading: null, answered: null, note: null });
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
    const writing = this.text(chosen.draft).trim() !== '';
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
    this.set({ chosen: to, reading: to && next ? this.toRead(to.key, next.question) : null, answered: null });
  }

  say(note: Note | null): void {
    this.set({ note });
  }

  follow(machines: readonly MachineView[]): void {
    this.machines = machines;
    for (const { ref, stop } of [...this.passing.values()]) if (isGone(machines, ref.machineId, ref.sessionId)) stop('lost');
    const { chosen } = this.state;
    if (!chosen || !isGone(machines, chosen.machineId, chosen.sessionId)) return;
    const { text, files = [] } = this.drafts.get(chosen.draft) ?? {};
    const lost = this.hasAttached(chosen.draft) || this.drafts.unsaidLoss(chosen.draft).length > 0;
    this.drafts.picks(chosen.draft).cancel();
    this.drafts.clear(chosen.draft);
    for (const file of files) file.remove();
    if (text) this.drafts.giveBack(NEW_DRAFT, { text, images: [], notes: [] });
    const closed = t('command_center.closed');
    this.set({ chosen: null, reading: null, answered: null, note: { kind: 'info', text: lost ? `${closed} ${t('native.center.attached_lost')}` : closed } });
  }

  private hasAttached(draft: string): boolean {
    const { images = [], files = [] } = this.drafts.get(draft) ?? {};
    return images.length + files.length > 0 || this.drafts.picks(draft).pending();
  }

  private heldBack(draft: string): string | null {
    if (this.hasAttached(draft)) return t('native.center.attached_refused');
    const names = this.drafts.unsaidLoss(draft);
    if (!names.length) return null;
    this.drafts.lossSaid(draft);
    return t('native.composer.files_not_kept', { names: names.join(', ') });
  }

  whySaid = (draft: string): void => this.drafts.lossSaid(draft);

  async send(to: (SessionRef & Pick<Recipient, 'subagent'>) | Place, hosts: TalkHosts): Promise<void> {
    const client = hosts.client(to.machineId);
    if (!client || client.state !== 'connected') return this.set({ note: { kind: 'refused', text: t('command_center.refused.away') } });
    const isNew = 'root' in to;
    const subagent = isNew ? undefined : to.subagent;
    const from = isNew ? NEW_DRAFT : draftOf(client, to.sessionId, subagent);
    const text = this.text(from).trim();
    if (!text || this.out.has(from)) return;
    if (!subagent && OWN_SCREEN.has(text)) return this.set({ note: { kind: 'refused', text: t('native.center.command_refused', { command: text }), open: isNew ? undefined : refOf(to) } });
    if (!subagent && text.startsWith('!')) return this.set({ note: { kind: 'refused', text: t('native.center.shell_refused'), open: isNew ? undefined : refOf(to) } });
    const held = this.heldBack(from);
    if (held) return this.set({ note: { kind: 'refused', text: held, open: isNew ? undefined : refOf(to) } });
    this.out.set(from, { text, draft: from });
    this.drafts.sent(from, text);
    this.set({ note: null });
    await this.ready;
    this.keep();
    const session = isNew ? await this.start(to, client) : refOf(to);
    if (!session) return;
    const { draft } = this.recipient(session, client, subagent)!;
    this.out.set(from, { text, draft });
    this.keep();
    const done = await deliver(client, session.sessionId, subagent ? aboutSubagent(subagent, text) : text, this.clock);
    if (done.kind === 'sent') {
      const sent = subagent ? fillEach(t('command_center.sent_about'), session.title, subagent.name) : t('command_center.sent', session.title);
      const words = isNew ? t('command_center.sent_new', to.name) : sent;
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
    if (!text || this.out.has(from)) return;
    const held = this.heldBack(from);
    if (held) return this.set({ note: { kind: 'refused', text: held, open: refOf(to) } });
    const behind = behindOf(asking, to.key);
    this.out.set(from, { text, draft: from });
    this.drafts.sent(from, text);
    this.set({ note: null });
    await this.ready;
    this.keep();
    const own = ownWords(question);
    const reply: WordsReply = own === null ? await answerQuestion(client, to.sessionId, question.id, { value: text }, this.clock) : await this.passWords(to, question, own, text, client);
    if (reply.kind === 'sent') {
      this.out.delete(from);
      this.keep();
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
    if (reading?.id === question.id && asksNow(client, to.sessionId)?.id === question.id) return { to, client, ask };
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
    this.failed(NEW_DRAFT, why);
    return null;
  }

  private failed(from: string, why: string, session?: SessionRef, client?: RelayClient): void {
    const { text, draft } = this.out.get(from)!;
    const gone = !!session && !!this.machines && isGone(this.machines, session.machineId, session.sessionId);
    const back = gone ? NEW_DRAFT : draft;
    this.out.delete(from);
    this.drafts.giveBack(back, { text, images: [], notes: [why] });
    this.keep();
    const nobody = this.state.chosen === null;
    const chosen = nobody && session && !gone && from === NEW_DRAFT && !this.text(NEW_DRAFT) ? this.recipient(session, client) : this.state.chosen;
    const inField = (chosen?.draft ?? NEW_DRAFT) === back;
    this.set({ chosen, note: { kind: 'refused', text: inField || !session ? why : `${session.title}: ${why}`, open: gone ? undefined : session } });
  }

  private over(from: string, note: Note): void {
    this.out.delete(from);
    this.keep();
    this.set({ note });
  }

  private recipient(session: SessionRef, client: RelayClient | undefined, subagent?: SessionSubagent): Recipient | null {
    if (!client) return null;
    const to: Recipient = { ...refOf(session), key: tabKey(session.machineId, session.sessionId), draft: draftOf(client, session.sessionId, subagent) };
    return subagent ? { ...to, subagent } : to;
  }

  private keep(): void {
    const out = [...this.out.values()];
    this.drafts.set(OUT_DRAFT, out.length ? JSON.stringify(out) : '');
    void this.drafts.flush();
  }

  private recover(): void {
    const saved = readOut(this.drafts.get(OUT_DRAFT)?.text);
    const note = t('native.conversation.queue_unsure', { reason: t('native.center.app_closed') });
    for (const { draft, text } of saved) this.drafts.giveBack(draft, { text, images: [], notes: [note] });
    this.drafts.clear(OUT_DRAFT);
    this.set({});
  }

  private set(next: Partial<TalkState>): void {
    const sending = [...this.out.keys()];
    const { state } = this;
    const same = sending.length === state.sending.length && sending.every((draft, i) => draft === state.sending[i]);
    if (!same || Object.entries(next).some(([field, value]) => state[field as keyof TalkState] !== value)) {
      this.state = { ...state, ...next, sending: same ? state.sending : sending };
    }
    for (const listener of [...this.listeners]) listener();
  }
}

function refOf({ machineId, sessionId, title, cwd }: SessionRef): SessionRef {
  return cwd === undefined ? { machineId, sessionId, title } : { machineId, sessionId, title, cwd };
}

function asksNow(client: RelayClient | undefined, sessionId: string): SessionQuestion | undefined {
  const entry = client?.sessions?.find((session) => session.id === sessionId);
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
