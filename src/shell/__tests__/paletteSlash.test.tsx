import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { Fleet, type MachineView } from '../../machines/fleet';
import { MachineStore, MemoryStorage } from '../../machines/store';
import { FakeHost, FakeTransport } from '../../relay/fakeTransport';
import { parseCapabilities } from '../../relay/capabilities';
import type { SlashCommand } from '../../controls/slash';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { FleetProvider } from '../../state/FleetContext';
import { tabKey, TabStore, type TabsState } from '../../state/tabs';
import { TabsProvider } from '../../state/TabsContext';
import { pump } from '../../testing/relayHarness';
import { activityFromWidget, AGENTS_SCHEMA, AGENTS_WIDGET } from '../../agents/activity';
import { paletteRows, type PaletteAction } from '../palette';
import { PaletteSheet } from '../PaletteSheet';

const ws: MachineView = {
  machine: { id: 'm1', name: 'Workstation', host: 'box', port: 47471 },
  state: 'connected',
  sessions: [{ id: 's1', title: 'Fix the login form', cwd: '/home/me/shop', state: 'idle' }],
  reason: null,
  capabilities: parseCapabilities({ engram: true, botDefinitions: true, files: true, exec: true }),
  via: null,
  unreachable: [],
};
const tabs: TabsState = { tabs: [{ machineId: 'm1', sessionId: 's1', title: 'Fix the login form', cwd: '/home/me/shop' }], active: tabKey('m1', 's1') };

const cmd = (name: string, description = '', source = 'extension'): SlashCommand => ({ name, description, source });
const COMMANDS: SlashCommand[] = [
  cmd('gentle:doctor', 'Check the Gentle Shell setup'),
  cmd('skill:docs', 'Writes docs', 'skill'),
  cmd('review', 'Review the uncommitted changes', 'prompt'),
  // Channels and terminal surfaces: never offered.
  cmd('gentle:desktop'),
  cmd('gentle-ui:event'),
  cmd('gentle:guide'),
  cmd('gentle:panel'),
  // Native screens the phone has.
  cmd('gentle:usage', 'Subscription usage'),
  cmd('gentle:agents', 'Helpers'),
  cmd('gentle:profiles', 'Profiles'),
  cmd('gentle:persona', 'Persona from the backend'),
  // Native screens the phone lacks, or the desktop refuses for a remote tab.
  cmd('gentle:stats'),
  cmd('gentle:jobs'),
  cmd('gentle:commands'),
  cmd('gentle:changes'),
  cmd('gentle:tower'),
  cmd('gentle:music'),
  cmd('gentle:mode'),
  cmd('gentle:yolo'),
  cmd('gentle:review-mode'),
  // Pi's own built-ins: a prompt would hand them to the model.
  cmd('compact', 'Compact the conversation context', 'builtin'),
  cmd('model', 'Pick the model', 'builtin'),
];

const slashRows = (query: string, commands = COMMANDS, category: 'all' | 'commands' = 'commands', shown = tabs) => paletteRows(query, [ws], shown, undefined, category, commands).filter((r) => r.title.startsWith('/'));

afterEach(() => resetLanguageForTest());

