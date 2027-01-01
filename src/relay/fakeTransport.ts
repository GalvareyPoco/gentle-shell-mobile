import { parseMachineLink } from '../discovery/links';
import { t } from '../i18n';
import { ALREADY_ATTACHED, NOT_ATTACHED } from './client';
import { FakeDesktop, type FakeDesktopOptions } from './fakeControls';
import { FakeConversation } from './fakeConversation';
import { FakeLogin } from './fakeLogin';
import { FakeNotify, type FakeNotifyOptions } from './fakeNotify';
import { FakeTools, type FakeToolsOptions } from './fakeTools';
import type { RelayMessage, SessionAgent, SessionEntry, FolderEntry } from './protocol';
import { PairingStartError, type Pairing, type PairedHost, type PairingListener, type RelayConnection, type RelayListener, type RelayTransport } from './transport';

type Schedule = (fn: () => void) => void;

const later: Schedule = (fn) => {
  setTimeout(fn, 0);
};

export const REDACTED = '[redacted]';

export function redactAnswer(message: RelayMessage): RelayMessage {
  const request = message.request as RelayMessage | undefined;
  if (message.type !== 'login_input' || !request || request.type !== 'response') return message;
  return { ...message, request: { ...request, value: REDACTED } };
}

export class FakeConnection implements RelayConnection {
  readonly sent: RelayMessage[] = [];
  onSend: ((message: RelayMessage) => void) | null = null;
  private closed = false;
  private open = false;

  constructor(
    readonly host: string,
    readonly port: number,
    private readonly listener: RelayListener,
    private readonly schedule: Schedule,
  ) {}

  get isClosed(): boolean {
    return this.closed;
  }

  send(message: RelayMessage): void {
    if (this.closed) throw new Error('connection closed');
    this.sent.push(redactAnswer(message));
    const onSend = this.onSend;
    if (onSend) this.schedule(() => !this.closed && onSend(message));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.schedule(() => this.listener.onClosed('closed by client'));
  }

  showCode(code: string): void {
    if (this.closed || this.open) return;
    (this.listener as Partial<PairingListener>).onPairingCode?.(code);
  }

  accept(hello: RelayMessage = { type: 'hello', version: 1 }): void {
    if (this.closed || this.open) return;
    this.open = true;
    this.listener.onConnected(hello);
  }

  deliver(message: RelayMessage): void {
    if (this.closed) return;
    this.listener.onMessage(message);
  }

  fail(reason: string): void {
    this.end(reason);
  }

  drop(reason: string): void {
    this.end(reason);
  }

  private end(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.listener.onClosed(reason);
  }
}

export const FAKE_PAIRING_REASONS = {
  code: 'code: the host refused: the pairing code is wrong, expired or already used',
  declined: "declined: the host refused: this host's owner declined this device",
  unanswered: "unanswered: the host refused: this host's owner didn't confirm this device in time",
  notPaired: 'not_paired: the host refused: this device is not paired with this host',
  fingerprint: "fingerprint: could not open a secure connection: the host's key does not match the pinned fingerprint",
  noTls: 'failed: could not open a secure connection',
  unreachable: (host: string, port: number) => `unreachable: could not reach ${host}:${port}`,
} as const;

export interface FakeAsking {
  name: string;
  key: string;
  code: string;
  conn: FakeConnection;
}

export class FakePairing {
  asking: FakeAsking | null = null;
  readonly devices = new Map<string, string>();
  expired = false;
  private used = false;

  constructor(
    private readonly fake: FakeHost,
    readonly fingerprint: string,
    readonly code: string,
    readonly shows = '123 456',
  ) {}

  ask(conn: FakeConnection, name: string, code: string, key: string): void {
    if (this.devices.has(key)) return this.fake.connect(conn);
    if (this.used || this.expired || code !== this.code) return conn.fail(FAKE_PAIRING_REASONS.code);
    this.used = true;
    this.asking = { name, key, code: this.shows, conn };
    conn.showCode(this.shows);
  }

  confirm(): void {
    const asking = this.take();
    this.devices.set(asking.key, asking.name);
    this.fake.connect(asking.conn);
  }

