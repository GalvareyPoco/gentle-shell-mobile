import type { MachineView } from '../machines/fleet';
import type { ConnectionState } from '../relay/client';
import type { SessionEntry, SessionQuestion, SessionSubagents, SessionTodo } from '../relay/protocol';
import { hasFailed, normalizeFolder, sessionTitle, sidebarWorkspaces } from '../shell/sidebar';
import { sameFolder, type Folder } from '../state/destination';
import { EMPTY_TABS, tabKey } from '../state/tabs';
import type { Remembered } from '../state/workspaces';
import { cleanSubagent } from './crew';
import { clean } from './text';

export type CenterSessionState = 'needs' | 'failed' | 'working' | 'finished' | 'idle' | 'asleep' | 'away';

export interface CenterSession {
  key: string;
  machineId: string;
  machineName: string;
  sessionId: string;
  title: string;
  folder: string;
  cwd?: string;
  state: CenterSessionState;
  since?: number;
  why?: string;
  question?: SessionQuestion;
  todo?: SessionTodo;
  asleep?: true;
  subagents?: SessionSubagents;
}

export interface PutOff {
  key: string;
  since: number | null;
  question?: string;
}

export interface Attention {
  working: readonly string[];
  finished: readonly string[];
  later: readonly PutOff[];
}

export interface Place extends Folder {
  machineName: string;
}

export interface MachineBox {
  machineId: string;
  name: string;
  connection: ConnectionState;
  count: number;
  cards: CenterSession[];
  folded: CenterSession[];
}

type Names = Readonly<Record<string, string>>;

export const NO_ATTENTION: Attention = { working: [], finished: [], later: [] };

export const outOfReach = (connection: ConnectionState): boolean => connection !== 'connected' && connection !== 'connecting';

export function needsYou(machines: readonly MachineView[]): number {
  return machines.reduce((count, view) => count + openSessions(view).filter((entry) => stateOf(view.state, entry, false) === 'needs').length, 0);
}

const askedAt = (entry: SessionEntry): number | undefined => (entry.state === 'waiting' ? entry.question?.asked : undefined) ?? entry.since;

interface Ask {
  since?: number;
  question?: { id: string };
}

const isPutOff = (put: PutOff, ask: Ask): boolean => (put.question !== undefined && ask.question ? put.question === ask.question.id : put.since === (ask.since ?? null));

export function stateOf(connection: ConnectionState, entry: Pick<SessionEntry, 'state' | 'hibernated' | 'failed'>, finished: boolean): CenterSessionState {
  if (connection !== 'connected') return 'away';
  if (entry.state === 'waiting') return 'needs';
  if (hasFailed(entry)) return 'failed';
  if (entry.state === 'working') return 'working';
  if (finished) return 'finished';
  return entry.hibernated ? 'asleep' : 'idle';
}

function openSessions(view: MachineView): SessionEntry[] {
  return view.sessions.filter((entry) => !entry.closed);
}

export function centerSessions(machines: readonly MachineView[], finished: readonly string[], names?: Names): CenterSession[] {
  const folders = new Map<string, string>();
  for (const workspace of sidebarWorkspaces(machines, EMPTY_TABS, names).workspaces) {
    for (const row of workspace.rows) folders.set(row.key, workspace.name);
  }
  const unseen = new Set(finished);
  return machines.flatMap((view) =>
    openSessions(view).map((entry) => {
      const key = tabKey(view.machine.id, entry.id);
      const state = stateOf(view.state, entry, unseen.has(key));
      const session: CenterSession = {
        key,
        machineId: view.machine.id,
        machineName: view.machine.name,
        sessionId: entry.id,
        title: sessionTitle(entry),
        folder: folders.get(key) ?? '',
        state,
      };
      if (entry.cwd !== undefined) session.cwd = entry.cwd;
      if (state === 'away') return session;
      const since = askedAt(entry);
      if (since !== undefined) session.since = since;
      const why = clean(entry.error?.trim() || entry.failed || '');
      if (state === 'failed' && why) session.why = why;
      if (state === 'needs' && entry.question) session.question = entry.question;
      if (entry.hibernated) session.asleep = true;
      else if (entry.subagents) session.subagents = { ...entry.subagents, shown: entry.subagents.shown.map(cleanSubagent) };
      if (entry.todo) session.todo = entry.todo.now === undefined ? entry.todo : { ...entry.todo, now: clean(entry.todo.now) };
      return session;
    }),
  );
}

export function forYou(sessions: readonly CenterSession[], later: readonly PutOff[]): CenterSession[] {
  return sessions
    .filter((session) => session.state === 'needs')
    .map((session) => ({
      session,
      later: later.findIndex((put) => put.key === session.key && isPutOff(put, session)),
      since: session.since ?? Number.MAX_VALUE,
    }))
    .sort((a, b) => a.later - b.later || a.since - b.since)
    .map(({ session }) => session);
}

const ORDER: readonly CenterSessionState[] = ['needs', 'failed', 'working', 'finished', 'idle', 'asleep', 'away'];

