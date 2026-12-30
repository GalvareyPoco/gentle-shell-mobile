import { FakeHost, FakeTransport } from '../fakeTransport';
import type { RelayMessage } from '../protocol';

const EVERY_MS = 5;
const said = (text: string): RelayMessage => ({ from: {}, to: { session: 'p2' }, said: 'message', text });
const passes = (ms: number) => new Promise((done) => setTimeout(done, ms));

function world() {
  const transport = new FakeTransport();
  const host = transport.addHost('box', 47471, new FakeHost({ sessions: [{ id: 'a', title: 'Pay' }], chat: { everyMs: EVERY_MS, said: ['One', 'Two', 'Three'].map((text) => ['a', said(text)] as const) } }));
  const heard: string[] = [];
  const connect = () =>
    transport.connectTailnet('box', 47471, {
      onConnected: () => undefined,
      onClosed: () => undefined,
      onMessage: (message: RelayMessage) => {
        const sessions = (message.sessions ?? []) as { messages?: { text: string }[] }[];
        heard.push(...sessions.flatMap(({ messages = [] }) => messages.map(({ text }) => text)));
      },
    });
  return { host, heard, connect };
}

describe('the scripted chat of a demo machine', () => {
  it('goes on after a reconnection where it was, and says nothing twice', async () => {
    const { host, heard, connect } = world();
    connect();
    while (!heard.length) await passes(1);
    host.dropAll();
    await passes(4 * EVERY_MS);
    expect(heard).toEqual(['One']);
    connect();
    await passes(20 * EVERY_MS);
    expect(heard).toEqual(['One', 'Two', 'Three']);
    connect();
    await passes(8 * EVERY_MS);
    expect(heard).toEqual(['One', 'Two', 'Three']);
  });

  it('is one, however many are connected', async () => {
    const { heard, connect } = world();
    const [first] = [connect(), connect()];
    await passes(20 * EVERY_MS);
    expect(heard).toEqual(['One', 'One', 'Two', 'Two', 'Three', 'Three']);
    first.close();
  });
});
