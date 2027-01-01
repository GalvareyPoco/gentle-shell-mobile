import { utf8Encode } from './bytes';

export type RelayMessage = Record<string, unknown>;

export type Activity = 'working' | 'idle' | 'waiting' | 'error';

export interface SessionQuestion {
  id: string;
  method: string;
  title: string;
  message: string;
  options: string[];
  asked?: number;
  cut: boolean;
}

export interface SessionTodo {
  done: number;
  doing: number;
  blocked: number;
  total: number;
  rev: number;
  now?: string;
}

export type SubagentState = 'running' | 'waiting' | 'finished' | 'failed' | 'stopped';

export interface SessionSubagent {
  id: string;
  name: string;
  agent: string;
  state: SubagentState;
  task?: string;
}

export interface SessionSubagents {
  shown: SessionSubagent[];
  more: number;
  rev: number;
}

export type SessionAgent = 'claude' | 'antigravity';

export interface SessionEntry {
  id: string;
  title: string;
  cwd?: string;
  state?: Activity | (string & {});
  since?: number;
  error?: string;
  restored?: boolean;
  closed?: boolean;
  hibernated?: boolean;
  question?: SessionQuestion;
  todo?: SessionTodo;
  failed?: string;
  subagents?: SessionSubagents;
  piId?: string;
  agent?: SessionAgent;
  nextModel?: string;
}

const LETTER_KINDS = ['task', 'message', 'reply', 'question', 'result', 'failure'] as const;

export type LetterKind = (typeof LETTER_KINDS)[number];

export type LetterEnd = { at: 'itself' | 'you' } | { at: 'linked'; name?: string } | { at: 'subagent' | 'session'; id: string; name?: string };

export interface Letter {
  id?: string;
  from: LetterEnd;
  to: LetterEnd;
  kind: LetterKind;
  text: string;
}

export interface SessionLetters {
  sessionId: string;
  letters: Letter[];
}

export interface FolderEntry {
  name: string;
  dir: boolean;
  repo: boolean;
}

export interface Folder {
  path: string;
  entries: FolderEntry[];
}

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const rec = (value: unknown): RelayMessage | null => (value && typeof value === 'object' && !Array.isArray(value) ? (value as RelayMessage) : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);

function clip(text: string, most: number): string {
  if (text.length <= most) return text;
  const letters = Array.from(text);
  return letters.length > most ? `${letters.slice(0, most).join('')}…` : text;
}

function said(value: unknown, most: number): string | undefined {
  const text = str(value)?.trim();
  return text ? clip(text, most) : undefined;
}

const ID_BYTES = 256;
const MODEL_BYTES = 512;
const AGENTS: readonly SessionAgent[] = ['claude', 'antigravity'];
const QUESTION_LETTERS = 1200;
const OPTIONS_MOST = 40;
const COUNT_MOST = 10_000;
const NOW_LETTERS = 100;
const FAILURE_LETTERS = 200;
const AGENT_LETTERS = 80;
const AGENTS_SHOWN = 3;
const DESCRIPTION_LETTERS = 4000;
const DESCRIPTIONS_MOST = 40;
const CONTEXT_LETTERS = 4000;
const AGENT_STATES: ReadonlySet<string> = new Set<SubagentState>(['running', 'waiting', 'finished', 'failed', 'stopped']);

function idOf(value: unknown): string | null {
  const id = str(value);
  return id && id.length <= ID_BYTES && utf8Encode(id).length <= ID_BYTES ? id : null;
}

function modelOf(value: unknown): string | undefined {
  const model = str(value);
  return model && /^[^/]+\/./.test(model) && model.length <= MODEL_BYTES && utf8Encode(model).length <= MODEL_BYTES ? model : undefined;
}