  decline(): void {
    this.take().conn.fail(FAKE_PAIRING_REASONS.declined);
  }

  leaveUnanswered(): void {
    this.take().conn.fail(FAKE_PAIRING_REASONS.unanswered);
  }

  revoke(key: string): void {
    this.devices.delete(key);
  }

  private take(): FakeAsking {
    const asking = this.asking;
    if (!asking) throw new Error('no device is asking to pair');
    this.asking = null;
    return asking;
  }
}

const AGENTS = { claude: { provider: 'claude-code', name: 'Claude' }, antigravity: { provider: 'antigravity', name: 'Antigravity' } } as const;
const agentOfProvider = (provider: unknown): SessionAgent | undefined => (Object.keys(AGENTS) as SessionAgent[]).find((agent) => AGENTS[agent].provider === provider);

const AGENT_METHODS: ReadonlySet<string> = new Set([
  'capabilities',
  'get_snapshot',
  'get_permission_mode',
  'set_permission_mode',
  'list_subagents',
  'cancel_subagent',
  'list_sessions',
  'switch_session',
  'get_profile_binding',
  'clear_profile_binding',
  'apply_profile',
]);

interface ModelChoice {
  command: RelayMessage;
  answer(record: RelayMessage): void;
}

export type FakeEntry = SessionEntry & { sessionFile?: string };

export interface FakeHostOptions {
  sessions?: FakeEntry[];
  chat?: { everyMs: number; said: readonly (readonly [session: string, message: RelayMessage])[] };
  hello?: RelayMessage;
  folders?: Record<string, FolderEntry[]>;
  home?: string;
  stepMs?: number;
  desktop?: FakeDesktopOptions;
  refuseCommands?: string[];
  tools?: FakeToolsOptions;
  notify?: FakeNotifyOptions;
  extras?: boolean;
}

export class FakeHost {
  sessions: FakeEntry[];
  hello: RelayMessage;
  folders: Record<string, FolderEntry[]>;
  home: string;
  reachable = true;
  refuseWith: string | null = null;
  browseError: string | null = null;
  unreadable: readonly string[] = [];
  detachOnAttach: RelayMessage | null = null;
  pairing: FakePairing | null = null;
  readonly desktop: FakeDesktop;
  readonly tools: FakeTools;
  readonly login = new FakeLogin();
  readonly notify: FakeNotify;
  readonly saved: { session: string; name: string; data: string; path: string }[] = [];
  restartFails: string | null = null;
  readonly told = new Map<string, { todo?: RelayMessage[]; subagents?: RelayMessage[]; card?: RelayMessage }>();
  private readonly refuseCommands: Set<string>;
  private readonly clients = new Set<FakeConnection>();
  private readonly conversations = new Map<string, FakeConversation>();
  private readonly attached = new Map<string, Set<FakeConnection>>();
  private readonly stepMs: number | null;
  private readonly extras: boolean;
  private readonly chat: FakeHostOptions['chat'];
  private opened = 0;
  private talking = false;
  private saidOfChat = 0;
  attachCount = 0;
  holdsModels = false;
  private readonly choices = new Map<string, ModelChoice>();

  isAttached(id: string, conn: FakeConnection): boolean {
    return this.attached.get(id)?.has(conn) ?? false;
  }

  constructor(options: FakeHostOptions = {}) {
    this.sessions = options.sessions ?? [];
    this.hello = options.hello ?? { type: 'hello', version: 1 };
    this.folders = options.folders ?? {};
    this.home = options.home ?? '/home/me';
    this.stepMs = options.stepMs ?? null;
    this.extras = options.extras ?? false;
    this.chat = options.chat;
    this.desktop = new FakeDesktop(options.desktop);
    this.refuseCommands = new Set(options.refuseCommands ?? []);
    this.tools = new FakeTools({ home: this.home, ...options.tools });
    this.notify = new FakeNotify(options.notify);
  }

