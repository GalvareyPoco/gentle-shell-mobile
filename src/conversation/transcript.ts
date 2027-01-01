import { t } from '../i18n';
import { wholePage } from './history';
import { queueOn, queueOnSnapshot } from './queue';
import type {
  AssistantItem,
  CommandOutputItem,
  Block,
  Item,
  ModelInfo,
  NoticeTone,
  Question,
  QuestionKind,
  QuestionOption,
  QueuedMessage,
  ToolItem,
  ToolStatus,
  TranscriptImage,
  TranscriptState,
  Usage,
} from './types';

type Rec = Record<string, unknown>;

const DIALOGS = new Set<string>(['confirm', 'select', 'input', 'editor']);
const AGENT_WAKE =
  '[System-generated Gentle Agents notification, not written by the user] Subagent output was delivered to this session above. Review it and continue.';
const WAKE_NONCE = /^ \[gentle-agents wake: [0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\]$/;

export const HISTORY_OMITTED =
  'Some messages were left out because the conversation was too large to load in full. The full conversation is still saved on disk.';
export const HISTORY_UNAVAILABLE = 'Couldn’t load the full conversation. Some messages may be missing.';

const rec = (value: unknown): Rec => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Rec) : {});
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const present = (value: unknown): value is string => typeof value === 'string' && value !== '';

export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => rec(b).text)
    .filter((t): t is string => typeof t === 'string')
    .join('\n');
}

export function imagesOf(content: unknown): TranscriptImage[] {
  if (!Array.isArray(content)) return [];
  const out: TranscriptImage[] = [];
  for (const raw of content) {
    const b = rec(raw);
    if (b.type !== 'image') continue;
    if (typeof b.data === 'string') out.push({ mimeType: str(b.mimeType), data: b.data });
    else if (typeof b.ref === 'string') out.push({ mimeType: str(b.mimeType), ref: b.ref });
  }
  return out;
}

function blocksOf(content: unknown): Block[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  return content.map((raw): Block => {
    const b = rec(raw);
    switch (b.type) {
      case 'text':
        return { type: 'text', text: str(b.text) };
      case 'thinking':
        return { type: 'thinking', text: str(b.thinking) };
      default:
        return { type: 'toolCall', callId: str(b.id), name: str(b.name) };
    }
  });
}

function assistantError(message: Rec): string | null {
  if (message.stopReason === 'error') return str(message.errorMessage) || t('native.transcript.provider_error');
  if (message.stopReason === 'aborted') return t('native.transcript.aborted');
  return null;
}

const wasStopped = (message: Rec): boolean => message.stopReason === 'aborted';

const endOf = (message: Rec): Pick<AssistantItem, 'error' | 'stopped'> => ({ error: assistantError(message), ...(wasStopped(message) ? { stopped: true } : {}) });

const CUT = /(?:^|\n)(?:(?:Command |Operation )?aborted|\[Request interrupted by user[^\]\n]*\])$/i;

const wasCut = (output: string): boolean => CUT.test(output.trimEnd());

function inStoppedTurn(messages: readonly Rec[]): boolean[] {
  const stopped = new Array<boolean>(messages.length).fill(false);
  let now = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const { role } = messages[i];
    if (role === 'user') now = false;
    else if (role === 'assistant' && wasStopped(messages[i])) now = true;
    stopped[i] = now;
  }
  return stopped;
}

const endedAs = (isError: boolean, output: string, stopped: boolean): ToolStatus => (!isError ? 'done' : stopped && wasCut(output) ? 'stopped' : 'failed');

const shellStatus = (exitCode: number | null, cancelled: boolean): ToolStatus => (cancelled ? 'stopped' : exitCode === 0 ? 'done' : 'failed');

export function isAgentWake(text: string): boolean {
  if (!text.startsWith(AGENT_WAKE)) return false;
  const rest = text.slice(AGENT_WAKE.length);
  return rest === '' || WAKE_NONCE.test(rest);
}

export function userOf(message: Rec): { text: string; images: TranscriptImage[] } | null {
  const content = message.content;
  const text = typeof content === 'string' ? content : Array.isArray(content) ? textOf(content) : '';
  const images = imagesOf(content);
  return images.length === 0 && isAgentWake(text) ? null : { text, images };
}

function usageOf(value: unknown): Usage | null {
  const u = rec(value);
  const input = num(u.input);
  if (input == null) return null;
  return { input, output: num(u.output) ?? 0, cacheRead: num(u.cacheRead) ?? 0, cacheWrite: num(u.cacheWrite) ?? 0, cost: num(rec(u.cost).total) ?? 0 };
}