function parseQuestion(value: unknown): SessionQuestion | undefined {
  const raw = rec(value);
  const id = idOf(raw?.id);
  const method = str(raw?.method);
  if (!raw || !id || !method) return undefined;
  const options = raw.options ?? [];
  if (!Array.isArray(options) || !options.every((option): option is string => typeof option === 'string')) return undefined;
  let left = QUESTION_LETTERS;
  let cut = raw.cut === true || options.length > OPTIONS_MOST;
  const fit = (text: string): string => {
    const short = clip(text, left);
    if (short !== text) cut = true;
    left = Math.max(0, left - Array.from(short).length);
    return short;
  };
  const title = fit(str(raw.title) ?? '');
  const message = fit(str(raw.message) ?? '');
  if (!cut) options.forEach(fit);
  const question: SessionQuestion = { id, method, title, message, options: cut ? [] : options, cut };
  if (typeof raw.asked === 'number' && Number.isFinite(raw.asked)) question.asked = raw.asked;
  return question;
}

function parseTodo(value: unknown): SessionTodo | undefined {
  const raw = rec(value);
  if (!raw) return undefined;
  const [done, doing, blocked, total, rev] = [raw.done, raw.doing, raw.blocked, raw.total, raw.rev].map(count);
  if (done === null || doing === null || blocked === null || total === null || rev === null) return undefined;
  if (total === 0 || total > COUNT_MOST || done + doing + blocked > total) return undefined;
  const todo: SessionTodo = { done, doing, blocked, total, rev };
  const now = said(raw.now, NOW_LETTERS);
  if (now !== undefined) todo.now = now;
  return todo;
}

function parseSubagent(value: unknown): SessionSubagent[] {
  const raw = rec(value);
  const id = idOf(raw?.id);
  const state = str(raw?.state);
  const name = said(raw?.name, AGENT_LETTERS);
  const agent = said(raw?.agent, AGENT_LETTERS);
  if (!raw || !id || !name || !agent || !state || !AGENT_STATES.has(state)) return [];
  const subagent: SessionSubagent = { id, name, agent, state: state as SubagentState };
  const task = said(raw.task, AGENT_LETTERS);
  if (task !== undefined) subagent.task = task;
  return [subagent];
}

function parseSubagents(value: unknown): SessionSubagents | undefined {
  const raw = rec(value);
  const more = count(raw?.more);
  const rev = count(raw?.rev);
  if (!raw || !Array.isArray(raw.shown) || more === null || more > COUNT_MOST || rev === null) return undefined;
  const all = raw.shown.flatMap(parseSubagent);
  if (!all.length) return undefined;
  const shown = all.slice(0, AGENTS_SHOWN);
  return { shown, more: more + all.length - shown.length, rev };
}

export function parseSessions(message: RelayMessage): SessionEntry[] {
  const list = Array.isArray(message.sessions) ? message.sessions : [];
  const out: SessionEntry[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const id = str(entry.id);
    if (!id) continue;
    const session: SessionEntry = { id, title: str(entry.title) ?? '' };
    const cwd = str(entry.cwd);
    if (cwd !== undefined) session.cwd = cwd;
    const state = str(entry.state);
    if (state !== undefined) session.state = state;
    if (typeof entry.since === 'number' && Number.isFinite(entry.since)) session.since = entry.since;
    const error = str(entry.error);
    if (error !== undefined) session.error = error;
    if (entry.restored === true) session.restored = true;
    if (entry.closed === true) session.closed = true;
    if (entry.hibernated === true) session.hibernated = true;
    const question = parseQuestion(entry.question);
    if (question) session.question = question;
    const todo = parseTodo(entry.todo);
    if (todo) session.todo = todo;
    const failed = said(entry.failed, FAILURE_LETTERS);
    if (failed !== undefined) session.failed = failed;
    const subagents = parseSubagents(entry.subagents);
    if (subagents) session.subagents = subagents;
    const piId = piIdOf(entry.sessionFile);
    if (piId) session.piId = piId;
    const agent = AGENTS.find((known) => known === entry.agent);
    if (agent) session.agent = agent;
    const nextModel = modelOf(entry.nextModel);
    if (nextModel) session.nextModel = nextModel;
    out.push(session);
  }
  return out;
}

const LETTERS_MOST = 8;
const LETTERS_IN_ALL = 64;
const LETTER_LETTERS = 160;

function piIdOf(value: unknown): string | null {
  const name = str(value)?.split(/[/\\]/).pop();
  return idOf(name?.replace(/\.jsonl$/, '').split('_').pop());
}