  conversation(id: string): FakeConversation {
    let conversation = this.conversations.get(id);
    if (!conversation) {
      conversation = new FakeConversation({
        stepMs: this.stepMs,
        emit: (record) => this.toAttached(id, { type: 'event', session: id, record }),
        relay: (message) => this.toAttached(id, { ...message, session: id }),
        activity: (state, since = Date.now()) => {
          if (!this.sessions.some((s) => s.id === id)) return;
          const before = ({ error: _error, failed: _failed, ...entry }: FakeEntry): FakeEntry => entry;
          this.setSessions(this.sessions.map((s) => (s.id === id ? { ...(state === 'working' ? before(s) : s), state, since } : s)));
        },
      });
      this.conversations.set(id, conversation);
    }
    return conversation;
  }

  private toAttached(session: string, message: RelayMessage): void {
    for (const conn of [...(this.attached.get(session) ?? [])]) {
      if (conn.isClosed) this.attached.get(session)?.delete(conn);
      else conn.deliver(message);
    }
  }

  connect(conn: FakeConnection): void {
    if (!this.reachable) return conn.fail(`could not reach ${conn.host}:${conn.port}`);
    if (this.refuseWith !== null) {
      conn.accept(this.hello);
      conn.deliver({ type: 'refused', reason: this.refuseWith });
      return conn.drop('closed by host');
    }
    this.clients.add(conn);
    conn.onSend = (message) => this.handle(conn, message);
    conn.accept(this.hello);
    if (this.chat && !this.talking) void this.talk(this.chat);
  }

  enablePairing(fingerprint: string, code: string, shows?: string): FakePairing {
    this.pairing = new FakePairing(this, fingerprint, code, shows);
    return this.pairing;
  }

  private async talk({ said, everyMs }: NonNullable<FakeHostOptions['chat']>): Promise<void> {
    this.talking = true;
    while (this.saidOfChat < said.length) {
      await new Promise((done) => setTimeout(done, everyMs));
      if (![...this.clients].some((conn) => !conn.isClosed)) break;
      this.tell(...said[this.saidOfChat++]);
    }
    this.talking = false;
  }

  setSessions(sessions: FakeEntry[]): void {
    this.sessions = sessions;
    this.broadcast();
  }

  modelsChanged(session: string): void {
    this.toAttached(session, { type: 'event', session, record: { type: 'available_models_changed' } });
  }

  settleModel(session: string, refused?: string): void {
    const choice = this.choices.get(session);
    if (!choice) throw new Error('no model is being changed');
    this.choices.delete(session);
    const agent = refused === undefined ? agentOfProvider(choice.command.provider) : this.sessions.find((entry) => entry.id === session)?.agent;
    const record = refused === undefined ? this.conversation(session).command(choice.command) : { type: 'response', command: 'set_model', success: false, error: refused };
    this.toAttached(session, this.conversation(session).snapshot(session));
    choice.answer(record);
    this.setSessions(
      this.sessions.map((entry) => {
        if (entry.id !== session) return entry;
        const { nextModel: _done, agent: _before, ...rest } = entry;
        return agent ? { ...rest, agent } : rest;
      }),
    );
  }

  private chooseModel(session: string, choice: ModelChoice): void {
    this.choices.get(session)?.answer({ type: 'response', command: 'set_model', success: false, error: 'Another model was chosen instead' });
    this.choices.set(session, choice);
    const nextModel = `${String(choice.command.provider)}/${String(choice.command.modelId)}`;
    this.setSessions(this.sessions.map((entry) => (entry.id === session ? { ...entry, nextModel } : entry)));
  }

  setMachines(machines: unknown[]): void {
    this.tools.machines = machines;
    for (const conn of [...this.clients]) {
      if (conn.isClosed) this.clients.delete(conn);
      else this.tools.handle(conn, { type: 'machines' }, this.hello);
    }
  }

  tell(session: string, ...messages: RelayMessage[]): void {
    const sessions = this.listed().map((entry) => (entry.id === session ? { ...entry, messages } : entry));
    for (const conn of [...this.clients]) if (!conn.isClosed) conn.deliver({ type: 'sessions', sessions });
  }

  dropAll(reason = 'host stopped'): void {
    for (const conn of this.clients) conn.drop(reason);
    this.clients.clear();
  }

