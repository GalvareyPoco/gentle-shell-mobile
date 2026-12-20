export type RelayMessage = Record<string, unknown>;

export type Activity = 'working' | 'idle' | 'waiting' | 'error';

export interface SessionEntry {
  id: string;
  title: string;
  cwd?: string;
  state?: Activity | (string & {});
  since?: number;
  error?: string;
  restored?: boolean;
  closed?: boolean;
  hibernated?: boolean;
}

export interface FolderEntry {
  name: string;
  dir: boolean;
  repo: boolean;
}

export interface Folder {
  path: string;
  entries: FolderEntry[];
}

const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

export function parseSessions(message: RelayMessage): SessionEntry[] {
  const list = Array.isArray(message.sessions) ? message.sessions : [];
  const out: SessionEntry[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const id = str(entry.id);
    if (!id) continue;
    const session: SessionEntry = { id, title: str(entry.title) ?? '' };
    const cwd = str(entry.cwd);
    if (cwd !== undefined) session.cwd = cwd;
    const state = str(entry.state);
    if (state !== undefined) session.state = state;
    if (typeof entry.since === 'number' && Number.isFinite(entry.since)) session.since = entry.since;
    const error = str(entry.error);
    if (error !== undefined) session.error = error;
    if (entry.restored === true) session.restored = true;
    if (entry.closed === true) session.closed = true;
    if (entry.hibernated === true) session.hibernated = true;
    out.push(session);
  }
  return out;
}

export function parseFolder(message: RelayMessage): Folder {
  const entries = Array.isArray(message.entries) ? message.entries : [];
  return {
    path: str(message.path) ?? '',
    entries: entries
      .filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && typeof (e as RelayMessage).name === 'string')
      .map((e) => ({ name: e.name as string, dir: e.dir === true, repo: e.repo === true })),
  };
}
