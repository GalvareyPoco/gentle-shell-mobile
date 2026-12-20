import { t } from '../i18n';
import { base64ToBytes } from './bytes';
import type { RelayMessage } from './protocol';

export interface TerminalEntry {
  terminal: string;
  cwd: string;
}

export interface ExecRequest {
  cwd: string;
  /** The program first, then its arguments; run directly, never through a shell. */
  argv: string[];
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface ExecResult {
  code: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export interface FsEntry {
  name: string;
  isDir: boolean;
  hidden: boolean;
  ignored: boolean;
}

export interface FsListing {
  entries: FsEntry[];
  truncated: boolean;
}

export interface FsFile {
  len: number;
  modified: number | null;
  data: Uint8Array;
  truncated: boolean;
}

export type EngramRead =
  | { kind: 'project'; cwd: string }
  | { kind: 'recent'; project?: string; limit: number }
  | { kind: 'search'; q: string; project?: string; limit: number }
  | { kind: 'observation'; id: number }
  | { kind: 'projects' };

export interface EngramAnswer {
  status: number;
  body?: unknown;
}

export interface BotSpec {
  name: string;
  instructions: string;
  cwd: string;
}

export interface Bot extends BotSpec {
  id: string;
}

export interface BotAssignment {
  id: string;
  botId: string;
  submissionId: string;
  text: string;
  state: string;
}

export type RunState = 'queued' | 'notDelivered' | 'unconfirmed' | 'delivered';

export interface AssignmentRun {
  state: RunState;
  sessionId: string | null;
  sessionAvailable: boolean;
  reason?: string;
  unavailableReason?: string;
  activity?: string;
}

export interface AssignmentHistory {
  botId: string;
  assignments: BotAssignment[];
  runs: Record<string, AssignmentRun>;
}

export interface AssignmentReply {
  botId: string;
  assignmentId: string;
  replyId: string;
  text: string;
}

export interface DailyRule {
  workKey: string;
  text: string;
  time?: string;
  days?: number[];
}

export interface MachineClock {
  time: string;
  utcOffsetMinutes: number;
}

export interface DailyAnswer {
  botId: string;
  daily: DailyRule | null;
  clock?: MachineClock;
}

export interface HostMachine {
  name: string;
  host: string;
  port: number;
  fingerprint: string;
}

export interface HostMachines {
  host: boolean;
  hostMoved: string | null;
  machines: unknown[];
}

const str = (value: unknown): value is string => typeof value === 'string';
const obj = (value: unknown): value is RelayMessage => !!value && typeof value === 'object' && !Array.isArray(value);

export function parseTerminals(message: RelayMessage): TerminalEntry[] {
  const list = Array.isArray(message.terminals) ? message.terminals : [];
  return list.filter((t): t is RelayMessage => obj(t) && str(t.terminal)).map((t) => ({ terminal: t.terminal as string, cwd: str(t.cwd) ? t.cwd : '' }));
}

export function parseExecResult(message: RelayMessage): ExecResult {
  return {
    code: typeof message.code === 'number' ? message.code : null,
    stdout: str(message.stdout) ? message.stdout : '',
    stderr: str(message.stderr) ? message.stderr : '',
    truncated: message.truncated === true,
  };
}

export function parseFsListing(message: RelayMessage): FsListing {
  const list = Array.isArray(message.entries) ? message.entries : [];
  return {
    entries: list
      .filter((e): e is RelayMessage => obj(e) && str(e.name) && e.name !== '')
      .map((e) => ({ name: e.name as string, isDir: e.isDir === true, hidden: e.hidden === true, ignored: e.ignored === true })),
    truncated: message.truncated === true,
  };
}

export function parseFsFile(message: RelayMessage): FsFile {
  let data: Uint8Array;
  try {
    data = str(message.data) ? base64ToBytes(message.data) : new Uint8Array(0);
  } catch {
    throw new Error(t('native.relay.file_not_base64'));
  }
  return {
    len: typeof message.len === 'number' ? message.len : data.length,
    modified: typeof message.modified === 'number' ? message.modified : null,
    data,
    truncated: message.truncated === true,
  };
}

export function parseEngramAnswer(message: RelayMessage): EngramAnswer {
  const answer: EngramAnswer = { status: typeof message.status === 'number' ? message.status : 0 };
  if ('body' in message) answer.body = message.body;
  return answer;
}

export function parseBot(value: unknown): Bot | null {
  if (!obj(value) || !str(value.id) || !str(value.name) || !str(value.instructions) || !str(value.cwd)) return null;
  return { id: value.id, name: value.name, instructions: value.instructions, cwd: value.cwd };
}

export function parseBots(message: RelayMessage): Bot[] {
  const list = Array.isArray(message.bots) ? message.bots : [];
  return list.map(parseBot).filter((b): b is Bot => b !== null);
}

export function parseAssignment(value: unknown): BotAssignment | null {
  if (!obj(value) || !str(value.id) || !str(value.botId) || !str(value.text)) return null;
  return {
    id: value.id,
    botId: value.botId,
    submissionId: str(value.submissionId) ? value.submissionId : '',
    text: value.text,
    state: str(value.state) ? value.state : 'queued',
  };
}

const RUN_STATES = new Set(['queued', 'notDelivered', 'unconfirmed', 'delivered']);

export function parseRun(value: unknown): AssignmentRun | null {
  if (!obj(value) || !str(value.state) || !RUN_STATES.has(value.state) || typeof value.sessionAvailable !== 'boolean') return null;
  const sessionId = value.sessionId === null || value.sessionId === undefined ? null : str(value.sessionId) ? value.sessionId : undefined;
  if (sessionId === undefined) return null;
  const run: AssignmentRun = { state: value.state as RunState, sessionId, sessionAvailable: value.sessionAvailable };
  if (str(value.reason)) run.reason = value.reason;
  if (str(value.unavailableReason)) run.unavailableReason = value.unavailableReason;
  if (str(value.activity)) run.activity = value.activity;
  return run;
}

export function parseAssignments(message: RelayMessage): AssignmentHistory {
  const list = Array.isArray(message.assignments) ? message.assignments : [];
  const runs: Record<string, AssignmentRun> = {};
  if (obj(message.runs)) {
    for (const [id, value] of Object.entries(message.runs)) {
      const run = parseRun(value);
      if (run) runs[id] = run;
    }
  }
  return {
    botId: str(message.botId) ? message.botId : '',
    assignments: list.map(parseAssignment).filter((a): a is BotAssignment => a !== null),
    runs,
  };
}

export function parseReply(value: unknown): AssignmentReply | null {
  if (!obj(value) || !str(value.botId) || !str(value.assignmentId) || !str(value.replyId) || !str(value.text)) return null;
  return { botId: value.botId, assignmentId: value.assignmentId, replyId: value.replyId, text: value.text };
}

export function parseReplies(message: RelayMessage): AssignmentReply[] {
  const list = Array.isArray(message.replies) ? message.replies : [];
  return list.map(parseReply).filter((r): r is AssignmentReply => r !== null);
}

export function parseDaily(message: RelayMessage): DailyAnswer {
  const answer: DailyAnswer = { botId: str(message.botId) ? message.botId : '', daily: null };
  const daily = message.daily;
  if (obj(daily) && str(daily.workKey) && str(daily.text)) {
    const rule: DailyRule = { workKey: daily.workKey, text: daily.text };
    if (str(daily.time)) rule.time = daily.time;
    if (Array.isArray(daily.days) && daily.days.every((d) => Number.isInteger(d))) rule.days = daily.days as number[];
    answer.daily = rule;
  }
  const clock = message.clock;
  if (obj(clock) && str(clock.time) && typeof clock.utcOffsetMinutes === 'number') {
    answer.clock = { time: clock.time, utcOffsetMinutes: clock.utcOffsetMinutes };
  }
  return answer;
}

export function parseHostMachines(message: RelayMessage): HostMachines {
  return {
    host: message.host === true,
    hostMoved: str(message.hostMoved) ? message.hostMoved : null,
    machines: Array.isArray(message.machines) ? message.machines : [],
  };
}
