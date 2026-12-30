import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { ProfilesEditor } from '../../profiles/ProfilesEditor';
import type { FakeDesktop } from '../../relay/fakeControls';
import type { Clock } from '../../relay/clock';
import type { RelayMessage } from '../../relay/protocol';
import { fakeRelay, pump } from '../relayHarness';

export type Rec = Record<string, unknown>;
export type Sent = { method: string; params: Rec };

export const FOLDER = '/home/me/shop';

export interface DesktopOptions {
  prepare?(fake: FakeDesktop): void;
  clock?: Clock;
  holding?(request: Sent): boolean;
}

export interface EditorOptions extends DesktopOptions {
  selected?: string;
}

export async function openDesktop(options: DesktopOptions = {}) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: FOLDER, state: 'idle' }] });
  await pump();
  const fake = relay.host.desktop;
  options.prepare?.(fake);
  const link = new DesktopLink(relay.client, 's1', options.clock ? { clock: options.clock } : undefined);
  const parse = (message: RelayMessage): Sent => {
    const { method, params } = JSON.parse(String(message.payload)) as Sent;
    return { method, params };
  };
  const requests = () => relay.sent('desktop').map(parse);
  const writes = () => requests().filter((r) => !r.method.startsWith('get_') && r.method !== 'list_agent_definitions');
  const readsOf = (store: string) => requests().filter((r) => r.method === 'get_config' && r.params.store === store).length;

  const held: { request: Sent; run(): void }[] = [];
  let holds: ((request: Sent) => boolean) | null = options.holding ?? null;
  const host = relay.host as unknown as { desktopRequest(conn: unknown, message: RelayMessage): void };
  const serve = host.desktopRequest.bind(relay.host);
  host.desktopRequest = (conn, message) => {
    if (holds?.(parse(message))) held.push({ request: parse(message), run: () => serve(conn, message) });
    else serve(conn, message);
  };
  const hold = (match: (request: Sent) => boolean) => {
    holds = match;
  };
  const release = async (only?: (request: Sent) => boolean) => {
    const keep = holds;
    holds = only ? (request) => !only(request) && !!keep?.(request) : null;
    const going = held.splice(0);
    held.push(...going.filter(({ request }) => only && !only(request)));
    await act(async () => going.filter(({ request }) => !only || only(request)).forEach(({ run: go }) => go()));
    await pump();
  };

  return { relay, fake, link, requests, writes, readsOf, hold, release };
}

export async function openEditor(options: EditorOptions = {}) {
  const desktop = await openDesktop(options);
  const { link, requests } = desktop;
  const view = await render(<ProfilesEditor link={link} machine="Workstation" session folder={FOLDER} />);
  await pump();
  if (options.selected) await press(new RegExp(`^${options.selected}(,|$)`));
  const loaded = requests().length;
  const since = () => requests().slice(loaded).map((r) => (r.method === 'get_config' ? `get_config ${String(r.params.store)}` : r.method === 'set_config' ? `set_config ${String(r.params.store)}` : r.method));
  return { ...desktop, view, since };
}

export type Editor = Awaited<ReturnType<typeof openEditor>>;

export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const isOff = (name: string | RegExp) => button(name).props.accessibilityState?.disabled === true;

export const press = async (name: string | RegExp) => {
  await act(async () => fireEvent.press(button(name)));
  await pump();
};

export const pressAtOnce = async (...names: (string | RegExp)[]) => {
  const found = names.map(button);
  await act(async () => found.forEach((element) => fireEvent.press(element)));
  await pump();
};

export const pressIn = async (sheet: string, name: string, times = 1) => {
  const found = within(screen.getByLabelText(`${sheet} sheet`)).getByRole('button', { name });
  await act(async () => {
    for (let i = 0; i < times; i++) fireEvent.press(found);
  });
  await pump();
};

export const typeIn = async (label: string, text: string) => {
  await act(async () => fireEvent.changeText(screen.getByLabelText(label), text));
};

export const editEffort = async (from: string, to: string) => {
  await press(`Effort for orchestrator: ${from}`);
  await pressIn('Effort for orchestrator', to);
};

export const exportOf = (name: string, config: Rec) => JSON.stringify({ kind: 'gentle-pi.agent_model_profile', version: 1, name, config });

export const NIGHT = { orchestrator: { model: 'openai/gpt-5', thinking: 'low' } };

export interface Operation {
  name: string;
  button: string;
  store: 'profiles' | 'pins' | null;
  finish?(): Promise<void>;
}

export const OPERATIONS: readonly Operation[] = [
  {
    name: 'New',
    button: 'New profile',
    store: 'profiles',
    finish: async () => {
      await typeIn('New empty profile', 'night');
      await pressIn('New profile', 'OK');
    },
  },
  {
    name: 'Duplicate',
    button: 'Duplicate',
    store: 'profiles',
    finish: async () => {
      await typeIn('Duplicate as (empty = fast-copy)', 'faster');
      await pressIn('Duplicate', 'OK');
    },
  },
  {
    name: 'Rename',
    button: 'Rename',
    store: 'profiles',
    finish: async () => {
      await typeIn('Rename "fast" to', 'faster');
      await pressIn('Rename', 'OK');
    },
  },
  { name: 'Delete', button: 'Delete', store: 'profiles', finish: () => pressIn('Delete profile?', 'Delete') },
  {
    name: 'Import',
    button: 'Import a profile…',
    store: 'profiles',
    finish: async () => {
      await typeIn('Profile export (JSON)', exportOf('night', NIGHT));
      await pressIn('Import a profile…', 'Import');
      await pressIn('Import profile?', 'Import');
    },
  },
  { name: 'Use in this repo', button: 'Use in this repo (this clone only)', store: 'pins' },
  {
    name: 'Publish to repo',
    button: 'Publish to repo (committed file)',
    store: 'pins',
    finish: () => pressIn('Publish "fast" to repo?', 'Publish to repo (committed file)'),
  },
  { name: 'Make default', button: 'Make default', store: null },
  { name: 'Use in this session', button: 'Use in this session', store: null },
  {
    name: 'Clear session binding',
    button: 'Clear session binding',
    store: null,
    finish: () => pressIn('Clear session binding?', 'Clear session binding'),
  },
];

export const operation = (name: string): Operation => OPERATIONS.find((o) => o.name === name)!;

export const run = async (op: Operation) => {
  await press(op.button);
  await op.finish?.();
};

export const runWhile = async (first: string, op: Operation) => {
  await pressAtOnce(first, op.button);
  await op.finish?.();
};
