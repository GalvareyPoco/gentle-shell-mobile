import { render, screen } from '@testing-library/react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import { pump } from '../../testing/relayHarness';
import { base64ToBytes, decodeUtf8 } from '../bytes';
import { RelayClient } from '../client';
import { DEMO_SHOWCASE, demoTransport } from '../demo';
import type { RelayMessage } from '../protocol';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

/** A raw connection to the demo workstation: `ask` sends one message and resolves with the answer of its id. */
async function wire() {
  const transport = demoTransport();
  const heard: RelayMessage[] = [];
  const conn = transport.connectTailnet('workstation', 47471, {
    onConnected: () => undefined,
    onMessage: (message) => heard.push(message),
    onClosed: () => undefined,
  });
  await tick();
  let next = 0;
  const ask = async (message: RelayMessage): Promise<RelayMessage> => {
    const id = `q-${++next}`;
    conn.send({ ...message, id });
    await tick();
    const answer = heard.find((m) => m.id === id);
    if (!answer) throw new Error(`no answer to ${String(message.type)}`);
    return answer;
  };
  /** Send a message that has no answer (terminal input). */
  const send = async (message: RelayMessage): Promise<void> => {
    conn.send({ ...message, id: `q-${++next}` });
    await tick();
  };
  const output = () =>
    heard
      .filter((m) => m.type === 'terminal_output')
      .map((m) => decodeUtf8(base64ToBytes(String(m.data))).text)
      .join('');
  return { transport, ask, send, output, close: () => conn.close() };
}

describe('the demo relay', () => {
  let fetchSpy: jest.SpyInstance | null = null;
  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.reject(new Error('the demo must stay offline')));
  });
  afterEach(() => {
    fetchSpy?.mockRestore();
  });

  it('opens the showcase session with its plan, its tool calls, an answer with code, and five generated-UI cards, offline', async () => {
    const transport = demoTransport();
    const client = new RelayClient({ transport, host: 'workstation', port: 47471 });
    client.start();
    await pump();
    await render(
      <ConversationView relay={client} sessionId={DEMO_SHOWCASE.id} title={DEMO_SHOWCASE.title} machineName="Workstation" tabKey="m1:showcase" onBack={() => undefined} />,
    );
    await pump();

    // The todo island, with the plan's progress.
    expect(screen.getByTestId('todo-layer')).toBeTruthy();
    expect(screen.getByText('3/5')).toBeTruthy();
    // The tool steps (an edit and a test run) and the markdown answer with its code block.
    expect(screen.getByLabelText(/^Edited 1 file, Ran 1 command/)).toBeTruthy();
    expect(screen.getByText('// src/checkout/flags.ts')).toBeTruthy();
    // The generated-UI cards, as gentle_ui results bring them.
    for (const title of ['Shop architecture', 'Checkout redesign', 'Rollout', 'Payment providers', 'Checkout conversion']) {
      expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText('This surface could not be shown.')).toBeNull();

    // The demo relay is in-memory: the session went nowhere.
    expect(transport.connections.map((c) => `${c.host}:${c.port}`)).toEqual(['workstation:47471']);
    expect(fetchSpy).not.toHaveBeenCalled();
    client.close();
    await pump();
  });

  it('has a terminal running in the shop with a short shell session (git status, a passing test run)', async () => {
    const demo = await wire();
    const list = await demo.ask({ type: 'terminal_list' });
    expect(list.terminals).toEqual([{ terminal: 't-1', cwd: '/home/me/shop' }]);
    await demo.ask({ type: 'terminal_attach', terminal: 't-1' });
    const shown = demo.output();
    expect(shown).toContain('me@workstation:~/shop$ git status');
    expect(shown).toContain('modified:   src/checkout/CheckoutPage.tsx');
    expect(shown).toContain('me@workstation:~/shop$ npm test');
    expect(shown).toMatch(/Tests:\s+\S*19 passed/);
    demo.close();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('has a file tree and git changes with a small diff for the shop', async () => {
    const demo = await wire();
    const tree = await demo.ask({ type: 'fs_list', path: '/home/me/shop' });
    expect((tree.entries as { name: string }[]).map((e) => e.name)).toEqual(expect.arrayContaining(['src', 'tests', 'README.md', 'package.json']));
    const checkout = await demo.ask({ type: 'fs_list', path: '/home/me/shop/src/checkout' });
    expect((checkout.entries as { name: string }[]).map((e) => e.name)).toContain('CheckoutPage.tsx');
    const page = await demo.ask({ type: 'fs_read', path: '/home/me/shop/src/checkout/CheckoutPage.tsx', limit: 65536 });
    expect(decodeUtf8(base64ToBytes(String(page.data))).text).toContain('export function CheckoutPage');

    const status = await demo.ask({ type: 'exec', cwd: '/home/me/shop', argv: ['git', 'status', '--porcelain=v1', '-z'] });
    expect(status.stdout).toContain(' M src/checkout/CheckoutPage.tsx\0');
    const diff = await demo.ask({ type: 'exec', cwd: '/home/me/shop', argv: ['git', 'diff', '--', 'src/checkout/CheckoutPage.tsx'] });
    expect(diff.stdout).toContain('@@');
    expect(diff.stdout).toContain('+');
    demo.close();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('has a source file past 100 lines in the shop, so the viewer shows three-digit line numbers', async () => {
    const demo = await wire();
    const checkout = await demo.ask({ type: 'fs_list', path: '/home/me/shop/src/checkout' });
    expect((checkout.entries as { name: string }[]).map((e) => e.name)).toContain('validation.ts');
    const read = await demo.ask({ type: 'fs_read', path: '/home/me/shop/src/checkout/validation.ts', limit: 65536 });
    const text = decodeUtf8(base64ToBytes(String(read.data))).text;
    expect(text.split('\n').length).toBeGreaterThan(100);
    expect(text).toContain('export function validateAddress');
    demo.close();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps every demo path neutral: under /home/me or /Users/me', () => {
    const transport = demoTransport();
    const host = transport.host('workstation', 47471);
    const cwds = (host?.sessions ?? []).map((s) => s.cwd);
    expect(cwds.length).toBeGreaterThan(0);
    for (const cwd of cwds) expect(cwd).toMatch(/^\/home\/me\//);
  });
});

describe('the fake shell', () => {
  it('a spawned shell keeps the scripted commands it ran for a later attach; other commands are still not found', async () => {
    const demo = await wire();
    await demo.ask({ type: 'terminal_attach', terminal: 't-1' });
    const before = demo.output().length;
    const opened = await demo.ask({ type: 'terminal_open', cwd: '/home/me/shop', rows: 24, cols: 80 });
    expect(opened.terminal).toBe('t-2');
    await demo.send({ type: 'terminal_input', terminal: 't-2', data: btoa('git status\r') });
    await demo.send({ type: 'terminal_input', terminal: 't-2', data: btoa('rustc\r') });
    const typed = demo.output().slice(before);
    expect(typed).toContain('On branch feature/one-page-checkout');
    expect(typed).toContain('bash: rustc: command not found');
    demo.close();
  });
});
