import type { SessionSubagent, SessionSubagents, SessionTask, SubagentState } from '../relay/protocol';
import { oneLine } from './text';

const NAME_LETTERS = 80;
const MATTERS: ReadonlySet<SubagentState> = new Set(['running', 'waiting', 'failed']);
const ACTIVE: ReadonlySet<SubagentState> = new Set(['running', 'waiting']);

export function cleanSubagent({ id, name, agent, state, task }: SessionSubagent): SessionSubagent {
  const subagent: SessionSubagent = { id, name: oneLine(name, NAME_LETTERS), agent: oneLine(agent, NAME_LETTERS), state };
  const about = task && oneLine(task, NAME_LETTERS);
  if (about) subagent.task = about;
  return subagent;
}

const first = (all: readonly SessionSubagent[], states: ReadonlySet<SubagentState>): SessionSubagent[] => [...all.filter((one) => states.has(one.state)), ...all.filter((one) => !states.has(one.state))];

export const onCard = ({ shown }: SessionSubagents): SessionSubagent[] => first(shown, MATTERS);

export interface Crew {
  subagents: SessionSubagent[];
  more: number;
}

export function crewOf({ shown, more }: SessionSubagents, all: readonly SessionSubagent[]): Crew {
  const now = new Map(shown.map((one) => [one.id, one]));
  const known = new Set(all.map((one) => one.id));
  const merged = [...all.map((one) => now.get(one.id) ?? one), ...shown.filter((one) => !known.has(one.id))];
  return { subagents: first(merged.reverse(), ACTIVE), more: Math.max(0, shown.length + more - merged.length) };
}

export function tasksAround(tasks: readonly SessionTask[], most: number): SessionTask[] {
  const doing = tasks.findIndex((task) => task.status === 'in_progress');
  const left = tasks.findIndex((task) => task.status !== 'done');
  const present = doing >= 0 ? doing : left >= 0 ? left : tasks.length;
  const from = Math.max(0, Math.min(present - 2, tasks.length - most));
  return tasks.slice(from, from + most);
}
