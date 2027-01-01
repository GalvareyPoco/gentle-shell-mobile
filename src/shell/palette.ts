import { commandName, type SlashCommand } from '../controls/slash';
import { rankFiles } from '../files/walk';
import { t, type TextKey } from '../i18n';
import type { Branch } from '../git/parse';
import type { MachineView } from '../machines/fleet';
import { shownCategories } from '../screens/settingsPages';
import { keyOf, type TabsState } from '../state/tabs';
import type { Remembered } from '../state/workspaces';
import type { ScreenRoute } from './routes';
import { CONNECTION_WORDS, folderName, normalizeFolder, sidebarWorkspaces, type WorkspaceData } from './sidebar';
import { workWord, type WorkState } from '../ui/states';

export function fuzzyScore(query: string, text: string): number | null {
  if (!query) return 0;
  const lower = text.toLowerCase();
  const at = lower.indexOf(query);
  if (at >= 0) return at;
  let from = 0;
  let last = 0;
  let gaps = 0;
  for (const q of query) {
    const i = lower.indexOf(q, from);
    if (i < 0) return null;
    gaps += i - last;
    last = i;
    from = i + 1;
  }
  return 100 + gaps;
}

export type PaletteScreen = 'Settings' | 'RemoteAccess' | 'ScanMachine' | 'About' | 'Memory' | 'Bots';

export type PaletteOverlay = 'agents' | 'sessions' | 'usage' | 'providers';

export type PalettePanel = 'files' | 'changes' | 'branches' | 'memory';

export type PaletteCategory = 'all' | 'commands' | 'workspaces' | 'tabs' | 'files' | 'branches';

const category = (value: PaletteCategory) => ({
  value,
  get label() {
    return t(`palette.category.${value}` as TextKey);
  },
  get placeholder() {
    return t(`palette.placeholder.${value}` as TextKey);
  },
});

export const PALETTE_CATEGORIES: readonly { value: PaletteCategory; readonly label: string; readonly placeholder: string }[] = (['all', 'commands', 'workspaces', 'tabs', 'files', 'branches'] as const).map(category);

export type PaletteAction =
  | { kind: 'session'; machineId: string; sessionId: string; title: string; cwd?: string }
  | { kind: 'machine'; machineId: string }
  | { kind: 'newSession'; machineId: string; cwd?: string }
  | { kind: 'newSessionIn'; machineId: string; cwd: string }
  | { kind: 'screen'; screen: PaletteScreen; machineId?: string }
  | { kind: 'overlay'; overlay: PaletteOverlay }
  | { kind: 'panel'; panel: PalettePanel }
  | { kind: 'open'; route: ScreenRoute }
  | { kind: 'newPage' }
  | { kind: 'center' }
  | { kind: 'closeWorkspace'; tabs: string[] }
  | { kind: 'reload'; machineId: string; sessionId: string; title: string; cwd?: string }
  | { kind: 'slash'; machineId: string; sessionId: string; title: string; cwd?: string; text: string };

export interface PaletteFolder {
  machineId: string;
  root: string;
  files?: readonly string[];
  branches?: readonly Branch[];
}

export type PaletteIcon =
  | 'message-square'
  | 'server'
  | 'plus'
  | 'folder-clock'
  | 'settings'
  | 'gauge'
  | 'globe'
  | 'info'
  | 'brain'
  | 'bot'
  | 'server-plus'
  | 'sparkles'
  | 'shield-check'
  | 'file'
  | 'files'
  | 'git-branch'
  | 'check'
  | 'layers'
  | 'users'
  | 'history'
  | 'scan-qr-code'
  | 'key-round'
  | 'zap'
  | 'square-terminal'
  | 'radar';

export interface PaletteRow {
  key: string;
  icon: PaletteIcon;
  title: string;
  meta: string;
  detail: string;
  group: string;
  action: PaletteAction;
  current: boolean;
  disabled?: boolean;
  workspace?: { key: string; name: string; tabs: string[] };
}

