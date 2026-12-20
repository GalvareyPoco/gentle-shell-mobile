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
  /** Six digits as `123 456`: the owner confirms this phone when that machine shows the same. */
  onPairingCode(code: string): void;
}

export interface Pairing {
  connection: RelayConnection;
  host: PairedHost;
}

export type PairingStartErrorKind = 'link' | 'name' | 'identity' | 'unsupported';

/** Thrown by `pair` before anything is dialed. Its message never repeats the link. */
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