export function formatTokens(tokens: number): string {
  if (tokens < 1_000) return String(tokens);
  if (tokens < 1_000_000) return `${(tokens / 1e3).toFixed(1)}k`.replace('.0k', 'k');
  return `${(tokens / 1e6).toFixed(1)}M`.replace('.0M', 'M');
}

export const takesImages = (input: unknown): boolean | null => (Array.isArray(input) && input.length ? input.includes('image') : null);

function modelOf(value: unknown): ModelInfo | null {
  const m = rec(value);
  if (!present(m.id)) return null;
  const model: ModelInfo = { id: m.id, name: str(m.name) || m.id, provider: str(m.provider) };
  const images = takesImages(m.input);
  return images === null ? model : { ...model, images };
}

function questionOf(request: Rec): Question | null {
  const id = str(request.id);
  const method = str(request.method);
  if (!id || !DIALOGS.has(method)) return null;
  return {
    id,
    kind: method as QuestionKind,
    title: str(request.title),
    message: str(request.message),
    options: Array.isArray(request.options) ? (request.options as QuestionOption[]) : [],
    placeholder: str(request.placeholder),
    prefill: str(request.prefill),
    timeout: num(request.timeout),
    state: 'open',
    error: '',
  };
}

export function emptyTranscript(): TranscriptState {
  return {
    loaded: false,
    items: [],
    questions: [],
    agent: { working: false, startedAt: null, model: null, thinkingLevel: null, queue: [] },
    lastUsage: null,
    diagnostics: { ignored: 0, ignoredTypes: {} },
    streamKey: null,
    seq: 0,
  };
}

export function loadSnapshot(snapshot: Rec, options: { now: number; previous?: TranscriptState; since?: number | null; queue?: QueuedMessage[] }): TranscriptState {
  const previous = options.previous ?? emptyTranscript();
  const messages = Array.isArray(snapshot.messages) ? snapshot.messages.map(rec) : [];
  const state = rec(snapshot.state);
  const streaming = state.isStreaming === true;
  const page = rec(snapshot.historyPage);
  const paged = snapshot.historyPage != null && typeof snapshot.historyPage === 'object';
  const whole = wholePage(snapshot) !== null;
  const items = loadWindow(messages, paged || whole, paged ? (num(page.start) ?? 0) : whole ? 0 : null, streaming);
  let seq = items.length;

  const omitted = num(snapshot.omittedMessages) ?? 0;
  const note = snapshot.historyError === 'paging_unavailable' ? t('session.history.unavailable') : !paged && omitted > 0 && typeof snapshot.historyBefore !== 'string' ? t('session.history.omitted') : null;
  if (note) items.push({ kind: 'notice', key: `notice-${seq++}`, tone: 'warn', text: note });

  const kept = new Map(previous.questions.map((q) => [q.id, q]));
  const questions: Question[] = [];
  for (const raw of Array.isArray(snapshot.questions) ? snapshot.questions : []) {
    const q = questionOf(rec(raw));
    if (!q || questions.some((x) => x.id === q.id)) continue;
    const before = kept.get(q.id);
    questions.push(before ? { ...q, state: before.state, error: before.error } : q);
  }

  return {
    loaded: true,
    items,
    questions,
    agent: {
      working: streaming,
      startedAt: streaming ? (options.since ?? options.now) : null,
      model: modelOf(state.model),
      thinkingLevel: present(state.thinkingLevel) ? state.thinkingLevel : null,
      queue: queueOnSnapshot(options.queue ?? previous.agent.queue, streaming, items, num(state.pendingMessageCount)),
    },
    lastUsage: previous.lastUsage,
    diagnostics: previous.diagnostics,
    streamKey: null,
    seq,
  };
}

export function loadWindow(messages: readonly Rec[], paged: boolean, base: number | null = null, working = false): Item[] {
  return windowOf(messages, paged, base, working).items;
}

export interface ToolOrigin {
  callId: string;
  call: string | null;
  result: number | null;
}

