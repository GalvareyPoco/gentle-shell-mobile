import { checkboxOption } from '../conversation/checkboxOption';
import { FakeAgentControls } from './fakeControls';

type Rec = Record<string, unknown>;

export interface FakeConversationOptions {
  stepMs?: number | null;
  emit(record: Rec): void;
  relay(message: Rec): void;
  activity(state: 'idle' | 'working' | 'waiting', since?: number): void;
}

export interface FakeAsk {
  id: string;
  method: string;
  title: string;
  message?: string;
  options?: string[];
  own?: string;
  asked?: number;
  details?: Rec;
  whole?: boolean;
}

interface Step {
  record?: Rec;
  run?: () => void;
  wait?: string;
}

const EARLIER_PAGE = 50;
const THOUGHT = 'The user wants the files listed. I will run ls.';
const INTRO = 'Let me look at the folder.';
const LISTING = 'README.md\nsrc\npackage.json';
const ANSWER = [
  '## Three entries',
  '',
  'The folder holds **three** entries:',
  '',
  '- `README.md`, the readme',
  '- `src/`, the code',
  '- [x] `package.json`',
  '',
  '```sh',
  'ls -la',
  '```',
].join('\n');

function chunks(text: string): string[] {
  return text.match(/\S+\s*|\s+/g)?.reduce<string[]>((out, word, i) => {
    if (i % 3 === 0) out.push(word);
    else out[out.length - 1] += word;
    return out;
  }, []) ?? [text];
}

export class FakeConversation {
  readonly messages: Rec[] = [];
  readonly earlier: Rec[] = [];
  private steps: Step[] = [];
  private waiting: string | null = null;
  private running = false;
  private still = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private questions = new Map<string, Rec>();
  private steering: string[] = [];
  private followUps: string[] = [];
  private nextQuestion = 1;
  private nextCall = 1;
  private streaming: Rec[] | null = null;
  private partial: Rec | null = null;
  private runningCall: string | null = null;
  private asks: FakeAsk[] = [];
  readonly answers: { id: string; payload: Rec }[] = [];
  private stops: (() => void)[] = [];
  readonly controls = new FakeAgentControls();

  constructor(private readonly options: FakeConversationOptions) {}

  get working(): boolean {
    return this.running;
  }

  atWork(...messages: Rec[]): void {
    this.messages.push(...messages);
    this.running = true;
    this.still = true;
  }

  page(before: unknown): Rec | null {
    const end = Number(/^e(\d+)$/.exec(String(before))?.[1] ?? NaN);
    if (!(end > 0 && end <= this.earlier.length)) return null;
    const start = Math.max(0, end - EARLIER_PAGE);
    return { messages: this.earlier.slice(start, end), historyBefore: start > 0 ? `e${start}` : null };
  }

  snapshot(session: string, paging = true): Rec {
    return {
      type: 'snapshot',
      session,
      messages: [...this.messages],
      state: { isStreaming: this.running, pendingMessageCount: this.steering.length + this.followUps.length, sessionFile: `/home/me/.pi/agent/sessions/${session}.jsonl`, ...this.controls.state },
      questions: [...this.questions.values()],
      ...(!paging && this.earlier.length ? { historyBefore: `e${this.earlier.length}` } : {}),
    };
  }

  command(command: Rec): Rec {
    const type = String(command.type ?? '');
    const ok = (data: Rec = {}) => ({ type: 'response', command: type, success: true, ...data });
    if (this.still && ['prompt', 'steer', 'follow_up'].includes(type)) {
      this.still = false;
      this.running = false;
    }
    switch (type) {
      case 'prompt':
        if (String(command.message ?? '').startsWith('/gentle-ui:event ')) return ok({ data: { disposition: 'handled' } });
        if (this.running && command.streamingBehavior === 'steer') return this.command({ type: 'steer', message: command.message });
        if (this.running && command.streamingBehavior === 'followUp') return this.command({ type: 'follow_up', message: command.message });
        if (this.running) return { type: 'response', command: type, success: false, error: 'Agent is already processing. Use steer.' };
        this.prompt(String(command.message ?? ''), Array.isArray(command.images) ? (command.images as Rec[]) : []);
        return ok();
      case 'steer':
        if (!this.running) return this.command({ ...command, type: 'prompt' });
        this.steering.push(String(command.message ?? ''));
        this.options.emit({ type: 'queue_update', steering: [...this.steering], followUp: [...this.followUps] });
        return ok();
      case 'follow_up':
        if (!this.running) return this.command({ ...command, type: 'prompt' });
        this.followUps.push(String(command.message ?? ''));
        this.options.emit({ type: 'queue_update', steering: [...this.steering], followUp: [...this.followUps] });
        return ok();
      case 'clear_queue': {
        const data = { steering: [...this.steering], followUp: [...this.followUps] };
        this.steering.length = 0;
        this.followUps.length = 0;
        this.options.emit({ type: 'queue_update', steering: [], followUp: [] });
        return ok({ data });
      }
      case 'abort':
        this.abort();
        return ok();
      case 'compact': {
        if (this.controls.cannotCompact) return { type: 'response', command: type, success: false, error: this.controls.cannotCompact };
        this.options.emit({ type: 'compaction_start', reason: 'manual' });
        const answer = this.controls.answer(command);
        this.options.emit({ type: 'compaction_end', reason: 'manual', result: answer?.data, aborted: false, willRetry: false });
        return ok({ data: answer?.data });
      }
      default: {
        const answer = this.controls.answer(command);
        if (answer?.error) return { type: 'response', command: type, success: false, error: answer.error };
        return answer ? ok({ data: answer.data }) : ok();
      }
    }
  }

