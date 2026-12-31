import type { SessionAgent, SessionEntry } from './protocol';

export const AGENT_NAMES: Record<SessionAgent, string> = { claude: 'Claude', antigravity: 'Antigravity' };

export function agentOf(relay: { readonly sessions?: readonly SessionEntry[] | null }, session: string): SessionAgent | undefined {
  return relay.sessions?.find(({ id }) => id === session)?.agent;
}
