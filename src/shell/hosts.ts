import type { RelayMessage } from '../relay/protocol';

export interface MessageSource {
  client(machineId: string): { subscribe(listener: (message: RelayMessage) => void): () => void } | undefined;
}