export function windowOf(
  messages: readonly Rec[],
  paged: boolean,
  base: number | null = null,
  working = false,
): { items: Item[]; origins: Map<string, ToolOrigin> } {
  const items: Item[] = [];
  const origins = new Map<string, ToolOrigin>();
  const at = (i: number) => (base ?? 0) + i;
  const keys = new Set<string>();
  let index = 0;
  const key = (kind: string) => (base == null ? `${kind}-${items.length}` : `${kind}-m${base + index}`);
  const toolKey = (callId: string) => {
    const k = keys.has(`tool-${callId}`) ? `tool-${callId}-${items.length}` : `tool-${callId}`;
    keys.add(k);
    return k;
  };
  const resultOf = new Map<string, number>();
  const callOf = new Map<number, string>();
  const latest = new Map<string, string>();
  for (const [i, m] of messages.entries()) {
    if (m.role === 'assistant') {
      for (const [b, raw] of (Array.isArray(m.content) ? m.content : []).entries()) {
        const block = rec(raw);
        if (block.type === 'toolCall') latest.set(str(block.id), `${i}.${b}`);
      }
    } else if (m.role === 'toolResult') {
      const call = latest.get(str(m.toolCallId));
      if (call === undefined) continue;
      callOf.set(i, call);
      if (!resultOf.has(call) || typeof m.historyRef !== 'string') resultOf.set(call, i);
    }
  }
  const paired = new Set<string>();
  let open = -1;
  if (working) {
    for (let i = messages.length - 1; i >= 0; i--) {
      const role = messages[i].role;
      if (role === 'user') break;
      if (role === 'assistant') {
        if (assistantError(messages[i]) === null) open = i;
        break;
      }
    }
  }
  const stopped = inStoppedTurn(messages);
  for (const [i, m] of messages.entries()) {
    index = i;
    switch (m.role) {
      case 'user': {
        const user = userOf(m);
        if (user) items.push({ kind: 'user', key: key('user'), ...user });
        break;
      }
      case 'assistant': {
        items.push({ kind: 'assistant', key: key('assistant'), blocks: blocksOf(m.content), streaming: false, ...endOf(m) });
        for (const [b, raw] of (Array.isArray(m.content) ? m.content : []).entries()) {
          const block = rec(raw);
          if (block.type !== 'toolCall') continue;
          const callId = str(block.id);
          const call = `${i}.${b}`;
          const r = resultOf.get(call);
          const result = r === undefined ? undefined : messages[r];
          if (result && (paged || typeof result.historyRef === 'string')) paired.add(call);
          const k = toolKey(callId);
          origins.set(k, { callId, call: `${at(i)}.${b}`, result: r === undefined ? null : at(r) });
          items.push({
            kind: 'tool',
            key: k,
            callId,
            name: str(block.name),
            args: rec(block.arguments),
            status: result ? endedAs(result.isError === true, textOf(result.content), stopped[i]) : i === open ? 'running' : m.stopReason === 'error' ? 'failed' : 'stopped',
            output: result ? textOf(result.content) : '',
            images: result ? imagesOf(result.content) : [],
            details: result?.details ?? null,
            durationMs: null,
          });
        }
        break;
      }
      case 'toolResult': {
        if (!paged && typeof m.historyRef !== 'string') break;
        const callId = str(m.toolCallId);
        const call = callOf.get(i);
        if (call !== undefined && paired.has(call)) break;
        const k = toolKey(callId);
        origins.set(k, { callId, call: null, result: at(i) });
        items.push({
          kind: 'tool',
          key: k,
          callId,
          name: str(m.toolName),
          args: {},
          status: endedAs(m.isError === true, textOf(m.content), stopped[i]),
          output: textOf(m.content),
          images: imagesOf(m.content),
          details: m.details ?? null,
          durationMs: null,
        });
        break;
      }
      case 'bashExecution': {
        const exitCode = num(m.exitCode);
        items.push({ kind: 'shell', key: key('shell'), command: str(m.command), output: str(m.output), exitCode, status: shellStatus(exitCode, m.cancelled === true) });
        break;
      }
      case 'compactionSummary': {
        const before = num(m.tokensBefore);
        items.push({ kind: 'notice', key: key('compaction'), tone: 'info', text: before === null ? t('native.transcript.compacted_here') : t('native.transcript.compacted', { before: formatTokens(before) }) });
        break;
      }
      case 'custom':
        if (m.display !== false && textOf(m.content).trim()) {
          items.push({ kind: 'custom', key: key('custom'), customType: str(m.customType), text: textOf(m.content), details: m.details ?? null });
        }
        break;
      default:
        break;
    }
  }
  return { items, origins };
}

class Draft {
  items: readonly Item[];
  private copied = false;
  seq: number;
  streamKey: string | null;

