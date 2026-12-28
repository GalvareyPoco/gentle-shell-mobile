export interface RelayListener {
  onConnected(hello: Record<string, unknown>): void;
  onMessage(message: Record<string, unknown>): void;
  onClosed(reason: string): void;
}
export interface RelayConnection {
  send(message: Record<string, unknown>): void;
  close(): void;
}

export interface PairedHost {
  host: string;
  port: number;
  fingerprint: string;
}

export interface PairingListener extends RelayListener {
  onPairingCode(code: string): void;
}

export interface Pairing {
  connection: RelayConnection;
  host: PairedHost;
}

export type PairingStartErrorKind = 'link' | 'name' | 'identity' | 'unsupported';

export class PairingStartError extends Error {
  constructor(
    readonly kind: PairingStartErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'PairingStartError';
  }
}

export interface RelayTransport {
  connectTailnet(host: string, port: number, listener: RelayListener): RelayConnection;
  pair(link: string, deviceName: string, listener: PairingListener): Pairing;
  connectPaired(host: PairedHost, listener: RelayListener): RelayConnection;
}