const GROUP_KEYS = {
  workspaces: 'palette.group.workspaces',
  tabs: 'palette.group.tabs',
  machines: 'palette.group.machines',
  folders: 'palette.group.recent_folders',
  commands: 'palette.group.commands',
  files: 'palette.group.files',
  branches: 'palette.group.branches',
  skills: 'palette.group.skills',
  gentleCommands: 'palette.group.gentle_commands',
} as const satisfies Record<string, TextKey>;

export const GROUPS: Readonly<Record<keyof typeof GROUP_KEYS, string>> = Object.defineProperties(
  {} as Record<keyof typeof GROUP_KEYS, string>,
  Object.fromEntries(Object.entries(GROUP_KEYS).map(([group, key]) => [group, { enumerable: true, get: () => t(key) }])),
);

export const GENTLE_GROUP = 'Gentle Shell';

const PAGE_ICONS: Record<string, PaletteIcon> = { general: 'settings', appearance: 'sparkles', agents: 'shield-check' };

const STATUS: Record<string, WorkState> = { working: 'working', waiting: 'needs', error: 'failed' };

const statusWord = (state: string): string => (state === 'idle' ? t('bots.state.idle') : STATUS[state] ? workWord(t, STATUS[state]) : '');

export function paletteRows(
  query: string,
  machines: readonly MachineView[],
  tabs: TabsState,
  folder?: PaletteFolder,
  category: PaletteCategory = 'all',
  commands?: readonly SlashCommand[],
  names?: Readonly<Record<string, string>>,
  remembered?: Remembered,
): PaletteRow[] {
  const needle = query.trim().toLowerCase();
  const typed = needle.length > 0;
  const all = category === 'all';
  const rows: PaletteRow[] = [];
  if (category === 'workspaces') rows.push(...startRows(needle, machines));
  if (all || category === 'workspaces') rows.push(...workspaceRows(needle, machines, tabs, all, names, remembered));
  if (all && typed) rows.push(...machineRows(needle, machines));
  if (category === 'workspaces') rows.push(...folderRows(needle, machines));
  if (all || category === 'commands') rows.push(...commandRows(needle.replace(/^\/+/, ''), machines, tabs, commands).slice(0, all ? 12 : 80));
  if (category === 'tabs') rows.push(...tabRows(needle, machines, tabs));
  if (folder && (category === 'files' || (all && typed))) rows.push(...fileRows(needle, folder, all ? 8 : 60));
  if (folder && (category === 'branches' || (all && typed))) rows.push(...branchRows(needle, folder, all ? 5 : 60));
  return rows;
}

function startRows(needle: string, machines: readonly MachineView[]): PaletteRow[] {
  if (!machines.length) return [addMachineRow(GROUPS.machines)];
  return machines
    .filter((view) => fuzzyScore(needle, view.machine.name) !== null)
    .map((view) => {
      const connected = view.state === 'connected';
      return {
        key: `start:${view.machine.id}`,
        icon: 'server',
        title: view.machine.name,
        meta: connected ? '' : CONNECTION_WORDS[view.state],
        detail: connected ? t('workspace.machines.agent_folder') : '',
        group: GROUPS.machines,
        action: { kind: 'newSession', machineId: view.machine.id },
        current: false,
        ...(connected ? {} : { disabled: true }),
      };
    });
}

function addMachineRow(group: string): PaletteRow {
  return { ...command('add-machine', 'server-plus', t('workspace.machines.add'), t('palette.commands.add_machine_why'), { kind: 'screen', screen: 'RemoteAccess' }), group };
}