  constructor(state: TranscriptState) {
    this.items = state.items;
    this.seq = state.seq;
    this.streamKey = state.streamKey;
  }

  private own(): Item[] {
    if (!this.copied) {
      this.items = [...this.items];
      this.copied = true;
    }
    return this.items as Item[];
  }

  key(kind: string): string {
    return `${kind}-${this.seq++}`;
  }

  toolKey(callId: string): string {
    const base = `tool-${callId}`;
    return this.items.some((i) => i.key === base) ? `${base}-${this.seq++}` : base;
  }

  push(item: Item): void {
    this.own().push(item);
  }

  replace(index: number, item: Item): void {
    this.own()[index] = item;
  }

  indexOf(test: (item: Item) => boolean): number {
    for (let i = this.items.length - 1; i >= 0; i--) if (test(this.items[i])) return i;
    return -1;
  }

  tool(callId: string): number {
    return this.indexOf((i) => i.kind === 'tool' && i.callId === callId);
  }

  stream(): number {
    const key = this.streamKey;
    return key == null ? -1 : this.indexOf((i) => i.key === key);
  }

  closeStream(): void {
    const ix = this.stream();
    const item = this.items[ix];
    if (item?.kind === 'assistant' && item.streaming) this.replace(ix, { ...item, streaming: false });
    this.streamKey = null;
  }

  settleTools(aborted: boolean): void {
    const stopped = this.stopTurn(aborted);
    this.items.forEach((item, ix) => {
      if (item.kind === 'tool' && item.status === 'running') this.replace(ix, { ...item, status: stopped ? 'stopped' : 'failed' });
    });
  }

  stopTurn(aborted: boolean): boolean {
    const from = this.indexOf((item) => item.kind === 'user') + 1;
    const turn = this.items.slice(from);
    if (!aborted && !turn.some((item) => item.kind === 'assistant' && item.stopped)) return false;
    turn.forEach((item, i) => {
      if (item.kind === 'tool' && item.status === 'failed' && wasCut(item.output)) this.replace(from + i, { ...item, status: 'stopped' });
    });
    return true;
  }

  notice(tone: NoticeTone, text: string): void {
    this.push({ kind: 'notice', key: this.key('notice'), tone, text });
  }
}

function updateBlocks(blocks: Block[], update: Rec): Block[] {
  const at = Math.max(0, Math.trunc(num(update.contentIndex) ?? 0));
  const next = [...blocks];
  const ensure = (block: Block) => {
    while (next.length <= at) next.push({ type: 'pending' });
    next[at] = block;
  };
  const block = next[at];
  const delta = str(update.delta);
  switch (update.type) {
    case 'text_start':
      ensure({ type: 'text', text: '' });
      break;
    case 'thinking_start':
      ensure({ type: 'thinking', text: '' });
      break;
    case 'toolcall_start':
      ensure({ type: 'toolCall', callId: '', name: '' });
      break;
    case 'text_delta':
      ensure({ type: 'text', text: block?.type === 'text' ? block.text + delta : delta });
      break;
    case 'thinking_delta':
      ensure({ type: 'thinking', text: block?.type === 'thinking' ? block.text + delta : delta });
      break;
    case 'text_end':
      ensure({ type: 'text', text: str(update.content) });
      break;
    case 'thinking_end':
      ensure({ type: 'thinking', text: str(update.content) });
      break;
    case 'toolcall_end': {
      const call = rec(update.toolCall);
      ensure({ type: 'toolCall', callId: str(call.id), name: str(call.name) });
      break;
    }
    default:
      return blocks;
  }
  return next;
}

