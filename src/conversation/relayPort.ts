import type { ConnectionState } from '../relay/client';
import type { RelayMessage, SessionEntry } from '../relay/protocol';

export interface ConversationRelay {
  readonly state: ConnectionState;
  readonly sessions?: readonly SessionEntry[] | null;
  readonly host?: string;
  readonly port?: number;
  onState(listener: (state: ConnectionState) => void): () => void;
  subscribe(listener: (message: RelayMessage) => void): () => void;
  attach(session: string, options?: { historyPaging?: boolean }): Promise<RelayMessage>;
  detach(session: string): Promise<RelayMessage>;
  send(message: RelayMessage): void;
  request(session: string, command: Record<string, unknown>, options?: { timeout?: boolean }): Promise<RelayMessage>;
  desktop(session: string, payload: string): Promise<RelayMessage>;
}