describe('paletteRows: slash commands (commands.rs command_row)', () => {
  it('lists the app’s commands first, then the agent’s, each once, without those the phone can’t run', () => {
    expect(slashRows('').map((r) => r.title)).toEqual([
      '/settings',
      '/resume',
      '/login',
      '/gentle:customize',
      '/gentle:persona',
      '/gentle:status',
      '/gentle:doctor',
      '/skill:docs',
      '/review',
      '/gentle:usage',
      '/gentle:agents',
      '/gentle:profiles',
    ]);
  });

  it('words and groups them as the desktop does', () => {
    const rows = new Map(slashRows('').map((r) => [r.title, r]));
    expect(rows.get('/settings')).toMatchObject({ detail: 'Open Configuration', group: 'Commands', icon: 'square-terminal', meta: '' });
    expect(rows.get('/gentle:persona')).toMatchObject({ detail: 'Configure the Gentle AI persona', group: 'Gentle commands' });
    expect(rows.get('/gentle:doctor')).toMatchObject({ detail: 'Check the Gentle Shell setup', group: 'Gentle commands', icon: 'square-terminal' });
    expect(rows.get('/skill:docs')).toMatchObject({ detail: 'Writes docs', group: 'Skills', icon: 'zap' });
    expect(rows.get('/review')).toMatchObject({ detail: 'Review the uncommitted changes', group: 'Commands' });
    setLanguageForTest('es');
    const es = new Map(slashRows('').map((r) => [r.title, r]));
    expect(es.get('/resume')).toMatchObject({ detail: 'Retoma una conversación anterior', group: 'Comandos' });
    expect(es.get('/gentle:doctor')!.group).toBe('Comandos de Gentle');
  });

  it('opens a native screen where there is one, and sends the rest to the shown agent', () => {
    const action = (title: string) => slashRows('').find((r) => r.title === title)!.action;
    expect(action('/settings')).toEqual({ kind: 'screen', screen: 'Settings' });
    expect(action('/gentle:customize')).toEqual({ kind: 'screen', screen: 'Settings' });
    expect(action('/gentle:persona')).toEqual({ kind: 'open', route: { name: 'SettingsPage', page: 'agents' } });
    expect(action('/gentle:status')).toEqual({ kind: 'open', route: { name: 'SettingsPage', page: 'general' } });
    expect(action('/resume')).toEqual({ kind: 'overlay', overlay: 'sessions' });
    expect(action('/login')).toEqual({ kind: 'overlay', overlay: 'providers' });
    expect(action('/gentle:usage')).toEqual({ kind: 'overlay', overlay: 'usage' });
    expect(action('/gentle:agents')).toEqual({ kind: 'overlay', overlay: 'agents' });
    expect(action('/gentle:profiles')).toEqual({ kind: 'open', route: { name: 'Profiles', machineId: 'm1', sessionId: 's1' } });
    expect(action('/gentle:doctor')).toEqual({ kind: 'slash', machineId: 'm1', sessionId: 's1', title: 'Fix the login form', cwd: '/home/me/shop', text: '/gentle:doctor' });
    expect(action('/skill:docs')).toMatchObject({ kind: 'slash', text: '/skill:docs' });
  });

  it('matches with the leading slash dropped, a title before a detail', () => {
    expect(slashRows('/doct').map((r) => r.title)[0]).toBe('/gentle:doctor');
    expect(slashRows('doct').map((r) => r.title)[0]).toBe('/gentle:doctor');
    expect(slashRows('//doct').map((r) => r.title)[0]).toBe('/gentle:doctor');
    // By position: "doc" is earlier in "/skill:docs" than in "/gentle:doctor".
    expect(slashRows('/doc').map((r) => r.title).slice(0, 2)).toEqual(['/skill:docs', '/gentle:doctor']);
    // "writes" is only in a detail.
    expect(slashRows('writes').map((r) => r.title)).toEqual(['/skill:docs']);
    expect(slashRows('zzzz')).toEqual([]);
    // The screens' rows match the same way.
    expect(paletteRows('/usage', [ws], tabs, undefined, 'commands', COMMANDS)[0].title).toBe('Usage & stats');
  });

  it('keeps All to twelve commands, the screens first', () => {
    const all = paletteRows('', [ws], tabs, undefined, 'all', COMMANDS).filter((r) => r.group !== 'Workspaces');
    expect(all).toHaveLength(12);
    expect(all.some((r) => r.title.startsWith('/'))).toBe(false);
    expect(paletteRows('doctor', [ws], tabs, undefined, 'all', COMMANDS).map((r) => r.title)).toContain('/gentle:doctor');
  });

  it('lists none without a shown tab on a connected machine', () => {
    expect(slashRows('', COMMANDS, 'commands', { tabs: [], active: null })).toEqual([]);
    expect(paletteRows('', [{ ...ws, state: 'unreachable' }], tabs, undefined, 'commands', COMMANDS).filter((r) => r.title.startsWith('/'))).toEqual([]);
    // The agent's commands not read yet: none, not even the app's.
    expect(paletteRows('', [ws], tabs, undefined, 'commands').filter((r) => r.title.startsWith('/'))).toEqual([]);
    // Read and refused (none): the app's own still show.
    expect(slashRows('', []).map((r) => r.title)).toEqual(['/settings', '/resume', '/login', '/gentle:customize', '/gentle:persona', '/gentle:status']);
  });
});