export function applyRecord(state: TranscriptState, record: unknown, now: number): TranscriptState {
  const r = rec(record);
  const d = new Draft(state);
  let agent = state.agent;
  let questions = state.questions;
  let diagnostics = state.diagnostics;
  let lastUsage = state.lastUsage;

  switch (r.type) {
    case 'agent_start':
      agent = { ...agent, working: true, startedAt: agent.startedAt ?? now };
      break;
    case 'agent_end':
      break;
    case 'agent_settled':
      d.closeStream();
      d.settleTools(r.aborted === true);
      agent = { ...agent, working: false, startedAt: null, queue: queueOn(agent.queue, r) };
      break;
    case 'message_start': {
      const m = rec(r.message);
      if (m.role === 'user') {
        const user = userOf(m);
        if (user) d.push({ kind: 'user', key: d.key('user'), ...user });
      } else if (m.role === 'assistant') {
        d.closeStream();
        const key = d.key('assistant');
        d.push({ kind: 'assistant', key, blocks: blocksOf(m.content), streaming: true, error: null });
        d.streamKey = key;
      }
      break;
    }
    case 'message_update': {
      const usage = usageOf(r.usage);
      if (usage && usage.output > 0) lastUsage = usage;
      const ix = d.stream();
      const item = d.items[ix];
      if (item?.kind !== 'assistant') break;
      const blocks = updateBlocks(item.blocks, rec(r.assistantMessageEvent));
      if (blocks !== item.blocks) d.replace(ix, { ...item, blocks });
      break;
    }
    case 'message_end': {
      const m = rec(r.message);
      if (m.role === 'custom') {
        if (m.display !== false && textOf(m.content).trim()) {
          d.push({ kind: 'custom', key: d.key('custom'), customType: str(m.customType), text: textOf(m.content), details: m.details ?? null });
        }
      } else if (m.role === 'assistant') {
        const ix = d.stream();
        const item = d.items[ix];
        if (item?.kind !== 'assistant') break;
        d.replace(ix, { ...item, blocks: blocksOf(m.content), streaming: false, ...endOf(m) });
        d.streamKey = null;
        d.stopTurn(false);
        lastUsage = usageOf(m.usage) ?? lastUsage;
      }
      break;
    }
    case 'tool_execution_start': {
      const callId = str(r.toolCallId);
      const ix = d.tool(callId);
      const held = d.items[ix];
      if (held?.kind === 'tool' && held.status === 'running') {
        d.replace(ix, { ...held, name: str(r.toolName) || held.name, args: rec(r.args) });
        break;
      }
      d.push({ kind: 'tool', key: d.toolKey(callId), callId, name: str(r.toolName), args: rec(r.args), status: 'running', output: '', images: [], details: null, durationMs: null });
      break;
    }
    case 'tool_execution_update': {
      const ix = d.tool(str(r.toolCallId));
      const tool = d.items[ix] as ToolItem | undefined;
      if (tool) {
        const partial = rec(r.partialResult);
        const output = textOf(partial.content);
        const shown = partial.details;
        const details = tool.name === 'gentle_ui' && shown != null && JSON.stringify(shown) !== JSON.stringify(tool.details) ? shown : tool.details;
        if (output !== tool.output || details !== tool.details) d.replace(ix, { ...tool, output, details });
      }
      break;
    }
    case 'tool_execution_end': {
      const ix = d.tool(str(r.toolCallId));
      const tool = d.items[ix] as ToolItem | undefined;
      if (tool) {
        const result = rec(r.result);
        d.replace(ix, {
          ...tool,
          status: r.isError !== true ? 'done' : r.aborted === true ? 'stopped' : 'failed',
          output: textOf(result.content),
          images: imagesOf(result.content),
          details: result.details ?? null,
          durationMs: num(r.durationMs),
        });
      }
      break;
    }
    case 'extension_ui_request': {
      const q = questionOf(r);
      if (q && !questions.some((x) => x.id === q.id)) questions = [...questions, q];
      break;
    }
    case 'queue_update':
      agent = { ...agent, queue: queueOn(agent.queue, r) };
      break;
    case 'thinking_level_changed':
      agent = { ...agent, thinkingLevel: present(r.level) ? r.level : null };
      break;
    case 'auto_retry_start':
      d.notice('warn', t('native.transcript.retrying', { attempt: num(r.attempt) ?? 0, max: num(r.maxAttempts) ?? 0, error: typeof r.errorMessage === 'string' ? r.errorMessage : t('native.transcript.provider_error_short') }));
      break;
    case 'auto_retry_end':
      if (r.success === false) d.notice('bad', str(r.finalError) || t('native.transcript.retries_exhausted'));
      break;
    case 'compaction_start':
      d.notice('info', t('native.transcript.compacting'));
      break;
    case 'compaction_end': {
      const result = rec(r.result);
      const before = num(result.tokensBefore);
      const after = num(result.estimatedTokensAfter);
      if (typeof r.errorMessage === 'string') d.notice('bad', t('native.transcript.compaction_failed', { error: r.errorMessage.replace(/^Compaction failed: /, '') }));
      else if (r.aborted === true) d.notice('info', t('native.transcript.compaction_cancelled'));
      else if (before != null) d.notice('info', after != null ? t('native.transcript.compacted_to', { before: formatTokens(before), after: formatTokens(after) }) : t('native.transcript.compacted', { before: formatTokens(before) }));
      break;
    }
    case 'extension_error':
      d.notice('bad', t('native.transcript.extension_error', { event: str(r.event) || '?', error: str(r.error) }));
      break;
    default: {
      const type = present(r.type) ? r.type : '?';
      diagnostics = {
        ignored: diagnostics.ignored + 1,
        ignoredTypes: { ...diagnostics.ignoredTypes, [type]: (diagnostics.ignoredTypes[type] ?? 0) + 1 },
      };
    }
  }

  return { ...state, items: d.items, seq: d.seq, streamKey: d.streamKey, agent, questions, diagnostics, lastUsage };
}

