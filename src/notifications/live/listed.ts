import type { MachineView } from '../../machines/fleet';
import { tabKey } from '../../state/tabs';
import { askKindOf, reached, type LiveProgress, type OpenAsk } from './model';

export interface Known {
  progress: ReadonlyMap<string, LiveProgress>;
  asks: ReadonlyMap<string, OpenAsk>;
}

export function knownFromLists(machines: readonly MachineView[], left: Known): Known {
  const progress = new Map(left.progress);
  const asks = new Map(left.asks);
  for (const { machine, sessions } of machines.filter(reached)) {
    for (const { id, state, todo, question } of sessions) {
      const key = tabKey(machine.id, id);
      if (todo) progress.set(key, { done: todo.done, total: todo.total });
      if (question && (state === 'waiting' || state === 'working')) asks.set(key, { questionId: question.id, kind: askKindOf(question.method) });
      else if (state !== 'waiting') asks.delete(key);
    }
  }
  return { progress, asks };
}