  get asking(): FakeAsk | null {
    return this.asks[0] ?? null;
  }

  ask(...asks: FakeAsk[]): void {
    const idle = !this.asks.length;
    this.asks.push(...asks);
    if (idle) this.askNext();
  }

  private askNext(): void {
    const next = this.asking;
    if (!next) {
      this.push({ record: { type: 'agent_settled' }, run: () => this.finish() });
      return this.kick();
    }
    if (!this.running) this.options.emit({ type: 'agent_start' });
    this.running = true;
    const { id, method, title, message, options } = next;
    const question = { type: 'extension_ui_request', id, method, title, message, options };
    this.questions.set(id, question);
    this.options.activity('waiting', next.asked);
    this.options.emit(question);
  }

  private markedAgain(ask: FakeAsk, value: unknown): FakeAsk | null {
    const box = typeof value === 'string' ? checkboxOption(value) : null;
    if (!box || !ask.options?.includes(String(value))) return null;
    const [checked, label] = box;
    return { ...ask, id: `${ask.id}+`, options: ask.options.map((option) => (option === value ? `${checked ? '[ ]' : '[x]'} ${label}` : option)) };
  }

  settleAsk(payload: Rec = {}): void {
    const [ask] = this.asks;
    if (!ask) return;
    this.questions.delete(ask.id);
    const marked = this.markedAgain(ask, payload.value);
    if (marked) this.asks[0] = marked;
    else if (ask.own !== undefined && payload.value === ask.own) this.asks[0] = { id: `${ask.id}-own`, method: 'input', title: ask.title, details: ask.details };
    else this.asks.shift();
    this.options.relay({ type: 'resolved', id: ask.id });
    this.options.activity('working');
    this.askNext();
  }

  get dialogOpen(): boolean {
    return this.questions.size > 0;
  }

  stopOnceAnswered(stopped: () => void): void {
    this.stops.push(stopped);
  }

  answer(id: string, payload: Rec): boolean {
    const question = this.questions.get(id);
    if (!question) return false;
    this.answers.push({ id, payload });
    if (this.stops.length) {
      this.questions.delete(id);
      this.options.relay({ type: 'resolved', id });
      if (this.dialogOpen) return true;
      this.asks = [];
      this.abort();
      for (const stopped of this.stops.splice(0)) stopped();
      return true;
    }
    if (this.asking?.id === id) {
      this.settleAsk(payload);
      return true;
    }
    this.questions.delete(id);
    this.options.relay({ type: 'resolved', id });
    if (this.waiting === id) {
      this.waiting = null;
      if (payload.confirmed !== true) this.denyCall();
      this.options.activity('working');
      this.kick();
    }
    return true;
  }

  step(): boolean {
    if (this.waiting) return false;
    const next = this.steps.shift();
    if (!next) return false;
    if (next.record) this.options.emit(next.record);
    next.run?.();
    if (next.wait) this.waiting = next.wait;
    return true;
  }

  playUntil(type: string): void {
    while (this.steps.length && !this.waiting) {
      const isIt = this.steps[0].record?.type === type || (this.steps[0].record?.assistantMessageEvent as Rec | undefined)?.type === type;
      this.step();
      if (isIt) return;
    }
  }