function workspaceRows(needle: string, machines: readonly MachineView[], tabs: TabsState, all: boolean, names?: Readonly<Record<string, string>>, remembered?: Remembered): PaletteRow[] {
  const scored = sidebarWorkspaces(machines, tabs, names, remembered)
    .workspaces.map((w) => [fuzzyScore(needle, w.name), w] as const)
    .filter((x): x is readonly [number, WorkspaceData] => x[0] !== null)
    .sort((a, b) => a[0] - b[0]);
  return scored.slice(0, all ? 6 : undefined).flatMap(([, w]) => {
    const open = w.rows.filter((r) => r.tab);
    const target = open.find((r) => r.active) ?? open[0] ?? w.rows[0];
    const count = open.length;
    const action: PaletteAction = target
      ? { kind: 'session', machineId: target.machineId, sessionId: target.session.id, title: target.session.title.trim() || t('native.session.untitled'), cwd: target.session.cwd }
      : { kind: 'newSession', machineId: w.machineId, cwd: w.root };
    return [
      {
        key: `workspace:${w.key}`,
        icon: w.active ? 'check' : 'layers',
        title: w.name,
        meta: `${count} ${t(count === 1 ? 'palette.workspaces.tab' : 'palette.workspaces.tabs')}${w.active ? ` · ${t('palette.workspaces.current')}` : ''}`,
        detail: '',
        group: GROUPS.workspaces,
        action,
        current: w.active,
        workspace: { key: w.key, name: w.name, tabs: open.map((r) => r.key) },
      } satisfies PaletteRow,
    ];
  });
}

function tabRows(needle: string, machines: readonly MachineView[], tabs: TabsState): PaletteRow[] {
  const scored: [number, PaletteRow][] = [];
  for (const tab of tabs.tabs) {
    const view = machines.find((m) => m.machine.id === tab.machineId);
    if (view?.state !== 'connected') continue;
    const entry = view.sessions.find((s) => s.id === tab.sessionId);
    const title = entry?.title.trim() || tab.title || t('native.session.untitled');
    const cwd = entry?.cwd ?? tab.cwd;
    const folder = cwd ? folderName(cwd) : '';
    const score = fuzzyScore(needle, title) ?? fuzzyScore(needle, `${folder} ${title}`);
    if (score === null) continue;
    const current = tabs.active === keyOf(tab);
    scored.push([
      score,
      {
        key: `tab:${keyOf(tab)}`,
        icon: 'message-square',
        title,
        meta: '',
        detail: [folder, view.machine.name].filter(Boolean).join(' · '),
        group: GROUPS.tabs,
        action: { kind: 'session', machineId: tab.machineId, sessionId: tab.sessionId, title, cwd },
        current,
      },
    ]);
  }
  return scored.sort((a, b) => a[0] - b[0]).map(([, row]) => row);
}

function machineRows(needle: string, machines: readonly MachineView[]): PaletteRow[] {
  const found = (text: string) => fuzzyScore(needle, text) !== null;
  const rows: PaletteRow[] = [];
  for (const view of machines) {
    const name = view.machine.name;
    const named = found(name);
    const sessions = view.sessions.filter((s) => named || found(s.title));
    if (!named && !sessions.length) continue;
    const connected = view.state === 'connected';
    const count = view.sessions.length;
    rows.push({
      key: `machine:${view.machine.id}`,
      icon: 'server',
      title: name,
      meta: connected ? `${count} ${t(count === 1 ? 'palette.machines.session_one' : 'palette.machines.session_other')}` : t('palette.machines.not_connected'),
      detail: '',
      group: GROUPS.machines,
      action: { kind: 'machine', machineId: view.machine.id },
      current: false,
    });
    for (const s of sessions) {
      const title = s.title.trim() || t('native.session.untitled');
      rows.push({
        key: `session:${view.machine.id}/${s.id}`,
        icon: 'message-square',
        title,
        meta: connected ? statusWord(s.state ?? '') : t('palette.machines.not_connected'),
        detail: t('palette.machines.on', name),
        group: GROUPS.machines,
        action: { kind: 'session', machineId: view.machine.id, sessionId: s.id, title, cwd: s.cwd },
        current: false,
      });
    }
    if (connected && named) {
      rows.push({
        key: `new:${view.machine.id}`,
        icon: 'plus',
        title: t('workspace.machines.new_session_on', name),
        meta: '',
        detail: '',
        group: GROUPS.machines,
        action: { kind: 'newSession', machineId: view.machine.id },
        current: false,
      });
    }
  }

  return rows;
}

