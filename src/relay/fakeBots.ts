import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';
import type { AssignmentReply, AssignmentRun, Bot, BotAssignment, DailyRule } from './tools';

export interface FakeBotsOptions {
  bots?: Bot[];
  assignments?: BotAssignment[];
  runs?: Record<string, AssignmentRun>;
  replies?: AssignmentReply[];
  daily?: Record<string, DailyRule>;
  clock?: { time: string; utcOffsetMinutes: number };
}

const hex16 = (n: number) => n.toString(16).padStart(16, '0');

export class FakeBots {
  bots: Bot[];
  readonly assignments: BotAssignment[];
  readonly runs: Record<string, AssignmentRun>;
  readonly replies: AssignmentReply[];
  readonly daily: Record<string, DailyRule>;
  private readonly clock?: { time: string; utcOffsetMinutes: number };
  private made = 0;
  holdStarts = false;
  refuseStart: string | null = null;
  submitAnswer: ((assignment: BotAssignment) => BotAssignment) | null = null;
  private held: (() => void)[] = [];

  constructor(options: FakeBotsOptions = {}) {
    this.bots = options.bots ?? [];
    this.assignments = options.assignments ?? [];
    this.runs = options.runs ?? {};
    this.replies = options.replies ?? [];
    this.daily = options.daily ?? {};
    this.clock = options.clock;
  }

  handle(conn: FakeConnection, message: RelayMessage, runs: boolean): boolean {
    const id = message.id;
    const botId = String(message.botId ?? '');
    const fail = (text: string): true => {
      conn.deliver({ type: 'error', id, message: text });
      return true;
    };
    const known = () => this.bots.some((b) => b.id === botId);
    switch (message.type) {
      case 'bot_create': {
        const spec = (message.bot ?? {}) as Record<string, unknown>;
        const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
        const name = text(spec.name);
        const instructions = text(spec.instructions);
        const cwd = text(spec.cwd);
        if (!name) return fail('name must be nonblank text of up to 128 bytes without control characters');
        if (!instructions) return fail('instructions must be nonblank text of up to 8192 bytes without NUL');
        if (!cwd) return fail('cwd must be text of 1 to 4096 bytes without NUL');
        const bot = { id: this.newId(), name, instructions, cwd };
        this.bots = [...this.bots, bot];
        conn.deliver({ type: 'bot_created', id, bot });
        return true;
      }
      case 'bot_list':
        conn.deliver({ type: 'bots', id, bots: this.bots });
        return true;
      case 'bot_delete':
        if (!known()) return fail('there is no such bot');
        this.bots = this.bots.filter((b) => b.id !== botId);
        conn.deliver({ type: 'bot_deleted', id, botId });
        return true;
      case 'bot_assignment_submit': {
        if (!known()) return fail('there is no such bot');
        const submissionId = String(message.submissionId ?? '');
        const replay = this.assignments.find((a) => a.botId === botId && a.submissionId === submissionId);
        const assignment = replay ?? { id: this.newId(), botId, submissionId, text: String(message.text ?? ''), state: 'queued' };
        if (!replay) this.assignments.push(assignment);
        conn.deliver({ type: 'bot_assignment_submitted', id, assignment: this.submitAnswer ? this.submitAnswer(assignment) : assignment });
        return true;
      }
      case 'bot_assignment_list': {
        if (!known()) return fail('there is no such bot');
        const mine = this.assignments.filter((a) => a.botId === botId);
        const answer: RelayMessage = { type: 'bot_assignments', id, botId, assignments: mine };
        if (runs) {
          answer.runs = Object.fromEntries(mine.map((a) => [a.id, this.runs[a.id] ?? { state: 'queued', sessionId: null, sessionAvailable: false }]));
        }
        conn.deliver(answer);
        return true;
      }
      case 'bot_assignment_start':
      case 'bot_assignment_status': {
        const assignmentId = String(message.assignmentId ?? '');
        if (!this.assignments.some((a) => a.botId === botId && a.id === assignmentId)) return fail('there is no such assignment');
        const answer = () => {
          if (message.type === 'bot_assignment_start' && this.refuseStart) {
            conn.deliver({ type: 'error', id, message: this.refuseStart });
            return;
          }
          let run = this.runs[assignmentId] ?? { state: 'queued', sessionId: null, sessionAvailable: false };
          const startable = run.state === 'queued' || (run.state === 'notDelivered' && !run.sessionId);
          if (message.type === 'bot_assignment_start' && startable) {
            run = { state: 'delivered', sessionId: hex16(0x5e55000 + ++this.made), sessionAvailable: true };
            this.runs[assignmentId] = run;
          }
          conn.deliver({ type: 'bot_assignment_run', id, botId, assignmentId, ...run });
        };
        if (message.type === 'bot_assignment_start' && this.holdStarts) this.held.push(answer);
        else answer();
        return true;
      }
      case 'bot_assignment_reply_append': {
        const assignmentId = String(message.assignmentId ?? '');
        if (!this.assignments.some((a) => a.botId === botId && a.id === assignmentId)) return fail('there is no such assignment');
        const replyId = String(message.replyId ?? '');
        const replay = this.replies.find((r) => r.botId === botId && r.assignmentId === assignmentId && r.replyId === replyId);
        const reply = replay ?? { botId, assignmentId, replyId, text: String(message.text ?? '') };
        if (!replay) this.replies.push(reply);
        conn.deliver({ type: 'bot_assignment_reply_appended', id, reply });
        return true;
      }
      case 'bot_assignment_reply_list': {
        const assignmentId = String(message.assignmentId ?? '');
        const replies = this.replies.filter((r) => r.botId === botId && r.assignmentId === assignmentId);
        conn.deliver({ type: 'bot_assignment_replies', id, botId, assignmentId, replies });
        return true;
      }
      case 'bot_activation_daily_get':
      case 'bot_activation_daily_set': {
        if (!known()) return fail('there is no such bot');
        if (message.type === 'bot_activation_daily_set') {
          if (message.daily === null) delete this.daily[botId];
          else this.daily[botId] = message.daily as DailyRule;
        }
        const answer: RelayMessage = { type: 'bot_activation_daily', id, botId, daily: this.daily[botId] ?? null };
        if (message.type === 'bot_activation_daily_get' && this.clock) answer.clock = this.clock;
        conn.deliver(answer);
        return true;
      }
      default:
        return false;
    }
  }

  releaseStarts(): void {
    const held = this.held;
    this.held = [];
    for (const answer of held) answer();
  }

  private newId(): string {
    return hex16(0xb0700000 + ++this.made + this.bots.length * 0x100 + this.assignments.length * 0x10000);
  }
}