function parseEnd(value: unknown): LetterEnd | null {
  const raw = rec(value);
  if (!raw) return null;
  if (raw.you === true) return { at: 'you' };
  const name = said(raw.name, AGENT_LETTERS);
  const named = name === undefined ? {} : { name };
  if (raw.linked === true) return { at: 'linked', ...named };
  for (const at of ['subagent', 'session'] as const) {
    if (raw[at] === undefined || raw[at] === null) continue;
    const id = idOf(raw[at]);
    return id ? { at, id, ...named } : null;
  }
  return { at: 'itself' };
}

function parseLetter(value: unknown): Letter[] {
  const raw = rec(value);
  const from = parseEnd(raw?.from);
  const to = parseEnd(raw?.to);
  const kind = LETTER_KINDS.find((known) => known === raw?.said);
  const text = said(raw?.text, LETTER_LETTERS);
  if (!raw || !from || !to || !kind || text === undefined) return [];
  if ((from.at === 'itself') === (to.at === 'itself')) return [];
  const id = idOf(raw.id);
  return [{ ...(id ? { id } : {}), from, to, kind, text }];
}

export function parseLetters(message: RelayMessage): SessionLetters[] {
  const list = Array.isArray(message.sessions) ? message.sessions : [];
  let left = LETTERS_IN_ALL;
  return list.flatMap((value) => {
    const raw = rec(value);
    const sessionId = str(raw?.id);
    if (!raw || !sessionId || raw.closed === true || !Array.isArray(raw.messages)) return [];
    const letters = raw.messages.slice(-LETTERS_MOST).flatMap(parseLetter).slice(0, left);
    left -= letters.length;
    return letters.length ? [{ sessionId, letters }] : [];
  });
}

const CONTEXT = ['happening', 'done', 'risk', 'recommendation', 'ifUnanswered'] as const;
export type QuestionContext = (typeof CONTEXT)[number];

export interface QuestionDetails {
  number: number;
  of: number;
  descriptions: ReadonlyMap<string, string>;
  context: readonly (readonly [QuestionContext, string])[];
}

export function parseQuestionDetails(response: RelayMessage, id: string): QuestionDetails | null {
  const question = rec(detailsOf(response)?.question);
  const number = count(question?.number);
  const of = count(question?.of);
  if (!question || question.id !== id || !number || !of || number > of) return null;
  const descriptions = new Map<string, string>();
  for (const [label, text] of Object.entries(rec(question.descriptions) ?? {}).slice(0, DESCRIPTIONS_MOST)) {
    const means = said(text, DESCRIPTION_LETTERS);
    if (means !== undefined) descriptions.set(label, means);
  }
  const about = rec(question.context) ?? {};
  const context = CONTEXT.flatMap((name) => {
    const text = said(about[name], CONTEXT_LETTERS);
    return text === undefined ? [] : [[name, text] as const];
  });
  return { number, of, descriptions, context };
}

export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'blocked';

export interface SessionTask {
  title: string;
  status: TaskStatus;
  note?: string;
}

export interface SessionCard {
  asked?: string;
  said?: string;
  steps: SubagentStep[];
}

export interface SessionDetails {
  card?: SessionCard;
  tasks: SessionTask[];
  subagents: SessionSubagent[];
}

export interface SubagentStep {
  text: string;
  state: 'running' | 'done' | 'failed';
}

export interface SubagentDetails extends SessionSubagent {
  needs: 'nothing' | 'turn' | 'answer';
  question?: string;
  asked?: string;
  steps?: SubagentStep[];
  cut: boolean;
  said?: string;
  failure?: string;
}

const TASKS_MOST = 100;
const TASK_LETTERS = 300;
const AGENTS_MOST = 50;
const STEPS_MOST = 6;
const STEP_LETTERS = 160;
const ASKED_LETTERS = 1000;
const SAID_LETTERS = 2000;
const WHY_LETTERS = 500;
const TASK_STATUSES: ReadonlySet<string> = new Set<TaskStatus>(['pending', 'in_progress', 'done', 'blocked']);
const STEP_STATES: ReadonlySet<string> = new Set<SubagentStep['state']>(['running', 'done', 'failed']);
const WHOLE: ReadonlySet<string> = new Set(['select', 'confirm', 'input']);
const NEEDS: ReadonlySet<string> = new Set<SubagentDetails['needs']>(['nothing', 'turn', 'answer']);