function folderRows(needle: string, machines: readonly MachineView[]): PaletteRow[] {
  const found = (text: string) => fuzzyScore(needle, text) !== null;
  const rows: PaletteRow[] = [];
  const seen = new Set<string>();
  for (const view of machines) {
    if (view.state !== 'connected') continue;
    for (const s of view.sessions) {
      if (!s.cwd) continue;
      const folder = normalizeFolder(s.cwd);
      const key = `${view.machine.id}:${folder}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const name = folderName(folder);
      if (!found(name)) continue;
      const parent = folder.slice(0, folder.length - name.length);
      rows.push({
        key: `folder:${key}`,
        icon: 'folder-clock',
        title: name,
        meta: '',
        detail: `${parent} · ${t('palette.machines.on', view.machine.name)}`,
        group: GROUPS.folders,
        action: { kind: 'newSessionIn', machineId: view.machine.id, cwd: folder },
        current: false,
      });
    }
  }

  return rows;
}

function commandRows(needle: string, machines: readonly MachineView[], tabs: TabsState, slash: readonly SlashCommand[] | undefined): PaletteRow[] {
  const shown = tabs.tabs.find((tab) => keyOf(tab) === tabs.active);
  const shownView = shown ? machines.find((m) => m.machine.id === shown.machineId) : undefined;
  const live = shownView?.state === 'connected';
  const memory = (live && shownView?.capabilities.engram ? shownView : undefined) ?? machines.find((m) => m.state === 'connected' && m.capabilities.engram);
  const gentle = (key: string, icon: PaletteIcon, title: string, detail: string, action: PaletteAction): PaletteRow => ({ ...command(key, icon, title, detail, action), group: GENTLE_GROUP });
  const commands: PaletteRow[] = [
    ...(live ? [gentle('agents', 'users', t('palette.commands.agents'), t('palette.commands.agents_why'), { kind: 'overlay', overlay: 'agents' })] : []),
    ...(live && shown ? [gentle('profiles', 'layers', t('palette.commands.profiles'), t('palette.commands.profiles_why'), { kind: 'open', route: { name: 'Profiles', machineId: shown.machineId, sessionId: shown.sessionId } })] : []),
    ...(live ? [gentle('sessions', 'history', t('palette.commands.sessions'), t('palette.commands.sessions_why'), { kind: 'overlay', overlay: 'sessions' })] : []),
    ...(memory
      ? [gentle('memory', 'brain', t('palette.commands.memory'), t('palette.commands.memory_why'), live && memory === shownView ? { kind: 'panel', panel: 'memory' } : { kind: 'screen', screen: 'Memory', machineId: memory.machine.id })]
      : []),
    gentle('usage', 'gauge', t('palette.commands.usage'), t('palette.commands.usage_why'), { kind: 'overlay', overlay: 'usage' }),
    gentle('providers', 'key-round', t('palette.commands.providers'), t('palette.commands.providers_why'), { kind: 'overlay', overlay: 'providers' }),
    gentle('settings', 'settings', t('palette.commands.settings'), t('palette.commands.settings_why'), { kind: 'screen', screen: 'Settings' }),
    addMachineRow(GENTLE_GROUP),
    ...(live && shownView?.capabilities.files ? [gentle('files', 'files', t('palette.commands.files'), t('palette.commands.files_why'), { kind: 'panel', panel: 'files' })] : []),
    ...(live && shownView?.capabilities.exec ? [gentle('git-changes', 'git-branch', t('palette.commands.git_changes'), t('palette.commands.git_changes_why'), { kind: 'panel', panel: 'changes' })] : []),
    command('center', 'radar', t('command_center.name'), t('palette.commands.command_center_why'), { kind: 'center' }),
    command('open-page', 'globe', t('native.browser.open_page'), t('native.browser.open_page_why'), { kind: 'newPage' }),
    command('scan-machine', 'scan-qr-code', t('native.discovery.scan_qr'), t('native.palette.scan_qr_why'), { kind: 'screen', screen: 'ScanMachine' }),
    command('remote', 'globe', t('settings.nav.remote_access'), t('native.palette.remote_why'), { kind: 'screen', screen: 'RemoteAccess' }),
    command('about', 'info', t('settings.nav.about'), t('native.menu.about_why'), { kind: 'screen', screen: 'About' }),
    ...shownCategories()
      .filter((c) => PAGE_ICONS[c.id])
      .map((c) => command(`page:${c.id}`, PAGE_ICONS[c.id], c.label, `${t('palette.commands.settings')} › ${c.sections.join(', ')}`, { kind: 'open', route: { name: 'SettingsPage', page: c.id } })),
  ];
  for (const view of machines) {
    if (view.state !== 'connected') continue;
    const on = t('palette.machines.on', view.machine.name);
    if (view.capabilities.engram && view !== memory) commands.push(command(`memory:${view.machine.id}`, 'brain', t('palette.commands.memory'), on, { kind: 'screen', screen: 'Memory', machineId: view.machine.id }));
    if (view.capabilities.botDefinitions) commands.push(command(`bots:${view.machine.id}`, 'bot', t('bots.title'), on, { kind: 'screen', screen: 'Bots', machineId: view.machine.id }));
  }
  if (live && shown && slash) {
    const entry = shownView.sessions.find((s) => s.id === shown.sessionId);
    const title = entry?.title.trim() || shown.title || t('native.session.untitled');
    commands.push(...slashRows(slash, { machineId: shown.machineId, sessionId: shown.sessionId, title, cwd: entry?.cwd ?? shown.cwd }, shownView.capabilities.restartIfIdle));
  }
  const matched = commands
    .map((row, i) => {
      const title = fuzzyScore(needle, row.title);
      const detail = fuzzyScore(needle, row.detail);
      const score = title ?? (detail === null ? null : detail + 500);
      return score === null ? null : ([score, i, row] as const);
    })
    .filter((x): x is readonly [number, number, PaletteRow] => x !== null);
  if (needle) matched.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return matched.map(([, , row]) => row);
}

const RELOAD = 'reload';

const APP_COMMANDS: readonly (readonly [string, TextKey])[] = [
  ['settings', 'session.builtins.settings'],
  ['resume', 'session.builtins.resume'],
  ['login', 'session.builtins.login'],
  [RELOAD, 'session.builtins.reload'],
  ['gentle:customize', 'session.builtins.gentle_customize'],
  ['gentle:persona', 'session.builtins.gentle_persona'],
  ['gentle:status', 'session.builtins.gentle_status'],
];

const HIDDEN = new Set(['gentle:desktop', 'gentle-ui:event', 'gentle:guide', 'gentle:panel']);

const SOON = new Set(['tree', 'scoped-models', 'import', 'share', 'trust', 'gentle:voice', 'gentle:images']);

const NOT_HERE = new Set([
  'model', 'thinking', 'session', 'fork', 'hotkeys', 'changelog', 'bug', 'history', 'logout', 'new', 'clone',
  'compact', 'name', 'copy', 'export', 'web', 'ui-template',
  'gentle:stats', 'gentle:jobs', 'gentle:commands', 'gentle:changes', 'gentle:tower', 'gentle:music', 'gentle:mode', 'gentle:yolo', 'gentle:review-mode',
]);

interface ShownSession {
  machineId: string;
  sessionId: string;
  title: string;
  cwd?: string;
}

const place = ({ machineId, sessionId, title, cwd }: ShownSession) => ({ machineId, sessionId, title, ...(cwd ? { cwd } : {}) });

function routeOf(name: string, shown: ShownSession): PaletteAction | null {
  switch (name) {
    case RELOAD:
      return { kind: 'reload', ...place(shown) };
    case 'settings':
    case 'gentle:customize':
      return { kind: 'screen', screen: 'Settings' };
    case 'gentle:persona':
      return { kind: 'open', route: { name: 'SettingsPage', page: 'agents' } };
    case 'gentle:status':
      return { kind: 'open', route: { name: 'SettingsPage', page: 'general' } };
    case 'resume':
      return { kind: 'overlay', overlay: 'sessions' };
    case 'login':
      return { kind: 'overlay', overlay: 'providers' };
    case 'gentle:usage':
      return { kind: 'overlay', overlay: 'usage' };
    case 'gentle:agents':
      return { kind: 'overlay', overlay: 'agents' };
    case 'gentle:profiles':
      return { kind: 'open', route: { name: 'Profiles', machineId: shown.machineId, sessionId: shown.sessionId } };
    default:
      return null;
  }
}

function slashRows(commands: readonly SlashCommand[], shown: ShownSession, canReload: boolean): PaletteRow[] {
  const seen = new Set<string>();
  const rows: PaletteRow[] = [];
  const add = (raw: string, detail: string) => {
    const name = commandName(raw);
    if (name === null) return;
    const folded = name.toLowerCase();
    if (HIDDEN.has(folded) || NOT_HERE.has(folded) || SOON.has(folded) || seen.has(folded) || (folded === RELOAD && !canReload)) return;
    seen.add(folded);
    const skill = name.startsWith('skill:');
    rows.push({
      key: `slash:${name}`,
      icon: skill ? 'zap' : 'square-terminal',
      title: `/${name}`,
      meta: '',
      detail,
      group: skill ? GROUPS.skills : name.startsWith('gentle:') ? GROUPS.gentleCommands : GROUPS.commands,
      action: routeOf(name, shown) ?? { kind: 'slash', ...place(shown), text: `/${name}` },
      current: false,
    });
  };
  for (const [name, key] of APP_COMMANDS) add(name, t(key));
  for (const c of commands) if (c.source !== 'builtin') add(c.name, c.description);
  return rows;
}

function fileRows(needle: string, folder: PaletteFolder, limit: number): PaletteRow[] {
  const rows: PaletteRow[] = [];
  {
    const root = normalizeFolder(folder.root);
    const files = needle ? rankFiles(folder.files ?? [], needle, limit) : (folder.files ?? []).slice(0, limit);
    for (const path of files) {
      const at = path.lastIndexOf('/');
      rows.push({
        key: `file:${path}`,
        icon: 'file',
        title: at < 0 ? path : path.slice(at + 1),
        meta: '',
        detail: at < 0 ? '' : path.slice(0, at),
        group: GROUPS.files,
        action: { kind: 'open', route: { name: 'File', machineId: folder.machineId, path: `${root}/${path}` } },
        current: false,
      });
    }
  }
  return rows;
}

function branchRows(needle: string, folder: PaletteFolder, limit: number): PaletteRow[] {
  const rows: PaletteRow[] = [];
  {
    const branches = (folder.branches ?? [])
      .map((b) => [fuzzyScore(needle, b.name), b] as const)
      .filter((x): x is readonly [number, Branch] => x[0] !== null)
      .sort((a, b) => Number(b[1].current) - Number(a[1].current) || a[0] - b[0])
      .slice(0, limit);
    for (const [, b] of branches) {
      rows.push({
        key: `branch:${b.name}`,
        icon: b.current ? 'check' : 'git-branch',
        title: b.name,
        meta: b.current ? t('palette.branch.current') : '',
        detail: '',
        group: GROUPS.branches,
        action: { kind: 'panel', panel: 'branches' },
        current: b.current,
      });
    }
  }
  return rows;
}

function command(key: string, icon: PaletteIcon, title: string, detail: string, action: PaletteAction): PaletteRow {
  return { key: `command:${key}`, icon, title, meta: '', detail, group: GROUPS.commands, action, current: false };
}

export function paletteLines(rows: readonly PaletteRow[]): ({ header: string } | { row: PaletteRow })[] {
  const lines: ({ header: string } | { row: PaletteRow })[] = [];
  let group = '';
  for (const row of rows) {
    if (row.group !== group) {
      group = row.group;
      lines.push({ header: group });
    }
    lines.push({ row });
  }
  return lines;
}

