import type { Way } from './motion';
import type { CenterSession } from './rules';
import { at, type Recipient } from './talk';

export interface Turn {
  to: Recipient | null;
  asked: string | null;
  way: Way | null;
}

export function turned(was: Turn, to: Recipient | null, asked: string | null, asking: readonly CenterSession[]): Turn {
  const from = was.to;
  if (at(from) === at(to)) return was.asked === asked ? was : { to, asked, way: 'next' };
  if (!to) return { to, asked, way: 'falls' };
  if (!from) return { to, asked, way: 'rises' };
  const placeIn = ({ key }: Recipient) => asking.findIndex((session) => session.key === key);
  const ahead = placeIn(to) >= 0 && placeIn(to) < placeIn(from);
  const leavesSubagent = !!from.subagent && from.key === to.key && !to.subagent;
  return { to, asked, way: ahead || leavesSubagent ? 'back' : 'next' };
}
