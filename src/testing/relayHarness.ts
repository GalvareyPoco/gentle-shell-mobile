import { act, screen } from '@testing-library/react-native';

import { RelayClient, type ConnectionState } from '../relay/client';
import type { Clock } from '../relay/clock';
import { FakeHost, FakeTransport, type FakeConnection, type FakeHostOptions } from '../relay/fakeTransport';
import type { RelayMessage } from '../relay/protocol';
import { FakeClock } from './fakeClock';

/* eslint-disable @typescript-eslint/no-require-imports -- Node's own timers: Jest's fake timers replace the globals, never these */
const { setImmediate: realSetImmediate } = require('timers') as { setImmediate(fn: () => void): unknown };
/* eslint-enable @typescript-eslint/no-require-imports */

export interface FakeRelayClientOptions {
  clock?: Clock;
  requestTimeoutMs?: number;
  randomId?: () => string;
}

export function fakeRelay(options: FakeHostOptions = {}, clientOptions: FakeRelayClientOptions = {}) {
  const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
  const host = transport.addHost('box', 47471, new FakeHost(options));
  const client = new RelayClient({ transport, host: 'box', port: 47471, ...clientOptions });
  const states: ConnectionState[] = [];
  client.onState((state) => states.push(state));
  client.start();
  const conn = (): FakeConnection => transport.connections[transport.connections.length - 1];
  const wire = (): RelayMessage[] => transport.connections.flatMap((c) => c.sent);
  const last = (): RelayMessage | undefined => wire().at(-1);
  const sent = (type: string): RelayMessage[] => transport.sent(type);
  const commands = (): RelayMessage[] => sent('request').map((m) => m.command as RelayMessage);
  const actions = (): RelayMessage[] => commands().filter((c) => !String(c.type).startsWith('get_'));
  const silence = (): void => {
    conn().onSend = null;
  };
  return { transport, host, client, conn, states, wire, last, sent, commands, actions, silence };
}

export type FakeRelay = ReturnType<typeof fakeRelay>;

export async function connectedRelay(options: FakeHostOptions = {}, clientOptions: FakeRelayClientOptions = {}): Promise<FakeRelay> {
  const relay = fakeRelay(options, clientOptions);
  await flush();
  if (relay.client.state !== 'connected') throw new Error(`the fake relay did not connect (${relay.client.state})`);
  return relay;
}

export async function silentRelay(options: FakeHostOptions = {}, clientOptions: FakeRelayClientOptions = {}): Promise<FakeRelay> {
  const relay = await connectedRelay(options, { clock: new FakeClock(), ...clientOptions });
  relay.silence();
  return relay;
}

export async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  promise.then(
    () => (done = true),
    () => (done = true),
  );
  await flush();
  return done;
}

export async function answers<T>(
  call: (client: RelayClient) => Promise<T>,
  sent: RelayMessage,
  answer: (id: string) => RelayMessage,
  expected: T,
  hello: RelayMessage = { type: 'hello', version: 1 },
  clientOptions: FakeRelayClientOptions = {},
): Promise<void> {
  const relay = await silentRelay({ hello }, clientOptions);
  const promise = call(relay.client);
  const message = relay.last();
  expect(message).toEqual({ ...sent, id: expect.any(String) });
  const id = String(message?.id);
  relay.conn().deliver(answer('someone-else'));
  expect(await isSettled(promise)).toBe(false);
  relay.conn().deliver(answer(id));
  await expect(promise).resolves.toEqual(expected);
}

function shown(): string {
  try {
    return JSON.stringify(screen.toJSON());
  } catch {
    return '';
  }
}

const QUIET_ROUNDS = 2;
const MAX_ROUNDS = 60;

export async function pump(): Promise<void> {
  let last = shown();
  let quiet = 0;
  for (let round = 0; round < MAX_ROUNDS && quiet < QUIET_ROUNDS; round++) {
    await flush();
    const now = shown();
    quiet = now === last ? quiet + 1 : 0;
    last = now;
  }
}

export async function flush(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => realSetImmediate(resolve));
  });
}
