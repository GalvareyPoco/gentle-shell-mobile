import { act, renderHook } from '@testing-library/react-native';

import { BrowserStore } from '../../browser/store';
import type { MachineView } from '../../machines/fleet';
import { MemoryStorage } from '../../machines/store';
import type { RelayMessage } from '../../relay/protocol';
import { useBrowserCard, type BrowserCardInput } from '../browserCard';
import type { MessageSource } from '../hosts';

function fakeSource() {
  const listeners = new Map<string, Set<(m: RelayMessage) => void>>();
  const source: MessageSource = {
    client: (machineId) =>
      machineId === 'absent'
        ? undefined
        : {
            subscribe(listener) {
              const set = listeners.get(machineId) ?? new Set();
              listeners.set(machineId, set);
              set.add(listener);
              return () => void set.delete(listener);
            },
          },
  };
  return {
    source,
    listening: (machineId: string) => listeners.get(machineId)?.size ?? 0,
    deliver: (machineId: string, message: RelayMessage) => listeners.get(machineId)?.forEach((l) => l(message)),
  };
}

const view = (id: string, name: string, sessions: { id: string; title: string }[] = []) =>
  ({ machine: { id, name, host: `${id}.tail` }, state: 'connected', sessions }) as unknown as MachineView;

const MACHINES = [view('box', 'Workstation', [{ id: 's1', title: '  Fix the form ' }]), view('lab', 'Lab')];

/** A shell tool's output with a dev server's loopback address. */
const devServer = (session: string): RelayMessage => ({
  type: 'event',
  session,
  record: { type: 'tool_execution_end', toolName: 'bash', result: { content: [{ type: 'text', text: 'ready on http://localhost:5173/' }] } },
});

async function mount(input: Partial<BrowserCardInput> & { source: MessageSource }) {
  const store = new BrowserStore(new MemoryStorage());
  const props: BrowserCardInput = { store, machines: MACHINES, connected: 'box,lab', window: { width: 412, height: 900 }, beside: 0, ...input };
  const hook = await renderHook((p: BrowserCardInput) => useBrowserCard(p), { initialProps: props });
  return { store, props, ...hook };
}

describe('useBrowserCard', () => {
  it('keeps a page an agent opens in the tray, under its session’s title, else its machine’s name', async () => {
    const hosts = fakeSource();
    const { result, unmount } = await mount({ source: hosts.source });
    await act(async () => hosts.deliver('box', devServer('s1')));
    await act(async () => hosts.deliver('lab', devServer('unknown')));
    expect(result.current.pages.pages.map((p) => [p.url, p.machineId, p.source, p.agent])).toEqual([
      ['http://localhost:5173/', 'box', 'Fix the form', true],
      ['http://localhost:5173/', 'lab', 'Lab', true],
    ]);
    // Waiting in the tray: no card.
    expect(result.current.page).toBeNull();
    expect(result.current.floating).toBeNull();
    await unmount();
    expect(hosts.listening('box')).toBe(0);
  });

  it('hears only events, and only from the connected machines with a client', async () => {
    const hosts = fakeSource();
    const { result, rerender, props } = await mount({ source: hosts.source, connected: 'box,absent' });
    expect(hosts.listening('box')).toBe(1);
    expect(hosts.listening('lab')).toBe(0);
    await act(async () => hosts.deliver('box', { ...devServer('s1'), type: 'snapshot' }));
    expect(result.current.pages.pages).toEqual([]);
    await rerender({ ...props, connected: '' });
    expect(hosts.listening('box')).toBe(0);
  });

  it('a shown page’s card: a phone’s sheet floats over the conversation, with its machine', async () => {
    const hosts = fakeSource();
    const { result, store } = await mount({ source: hosts.source });
    await act(async () => hosts.deliver('box', devServer('s1')));
    const id = result.current.pages.pages[0].id;
    await act(async () => void store.show(id));
    expect(result.current.page?.id).toBe(id);
    expect(result.current.placement).toEqual({ kind: 'sheet' });
    expect(result.current.floating).toBe(id);
    expect(result.current.machine).toEqual({ name: 'Workstation', host: 'box.tail' });
  });

  it('on a wide window it floats, or docks in the right column (not floating: Back passes it by); a blank page has no machine', async () => {
    const hosts = fakeSource();
    const { result, store, rerender, props } = await mount({ source: hosts.source, window: { width: 1200, height: 800 }, beside: 300 });
    await act(async () => void store.newPage());
    expect(result.current.placement.kind).toBe('floating');
    expect(result.current.floating).toBe(result.current.page!.id);
    expect(result.current.machine).toBeNull();
    await act(async () => store.setDocked(true));
    expect(result.current.placement).toEqual({ kind: 'docked', width: 480 });
    expect(result.current.floating).toBeNull();
    // The docked sidebars leave too little room: it floats again.
    await rerender({ ...props, beside: 600 });
    expect(result.current.placement.kind).toBe('floating');
  });
});