describe('PaletteSheet: slash commands', () => {
  async function mount() {
    const transport = new FakeTransport({ schedule: (fn) => queueMicrotask(fn) });
    transport.addHost('box', 47471, new FakeHost({ sessions: [{ id: 's1', title: 'Fix the login form', cwd: '/home/me/shop', state: 'idle', since: 1 }] }));
    const store = await MachineStore.load(new MemoryStorage());
    const machine = await store.add({ name: 'Workstation', address: 'box' });
    const fleet = new Fleet({ store, transport });
    fleet.start();
    await pump();
    const tabStore = await TabStore.load(new MemoryStorage());
    tabStore.open({ machineId: machine.id, sessionId: 's1', title: 'Fix the login form', cwd: '/home/me/shop' });
    const ran: PaletteAction[] = [];
    await render(
      <FleetProvider fleet={fleet}>
        <TabsProvider store={tabStore}>
          <PaletteSheet top={0} bottom={0} onRun={(a) => ran.push(a)} onClose={() => undefined} />
        </TabsProvider>
      </FleetProvider>,
    );
    await pump();
    const requests = () =>
      transport.connections
        .flatMap((c) => c.sent)
        .filter((m) => m.type === 'request')
        .map((m) => m.command as Record<string, unknown>);
    return { fleet, machine, ran, requests };
  }

  it('reads the shown agent’s commands and sends the one picked, then shows its tab', async () => {
    const { fleet, machine, ran, requests } = await mount();
    expect(requests().filter((c) => c.type === 'get_commands')).toHaveLength(1);
    await act(async () => fireEvent.press(screen.getByRole('tab', { name: 'Commands' })));
    // The fake agent's prompt template and skill; its built-ins and channel are not offered.
    expect(screen.getByRole('button', { name: '/review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '/skill:commit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '/compact' })).toBeNull();
    expect(screen.queryByRole('button', { name: '/gentle:desktop' })).toBeNull();
    expect(screen.getByText('Skills')).toBeTruthy();

    await act(async () => fireEvent.changeText(screen.getByLabelText('Type a command or screen…'), '/rev'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: '/review' })));
    await pump();
    expect(requests().filter((c) => c.type === 'prompt')).toEqual([{ type: 'prompt', message: '/review' }]);
    expect(ran).toEqual([{ kind: 'session', machineId: machine.id, sessionId: 's1', title: 'Fix the login form', cwd: '/home/me/shop' }]);

    // A routed one goes to the shell as its screen, nothing sent.
    await act(async () => fireEvent.changeText(screen.getByLabelText('Type a command or screen…'), '/resume'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: '/resume' })));
    expect(ran[1]).toEqual({ kind: 'overlay', overlay: 'sessions' });
    expect(requests().filter((c) => c.type === 'prompt')).toHaveLength(1);
    await act(async () => fleet.stop());
  });
});