  private listed(): RelayMessage[] {
    return this.sessions.map((entry) => {
      const ask = this.extras ? this.conversations.get(entry.id)?.asking : null;
      if (!ask) return { ...entry };
      const { id, method, title, message, options, asked } = ask;
      return { ...entry, question: { id, method, title, message, options, asked: asked ?? entry.since } };
    });
  }

  private details(session: string, subagent: unknown): RelayMessage {
    const answer = (data: RelayMessage) => ({ type: 'response', command: 'get_session_details', success: true, data });
    const { todo, subagents, card } = this.told.get(session) ?? {};
    if (subagent !== undefined) {
      const about = subagents?.find((one) => one.id === subagent);
      return answer(about ? { subagent: about } : {});
    }
    const ask = this.conversation(session).asking;
    return answer({
      ...(card ? { card: true, ...card } : {}),
      ...(ask?.whole ? { dialog: { id: ask.id, method: ask.method, title: ask.title, message: ask.message, options: ask.options } } : {}),
      ...(ask?.details ? { question: { id: ask.id, ...ask.details } } : {}),
      ...(todo ? { todo } : {}),
      ...(subagents ? { subagents: subagents.map(({ id, name, agent, state, task }) => ({ id, name, agent, state, task })) } : {}),
    });
  }

  private broadcast(): void {
    for (const conn of [...this.clients]) {
      if (conn.isClosed) this.clients.delete(conn);
      else conn.deliver({ type: 'sessions', sessions: this.listed() });
    }
  }

  private handle(conn: FakeConnection, message: RelayMessage): void {
    const { type, id, session } = message;
    switch (type) {
      case 'list':
        return conn.deliver({ type: 'sessions', sessions: this.listed() });
      case 'open': {
        const cwd = String(message.cwd ?? '');
        const created = `fake-${++this.opened}`;
        this.sessions = [...this.sessions, { id: created, title: '', cwd, state: 'idle', since: Date.now() }];
        this.broadcast();
        return conn.deliver({ type: 'opened', id, session: created });
      }
      case 'browse': {
        if (this.browseError !== null) return conn.deliver({ type: 'error', id, message: this.browseError });
        const path = !message.path || message.path === '~' ? this.home : String(message.path);
        if (this.unreadable.includes(path)) return conn.deliver({ type: 'error', id, message: 'no such folder' });
        return conn.deliver({ type: 'folder', id, path, entries: this.folders[path] ?? [] });
      }
      case 'attach': {
        const name = String(session);
        if (!this.sessions.some((s) => s.id === name)) return conn.deliver({ type: 'error', session, message: 'no such session' });
        if (this.detachOnAttach) return conn.deliver({ ...this.detachOnAttach, type: 'detached', session });
        let set = this.attached.get(name);
        if (!set) this.attached.set(name, (set = new Set()));
        if (set.has(conn)) return conn.deliver({ type: 'error', session, message: ALREADY_ATTACHED });
        set.add(conn);
        this.attachCount++;
        return conn.deliver(this.conversation(name).snapshot(name, message.historyPaging === true));
      }
      case 'detach':
        if (!this.attached.get(String(session))?.delete(conn)) return conn.deliver({ type: 'error', session, message: NOT_ATTACHED });
        return conn.deliver({ type: 'detached', session, reason: 'the client detached' });
      case 'request': {
        const name = String(session);
        const command = (message.command ?? {}) as RelayMessage;
        if (this.extras && command.type === 'get_session_details') return conn.deliver({ type: 'response', session, id, record: this.details(name, command.subagent) });
        if (!this.attached.get(name)?.has(conn)) return conn.deliver({ type: 'error', id, session, message: NOT_ATTACHED });
        if (this.holdsModels && command.type === 'set_model') {
          return this.chooseModel(name, { command, answer: (record) => conn.deliver({ type: 'response', session, id, record }) });
        }
        const asked = this.conversation(name);
        if (command.type === 'abort' && asked.dialogOpen) {
          return asked.stopOnceAnswered(() => conn.deliver({ type: 'response', session, id, record: { type: 'response', command: 'abort', success: true } }));
        }
        const record = this.refuseCommands.has(String(command.type))
          ? { type: 'response', command: command.type, success: false, error: `Unknown command: ${String(command.type)}` }
          : (this.kept(name, command) ?? this.conversation(name).command(command));
        return conn.deliver({ type: 'response', session, id, record });
      }
      case 'restart':
        return this.restart(conn, message);
      case 'desktop':
        return this.desktopRequest(conn, message);
      case 'answer': {
        const name = String(session);
        if (!this.attached.get(name)?.has(conn)) return conn.deliver({ type: 'error', session, id, message: NOT_ATTACHED });
        const payload: RelayMessage = {};
        for (const key of ['confirmed', 'value', 'cancelled']) if (key in message) payload[key] = message[key];
        if (!this.conversation(name).answer(String(id), payload)) conn.deliver({ type: 'error', session, id, message: 'that question was already answered, or it expired' });
        return;
      }
      case 'close':
        this.sessions = this.sessions.filter((s) => s.id !== session);
        this.conversations.get(String(session))?.dispose();
        return this.broadcast();
      case 'login_open':
      case 'login_input':
      case 'login_close':
        if (this.hello.login !== true) return conn.deliver({ type: 'error', id, message: `unknown message type "${String(type)}"` });
        this.login.handle(conn, message);
        return;
      case 'notify':
      case 'notify_test':
        return this.notify.handle(message, (answer) => conn.deliver(answer));
      default:
        if (this.tools.handle(conn, message, this.hello)) return;
        return conn.deliver({ type: 'error', id, session, message: `unsupported message: ${String(type)}` });
    }
  }

