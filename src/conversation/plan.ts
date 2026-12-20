import type { Item, ToolItem } from './types';

/** The statuses gentle-pi writes; a task keeps any other as sent. */
export type TodoStatus = 'pending' | 'in_progress' | 'done' | 'blocked' | 'dropped';

export interface TodoTask {
  title: string;
  status: string;
  note: string;
}

export interface PlanProgress {
  done: number;
  total: number;
  blocked: number;
  current: TodoTask | null;
}

export function todoTasks(tool: ToolItem): TodoTask[] | null {
  if (tool.name !== 'todo') return null;
  const details = tool.details as { gentleTodo?: { tasks?: unknown } } | null;
  const tasks = details && typeof details === 'object' ? details.gentleTodo?.tasks : null;
  if (!Array.isArray(tasks)) return null;
  return tasks.map((raw) => {
    const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
      title: typeof x.title === 'string' ? x.title : '',
      status: typeof x.status === 'string' ? x.status : 'pending',
      note: typeof x.note === 'string' ? x.note : '',
    };
  });
}

export function selectPlan(items: readonly Item[]): TodoTask[] | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (item.kind !== 'tool' || item.name !== 'todo') continue;
    const tasks = todoTasks(item);
    if (tasks) return tasks;
  }
  return null;
}

export function planProgress(tasks: readonly TodoTask[]): PlanProgress {
  const first = (status: string) => tasks.find((t) => t.status === status) ?? null;
  return {
    done: tasks.filter((t) => t.status === 'done' || t.status === 'dropped').length,
    total: tasks.length,
    blocked: tasks.filter((t) => t.status === 'blocked').length,
    current: first('in_progress') ?? first('blocked') ?? first('pending'),
  };
}

export interface PlanChange {
  kind: 'done' | 'blocked';
  title: string;
}

export function planChanges(before: readonly TodoTask[], after: readonly TodoTask[]): PlanChange[] {
  if (!before.length) return [];
  const out: PlanChange[] = [];
  for (const task of after) {
    const old = before.find((b) => b.title === task.title);
    if (old && old.status === task.status) continue;
    if (task.status === 'done' || task.status === 'blocked') out.push({ kind: task.status, title: task.title });
  }
  return out;
}