export function endSteps(state: TranscriptState, stopped: boolean): TranscriptState {
  const d = new Draft(state);
  d.closeStream();
  d.settleTools(stopped);
  return { ...state, items: d.items, streamKey: d.streamKey };
}

export function addNotice(state: TranscriptState, tone: NoticeTone, text: string): TranscriptState {
  return { ...state, items: [...state.items, { kind: 'notice', key: `notice-${state.seq}`, tone, text }], seq: state.seq + 1 };
}

export function addCommandOutput(state: TranscriptState, command: string, notices: CommandOutputItem['notices']): TranscriptState {
  return { ...state, items: [...state.items, { kind: 'commandOutput', key: `commandOutput-${state.seq}`, command, notices }], seq: state.seq + 1 };
}

export const SHELL_OUTPUT_CAP = 256 * 1024;
const SHELL_TRIMMED = '[earlier output trimmed]\n';

function trimShellOutput(output: string): string {
  const body = output.startsWith(SHELL_TRIMMED) ? output.slice(SHELL_TRIMMED.length) : output;
  return SHELL_TRIMMED + body.slice(Math.max(0, body.length - SHELL_OUTPUT_CAP));
}

export function startShell(state: TranscriptState, command: string): { state: TranscriptState; key: string } {
  const key = `shell-${state.seq}`;
  return { key, state: { ...state, items: [...state.items, { kind: 'shell', key, command, output: '', exitCode: null, status: 'running' }], seq: state.seq + 1 } };
}

export function keepShell(before: TranscriptState, next: TranscriptState, key: string): TranscriptState {
  const shell = before.items.find((item) => item.key === key);
  return shell ? { ...next, items: [...next.items, shell], seq: Math.max(before.seq, next.seq) } : next;
}

function mapShell(state: TranscriptState, key: string, change: (item: Extract<Item, { kind: 'shell' }>) => Item): TranscriptState {
  const index = state.items.findIndex((i) => i.key === key && i.kind === 'shell');
  if (index < 0) return state;
  const items = state.items.slice();
  items[index] = change(items[index] as Extract<Item, { kind: 'shell' }>);
  return { ...state, items };
}

export function shellOutput(state: TranscriptState, key: string, delta: string): TranscriptState {
  return mapShell(state, key, (item) => {
    const output = item.output + delta;
    return { ...item, output: output.length > 2 * SHELL_OUTPUT_CAP ? trimShellOutput(output) : output };
  });
}

export function finishShell(state: TranscriptState, key: string, exitCode: number | null, finalOutput: string | null, cancelled = false): TranscriptState {
  return mapShell(state, key, (item) => ({
    ...item,
    exitCode,
    status: shellStatus(exitCode, cancelled),
    output: item.output || finalOutput || '',
  }));
}

export function rejectShell(state: TranscriptState, key: string, error: string): TranscriptState {
  return mapShell(state, key, (item) => ({
    kind: 'commandOutput',
    key: item.key,
    command: item.command,
    notices: [...(item.output ? [{ tone: 'info' as const, text: item.output }] : []), { tone: 'bad' as const, text: error }],
  }));
}

export function resolveQuestion(state: TranscriptState, id: string): TranscriptState {
  if (!state.questions.some((q) => q.id === id)) return state;
  return { ...state, questions: state.questions.filter((q) => q.id !== id) };
}

export function setQuestionState(state: TranscriptState, id: string, patch: Partial<Pick<Question, 'state' | 'error'>>): TranscriptState {
  if (!state.questions.some((q) => q.id === id)) return state;
  return { ...state, questions: state.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)) };
}

export function recordAnswer(state: TranscriptState, id: string): TranscriptState {
  return setQuestionState(state, id, { state: 'answered', error: '' });
}