  private kept(session: string, command: RelayMessage): RelayMessage | null {
    const answer = (data: RelayMessage) => ({ type: 'response', command: command.type, success: true, data });
    if (command.type === 'save_file') {
      const path = `/srv/uploads/${session}/${this.saved.length + 1}/${String(command.name)}`;
      this.saved.push({ session, name: String(command.name), data: String(command.data), path });
      return answer({ path });
    }
    if (command.type === 'get_earlier_history') {
      const page = this.conversation(session).page(command.before);
      return page ? answer(page) : { type: 'response', command: command.type, success: false, error: 'that place is not in this conversation' };
    }
    return null;
  }

  private restart(conn: FakeConnection, message: RelayMessage): void {
    const { id, session, cwd, resume } = message;
    const name = String(session);
    const refuse = (why: string) => conn.deliver({ type: 'error', id, session, message: why });
    const entry = this.sessions.find((s) => s.id === name);
    if (!entry) return refuse('no such session');
    const conversation = this.conversation(name);
    if (message.ifIdle === true) {
      if (conversation.working) return refuse('that session is running a turn');
      if (cwd !== entry.cwd || resume !== (conversation.snapshot(name).state as RelayMessage).sessionFile) return refuse("the session's folder or conversation changed; it was not restarted");
    }
    const followers = [...(this.attached.get(name) ?? [])];
    this.attached.delete(name);
    for (const follower of followers) follower.deliver({ type: 'detached', session, reason: "the session's agent restarted", ...(this.restartFails === null ? {} : { error: this.restartFails }) });
  }

  private desktopRequest(conn: FakeConnection, message: RelayMessage): void {
    const { id, session } = message;
    const name = String(session);
    if (this.desktop.unsupported) return conn.deliver({ type: 'error', id, session, message: 'unknown message type' });
    if (!this.attached.get(name)?.has(conn)) return conn.deliver({ type: 'error', id, session, message: NOT_ATTACHED });
    let payload: RelayMessage;
    try {
      payload = JSON.parse(String(message.payload)) as RelayMessage;
    } catch {
      return conn.deliver({ type: 'error', id, session, message: 'a desktop payload must be a JSON object' });
    }
    const requestId = payload.requestId;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 64) {
      return conn.deliver({ type: 'error', id, session, message: 'a desktop payload’s requestId must be text of 1 to 64 bytes' });
    }
    conn.deliver({ type: 'response', session, id, record: { type: 'response', command: 'prompt', success: true } });
    const params = (payload.params && typeof payload.params === 'object' ? payload.params : {}) as RelayMessage;
    const agent = this.sessions.find((entry) => entry.id === name)?.agent;
    const method = String(payload.method ?? '');
    const line =
      agent && !AGENT_METHODS.has(method)
        ? JSON.stringify({ schema: payload.schema, type: 'response', requestId, ok: false, error: { code: 'unsupported_method', message: `${method} isn't available with ${AGENTS[agent].name}` } })
        : utf8Length(String(message.payload)) > 64 * 1024
          ? JSON.stringify({ schema: payload.schema, type: 'response', requestId, ok: false, error: { code: 'request_too_large', message: 'The request is larger than 64 KiB.' } })
          : this.desktop.line(name, method, params, requestId, payload.schema);
    if (line === null) return;
    conn.deliver({
      type: 'event',
      session,
      record: { type: 'extension_ui_request', id: `desktop-widget-${requestId}`, method: 'setWidget', widgetKey: 'gentle-desktop-rpc', widgetLines: [line] },
    });
  }
}