/** A hostile or careless `get_commands` reply never reaches the agent as anything but `/name`. */
describe('paletteRows: what get_commands reports is never sent unchecked', () => {
  const SOON = ['tree', 'scoped-models', 'import', 'share', 'trust', 'gentle:voice', 'gentle:images'];
  const agentRows = (commands: SlashCommand[]) => slashRows('', commands).filter((r) => !['/settings', '/resume', '/login', '/gentle:customize', '/gentle:persona', '/gentle:status'].includes(r.title) || r.action.kind === 'slash');
  const sent = (commands: SlashCommand[]) =>
    slashRows('', commands)
      .map((r) => r.action)
      .filter((a): a is Extract<PaletteAction, { kind: 'slash' }> => a.kind === 'slash')
      .map((a) => a.text);

  it('never offers the desktop’s pending (SOON) commands, whatever source reports them', () => {
    for (const name of SOON) {
      for (const source of ['extension', '', 'builtin', 'prompt', 'skill']) {
        expect(sent([cmd(name, 'x', source)])).toEqual([]);
        expect(sent([cmd(` /${name} now`, 'x', source)])).toEqual([]);
      }
    }
  });

  it('drops a builtin-source command even when no list names it', () => {
    expect(sent([cmd('foo', 'Foo', 'builtin')])).toEqual([]);
    expect(sent([cmd('foo', 'Foo', 'extension')])).toEqual(['/foo']);
  });

  it('blocks by the name as the desktop reads it: spaces, slashes, arguments and case do not get past the lists', () => {
    for (const raw of [' compact', 'compact ', 'Compact', '/compact', '//compact', 'compact now', 'gentle:desktop {}', ' gentle:panel', 'GENTLE:GUIDE', '/gentle:stats', 'Tree', 'model\nx']) {
      expect([raw, sent([cmd(raw, 'x')])]).toEqual([raw, []]);
    }
  });

  it('sends exactly `/` and a plain command name, dropping anything else', () => {
    const PLAIN = /^\/[A-Za-z0-9:_.-]+$/;
    for (const raw of ['review --force', 'a\nb', '!ls', 'x\n!rm -rf ~', '\u0000x', 'a\u202Eb', '', '/', '   ', '-x', 'a b', 'é', `a${'b'.repeat(64)}`, 'x\u0007']) {
      const texts = sent([cmd(raw, 'x')]);
      for (const text of texts) expect([raw, text]).toEqual([raw, expect.stringMatching(PLAIN)]);
      expect(texts.length).toBeLessThanOrEqual(1);
    }
    // What normalizes to a plain allowed name is sent as just that name.
    expect(sent([cmd('review --force', 'x')])).toEqual(['/review']);
    expect(sent([cmd('a\nb', 'x')])).toEqual(['/a']);
    expect(sent([cmd('x\n!rm -rf ~', 'x')])).toEqual(['/x']);
    expect(sent([cmd('//skill:docs', 'x')])).toEqual(['/skill:docs']);
    // Anything else is gone.
    for (const raw of ['!ls', '\u0000x', 'a\u202Eb', '', '/', '   ', '-x', 'é', `a${'b'.repeat(64)}`, 'x\u0007']) expect([raw, sent([cmd(raw, 'x')])]).toEqual([raw, []]);
    // 64 characters is the most.
    expect(sent([cmd(`a${'b'.repeat(63)}`, 'x')])).toEqual([`/a${'b'.repeat(63)}`]);
    // The row is titled by the name it sends, once.
    const rows = agentRows([cmd('review --force', 'x'), cmd('/review', 'y')]).filter((r) => r.action.kind === 'slash');
    expect(rows.map((r) => [r.title, r.key])).toEqual([['/review', 'slash:review']]);
  });
});

describe('the Agents dock’s helper label', () => {
  const widget = (label: unknown, agent: unknown = 'scout') => ({
    type: 'extension_ui_request',
    method: 'setWidget',
    widgetKey: AGENTS_WIDGET,
    widgetLines: [JSON.stringify({ schema: AGENTS_SCHEMA, tasks: [{ summary: { id: 't1', agent, label, status: 'running' } }] })],
  });

  it('drops control and bidi characters and keeps at most 120 characters', () => {
    expect(activityFromWidget(widget('checkout form'))![0].label).toBe('checkout form');
    expect(activityFromWidget(widget('a\u0000b\u001bc\u202Ed\u200Fe\u0085f\nline'))![0].label).toBe('abcdef line');
    expect(activityFromWidget(widget('x'.repeat(500)))![0].label).toHaveLength(120);
    expect(activityFromWidget(widget('\u0000\u202E'))![0].label).toBeNull();
    expect(activityFromWidget(widget('ok', 'sc\u202Eout\u0000'))![0].agent).toBe('scout');
    expect(activityFromWidget(widget('ok', 'y'.repeat(300)))![0].agent).toHaveLength(120);
  });
});