function detailsOf(response: RelayMessage): RelayMessage | null {
  const record = rec(response.record);
  return record?.success === true ? (rec(record.data) ?? {}) : null;
}

function parseTask(value: unknown): SessionTask[] {
  const raw = rec(value);
  const title = said(raw?.title, TASK_LETTERS);
  if (!raw || title === undefined) return [];
  const status = str(raw.status) ?? '';
  const task: SessionTask = { title, status: TASK_STATUSES.has(status) ? (status as TaskStatus) : 'pending' };
  const note = said(raw.note, TASK_LETTERS);
  if (note !== undefined) task.note = note;
  return [task];
}

export function parseSessionDetails(response: RelayMessage): SessionDetails | null {
  const data = detailsOf(response);
  if (!data) return null;
  const tasks = Array.isArray(data.todo) ? data.todo : [];
  const subagents = Array.isArray(data.subagents) ? data.subagents : [];
  const details: SessionDetails = { tasks: tasks.slice(0, TASKS_MOST).flatMap(parseTask), subagents: subagents.slice(-AGENTS_MOST).flatMap(parseSubagent) };
  const card = parseCard(data);
  if (card) details.card = card;
  return details;
}

function parseCard(data: RelayMessage): SessionCard | null {
  const asked = said(data.asked, ASKED_LETTERS);
  const last = said(data.said, SAID_LETTERS);
  const steps = parseSteps(data.steps);
  if (asked === undefined && last === undefined && !steps.length) return null;
  const card: SessionCard = { steps };
  if (asked !== undefined) card.asked = asked;
  if (last !== undefined) card.said = last;
  return card;
}

export function parseWholeQuestion(response: RelayMessage, id: string): SessionQuestion | null {
  const raw = rec(detailsOf(response)?.dialog);
  if (!raw || raw.id !== id) return null;
  const method = str(raw.method) ?? '';
  const title = str(raw.title);
  const message = raw.message ?? '';
  if (!WHOLE.has(method) || title === undefined || typeof message !== 'string') return null;
  const options = method === 'select' ? raw.options : [];
  if (!Array.isArray(options) || !options.every((option): option is string => typeof option === 'string')) return null;
  return { id, method, title, message, options, cut: false };
}

const parseSteps = (value: unknown): SubagentStep[] => (Array.isArray(value) ? value.slice(-STEPS_MOST).flatMap(parseStep) : []);

function parseStep(value: unknown): SubagentStep[] {
  const raw = rec(value);
  const text = said(raw?.text, STEP_LETTERS);
  const state = str(raw?.state) ?? '';
  return text !== undefined && STEP_STATES.has(state) ? [{ text, state: state as SubagentStep['state'] }] : [];
}

export function parseSubagentDetails(response: RelayMessage, id: string): SubagentDetails | 'unlisted' | null {
  const data = detailsOf(response);
  if (!data) return null;
  if (data.subagent === undefined || data.subagent === null) return 'unlisted';
  const raw = rec(data.subagent);
  const [entry] = parseSubagent(raw);
  const needs = str(raw?.needs) ?? '';
  if (!raw || entry?.id !== id || !NEEDS.has(needs)) return null;
  const about: SubagentDetails = { ...entry, needs: needs as SubagentDetails['needs'], cut: raw.cut === true };
  const texts = { question: said(raw.question, WHY_LETTERS), asked: said(raw.asked, ASKED_LETTERS), said: said(raw.said, SAID_LETTERS), failure: said(raw.failure, WHY_LETTERS) };
  for (const [name, text] of Object.entries(texts)) if (text !== undefined) about[name as keyof typeof texts] = text;
  if (Array.isArray(raw.steps)) about.steps = parseSteps(raw.steps);
  return about;
}

export function parseFolder(message: RelayMessage): Folder {
  const entries = Array.isArray(message.entries) ? message.entries : [];
  return {
    path: str(message.path) ?? '',
    entries: entries
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && typeof (e as RelayMessage).name === 'string')
      .map((e) => ({ name: e.name as string, dir: e.dir === true, repo: e.repo === true })),
  };
}