function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

export interface FakeTransportOptions {
  schedule?: Schedule;
  unknownHosts?: 'unreachable' | 'pending';
  deviceKey?: string;
}

export class FakeTransport implements RelayTransport {
  readonly connections: FakeConnection[] = [];
  private readonly hosts = new Map<string, FakeHost>();
  private readonly schedule: Schedule;
  private readonly unknownHosts: 'unreachable' | 'pending';
  readonly deviceKey: string;

  constructor(options: FakeTransportOptions = {}) {
    this.schedule = options.schedule ?? later;
    this.unknownHosts = options.unknownHosts ?? 'unreachable';
    this.deviceKey = options.deviceKey ?? 'fake-device-key';
  }

  addHost(host: string, port: number, fake: FakeHost): FakeHost {
    this.hosts.set(`${host}:${port}`, fake);
    return fake;
  }

  host(host: string, port: number): FakeHost | undefined {
    return this.hosts.get(`${host}:${port}`);
  }

  sent(type: string): RelayMessage[] {
    return this.connections.flatMap((c) => c.sent).filter((m) => m.type === type);
  }

  connectTailnet(host: string, port: number, listener: RelayListener): RelayConnection {
    const conn = new FakeConnection(host, port, listener, this.schedule);
    this.connections.push(conn);
    const fake = this.hosts.get(`${host}:${port}`);
    if (fake) this.schedule(() => fake.connect(conn));
    else if (this.unknownHosts === 'unreachable') this.schedule(() => conn.fail(`could not reach ${host}:${port}`));
    return conn;
  }

  pair(link: string, deviceName: string, listener: PairingListener): Pairing {
    const parsed = parseMachineLink(link);
    if (parsed.kind !== 'pairing') throw new PairingStartError('link', t('native.pairing.fail_link'));
    const name = deviceName.trim();
    if (!name) throw new PairingStartError('name', t('native.pairing.fail_name'));
    const host: PairedHost = { host: parsed.host, port: parsed.port, fingerprint: parsed.fingerprint };
    const conn = this.pinned(host, listener, (pairing) => pairing.ask(conn, name, parsed.code, this.deviceKey));
    return { connection: conn, host };
  }

  connectPaired(host: PairedHost, listener: RelayListener): RelayConnection {
    const conn: FakeConnection = this.pinned(host, listener, (pairing, fake) =>
      pairing.devices.has(this.deviceKey) ? fake.connect(conn) : conn.fail(FAKE_PAIRING_REASONS.notPaired),
    );
    return conn;
  }

  private pinned(host: PairedHost, listener: RelayListener, then: (pairing: FakePairing, fake: FakeHost) => void): FakeConnection {
    const conn = new FakeConnection(host.host, host.port, listener, this.schedule);
    this.connections.push(conn);
    const fake = this.hosts.get(`${host.host}:${host.port}`);
    if (!fake && this.unknownHosts === 'pending') return conn;
    this.schedule(() => {
      if (!fake || !fake.reachable) return conn.fail(FAKE_PAIRING_REASONS.unreachable(host.host, host.port));
      if (!fake.pairing) return conn.fail(FAKE_PAIRING_REASONS.noTls);
      if (fake.pairing.fingerprint !== host.fingerprint) return conn.fail(FAKE_PAIRING_REASONS.fingerprint);
      then(fake.pairing, fake);
    });
    return conn;
  }
}