  playAll(): void {
    while (this.step()) {
    }
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private kick(): void {
    const ms = this.options.stepMs;
    if (ms == null || this.timer || this.waiting || !this.steps.length) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.step()) this.kick();
    }, ms);
  }

  private push(...steps: Step[]): void {
    this.steps.push(...steps);
  }

  private prompt(text: string, images: Rec[]): void {
    this.running = true;
    this.options.activity('working');
    const user = { role: 'user', content: [{ type: 'text', text }, ...images], timestamp: Date.now() };
    const callId = `call_${this.nextCall++}`;
    const args = { command: 'ls -la' };
    const call = { type: 'toolCall', id: callId, name: 'bash', arguments: args };
    this.push(
      { record: { type: 'agent_start' } },
      { record: { type: 'message_start', message: user }, run: () => this.messages.push(user) },
      { record: { type: 'message_end', message: user } },
    );
    this.assistant([{ type: 'thinking', thinking: THOUGHT }, { type: 'text', text: INTRO }, call], 'toolUse');
    if (/\bconfirm\b/i.test(text)) {
      const id = `q-${this.nextQuestion++}`;
      const question = { type: 'extension_ui_request', id, method: 'confirm', title: 'Run this command?', message: 'ls -la', timeout: 60000 };
      this.push({
        record: question,
        run: () => {
          this.questions.set(id, question);
          this.options.activity('waiting');
        },
        wait: id,
      });
    }
    this.push(
      { record: { type: 'tool_execution_start', toolCallId: callId, toolName: 'bash', args }, run: () => (this.runningCall = callId) },
      { record: { type: 'tool_execution_update', toolCallId: callId, toolName: 'bash', args, partialResult: { content: [{ type: 'text', text: 'README.md' }] } } },
      {
        record: { type: 'tool_execution_end', toolCallId: callId, toolName: 'bash', result: { content: [{ type: 'text', text: LISTING }], details: {} }, isError: false, durationMs: 1240 },
        run: () => {
          this.runningCall = null;
          this.messages.push({ role: 'toolResult', toolCallId: callId, toolName: 'bash', content: [{ type: 'text', text: LISTING }], isError: false });
        },
      },
      {
        run: () => {
          if (!this.steering.length && !this.followUps.length) return;
          const steered = [...this.steering.splice(0), ...this.followUps.splice(0)];
          this.options.emit({ type: 'queue_update', steering: [], followUp: [] });
          for (const message of steered) {
            const echo = { role: 'user', content: [{ type: 'text', text: message }] };
            this.messages.push(echo);
            this.options.emit({ type: 'message_start', message: echo });
          }
        },
      },
    );
    this.assistant([{ type: 'text', text: ANSWER }], 'stop');
    this.push({ record: { type: 'agent_end', messages: [] } }, { record: { type: 'agent_settled' }, run: () => this.finish() });
    this.kick();
  }

  private assistant(content: Rec[], stopReason: string): void {
    const event = (e: Rec) => ({ type: 'message_update', assistantMessageEvent: e });
    this.push({ record: { type: 'message_start', message: { role: 'assistant', content: [] } }, run: () => (this.streaming = []) });
    content.forEach((block, contentIndex) => {
      const add = () => {
        this.partial = null;
        this.streaming?.push(block);
      };
      const stream = (kind: 'thinking' | 'text', text: string) => {
        let sofar = '';
        this.push({ record: event({ type: `${kind}_start`, contentIndex }) });
        for (const delta of chunks(text)) {
          this.push({
            record: event({ type: `${kind}_delta`, contentIndex, delta }),
            run: () => {
              sofar += delta;
              this.partial = kind === 'text' ? { type: 'text', text: sofar } : { type: 'thinking', thinking: sofar };
            },
          });
        }
        this.push({ record: event({ type: `${kind}_end`, contentIndex, content: text }), run: add });
      };
      if (block.type === 'thinking') {
        stream('thinking', String(block.thinking));
      } else if (block.type === 'text') {
        stream('text', String(block.text));
      } else {
        this.push({ record: event({ type: 'toolcall_start', contentIndex }) }, { record: event({ type: 'toolcall_end', contentIndex, toolCall: block }), run: add });
      }
    });
    const message = { role: 'assistant', content, stopReason };
    this.push({
      record: { type: 'message_end', message },
      run: () => {
        this.streaming = null;
        this.messages.push(message);
      },
    });
  }

  private denyCall(): void {
    const start = this.steps.findIndex((s) => s.record?.type === 'tool_execution_start');
    if (start < 0) return;
    const callId = String(this.steps[start].record?.toolCallId);
    this.steps.splice(start, 3, {
      record: { type: 'tool_execution_start', toolCallId: callId, toolName: 'bash', args: { command: 'ls -la' } },
    }, {
      record: { type: 'tool_execution_end', toolCallId: callId, toolName: 'bash', result: { content: [{ type: 'text', text: 'Blocked by the user' }] }, isError: true },
    });
  }

  private abort(): void {
    if (!this.running) return;
    this.steps = [];
    this.dispose();
    for (const id of this.questions.keys()) this.options.relay({ type: 'resolved', id });
    this.questions.clear();
    this.waiting = null;
    if (this.streaming) {
      const message = { role: 'assistant', content: this.partial ? [...this.streaming, this.partial] : this.streaming, stopReason: 'aborted' };
      this.partial = null;
      this.messages.push(message);
      this.options.emit({ type: 'message_end', message });
      this.streaming = null;
    }
    if (this.runningCall) {
      const content = [{ type: 'text', text: 'Command aborted' }];
      this.options.emit({ type: 'tool_execution_end', toolCallId: this.runningCall, toolName: 'bash', result: { content }, isError: true });
      const message = { role: 'assistant', content: [], stopReason: 'aborted' };
      this.messages.push({ role: 'toolResult', toolCallId: this.runningCall, toolName: 'bash', content, isError: true }, message);
      this.options.emit({ type: 'message_start', message: { role: 'assistant', content: [] } });
      this.options.emit({ type: 'message_end', message });
      this.runningCall = null;
    }
    if (this.steering.length || this.followUps.length) {
      this.steering = [];
      this.followUps = [];
      this.options.emit({ type: 'queue_update', steering: [], followUp: [] });
    }
    this.options.emit({ type: 'agent_end', messages: [] });
    this.options.emit({ type: 'agent_settled', aborted: true });
    this.finish();
  }

  private finish(): void {
    this.running = false;
    this.still = false;
    this.options.activity('idle');
  }
}