export function totals(sessions: readonly CenterSession[]): [CenterSessionState, number][] {
  const counts = new Map<CenterSessionState, number>();
  for (const { state } of sessions) counts.set(state, (counts.get(state) ?? 0) + 1);
  return ORDER.filter((state) => counts.has(state)).map((state) => [state, counts.get(state)!]);
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function finds(query: string, session: Pick<CenterSession, 'title' | 'folder' | 'machineName'>): boolean {
  const needle = plain(query.trim());
  return [session.title, session.folder, session.machineName].some((text) => plain(text).includes(needle));
}

const QUIET: ReadonlySet<CenterSessionState> = new Set(['idle', 'asleep', 'away']);
const NOBODY: ReadonlySet<string> = new Set();

export function machineBoxes(machines: readonly MachineView[], sessions: readonly CenterSession[], query: string, chosen: string | null, tied: ReadonlySet<string> = NOBODY): MachineBox[] {
  const searching = query.trim() !== '';
  const boxes = machines.map((view) => {
    const box: MachineBox = { machineId: view.machine.id, name: view.machine.name, connection: view.state, count: 0, cards: [], folded: [] };
    for (const session of sessions) {
      if (session.machineId !== box.machineId || (searching && !finds(query, session))) continue;
      box.count++;
      if (!searching && session.key !== chosen && !tied.has(session.key) && QUIET.has(session.state)) box.folded.push(session);
      else box.cards.push(session);
    }
    return box;
  });
  return searching ? boxes.filter((box) => box.count > 0) : boxes;
}

function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function attend(was: Attention, machines: readonly MachineView[], shown: string | null): Attention {
  const working = new Set(was.working);
  const finished = new Set(was.finished);
  const asked = new Map<string, Ask>();
  const gone = new Set([...was.working, ...was.finished, ...was.later.map((put) => put.key)]);
  for (const view of machines) {
    if (view.state !== 'connected' || view.listed === false) {
      const prefix = tabKey(view.machine.id, '');
      for (const key of [...gone]) if (key.startsWith(prefix)) gone.delete(key);
      continue;
    }
    for (const entry of openSessions(view)) {
      const key = tabKey(view.machine.id, entry.id);
      gone.delete(key);
      if (entry.state === 'waiting') asked.set(key, { since: askedAt(entry), question: entry.question });
      const idle = entry.state !== 'working' && entry.state !== 'waiting' && !hasFailed(entry);
      if (key !== shown && idle) {
        if (working.delete(key)) finished.add(key);
        continue;
      }
      finished.delete(key);
      if ((key === shown && idle) || (hasFailed(entry) && entry.state !== 'waiting')) working.delete(key);
      else if (entry.state === 'working') working.add(key);
    }
  }
  for (const key of gone) {
    working.delete(key);
    finished.delete(key);
  }
  const later = was.later.filter((put) => !gone.has(put.key) && (!asked.has(put.key) || isPutOff(put, asked.get(put.key)!)));
  const next: Attention = {
    working: sameList(was.working, [...working]) ? was.working : [...working],
    finished: sameList(was.finished, [...finished]) ? was.finished : [...finished],
    later: sameList(was.later, later) ? was.later : later,
  };
  return next.working === was.working && next.finished === was.finished && next.later === was.later ? was : next;
}

export function putOff(was: Attention, session: Pick<CenterSession, 'key' | 'since' | 'question'>): Attention {
  const put: PutOff = { key: session.key, since: session.since ?? null };
  if (session.question) put.question = session.question.id;
  return { ...was, later: [...was.later.filter((other) => other.key !== session.key), put] };
}

export function undoPutOff(was: Attention, key: string): Attention {
  return { ...was, later: was.later.filter((put) => put.key !== key) };
}

export function isGone(machines: readonly MachineView[], machineId: string, sessionId: string): boolean {
  const view = machines.find((m) => m.machine.id === machineId);
  if (!view) return true;
  return view.state === 'connected' && view.listed !== false && !openSessions(view).some((entry) => entry.id === sessionId);
}

export function hasEnded(machines: readonly MachineView[], machineId: string, sessionId: string): boolean {
  return machines.some(({ machine }) => machine.id === machineId) && isGone(machines, machineId, sessionId);
}

export function openIn(view: MachineView): ReadonlySet<string> {
  return new Set(view.state === 'connected' && view.listed !== false ? openSessions(view).map(({ id }) => id) : []);
}

export function places(machines: readonly MachineView[], names?: Names, remembered?: Remembered): Place[] {
  const near = machines.filter((view) => view.state === 'connected');
  return sidebarWorkspaces(near, EMPTY_TABS, names, remembered).workspaces.map(({ machineId, machineName, root, name }) => ({ machineId, machineName, root, name }));
}

export function defaultPlace(known: readonly Place[], machines: readonly MachineView[]): Place | null {
  let best: Place | null = null;
  let newest = -1;
  for (const view of machines) {
    for (const entry of openSessions(view)) {
      if (!entry.cwd || (entry.since ?? 0) <= newest) continue;
      const root = normalizeFolder(entry.cwd);
      const place = known.find((p) => p.machineId === view.machine.id && p.root === root);
      if (!place) continue;
      best = place;
      newest = entry.since ?? 0;
    }
  }
  return best ?? known[0] ?? null;
}

export function heldPlace(folder: Folder | null, known: readonly Place[], machines: readonly MachineView[]): Place | null {
  const view = folder && machines.find(({ machine }) => machine.id === folder.machineId);
  if (!view) return null;
  return known.find((place) => sameFolder(place, folder)) ?? { ...folder, machineName: view.machine.name };
}

export function placeFor(chosen: Folder | null, offered: Folder | null, known: readonly Place[], machines: readonly MachineView[]): Place | null {
  return heldPlace(chosen, known, machines) ?? heldPlace(offered, known, machines) ?? defaultPlace(known, machines);
}

export const PANEL_WIDTH = 400;
const MAP_MIN_WIDTH = 480;
const CARD_MIN_WIDTH = 240;
export const COLUMN_GAP = 54;
const COLUMNS_MOST = 3;

export function mapBeside(width: number): boolean {
  return width >= PANEL_WIDTH + MAP_MIN_WIDTH;
}

export function columns(width: number): number {
  return Math.max(1, Math.min(COLUMNS_MOST, Math.floor((width + COLUMN_GAP) / (CARD_MIN_WIDTH + COLUMN_GAP))));
}
