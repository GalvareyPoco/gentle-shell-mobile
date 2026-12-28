import { GitError, GitReader } from '../git/repo';
import { t } from '../i18n';
import type { RelayClient } from '../relay/client';
import { RelayRequestError } from '../relay/errors';
import { listTerminals } from '../relay/terminals';

export type PathRelay = Pick<RelayClient, 'capabilities' | 'tool' | 'browse' | 'exec' | 'fsRead' | 'fsList'>;

export type ResolvedPath =
  | { kind: 'file' | 'folder'; path: string }
  | { kind: 'other'; path: string }
  | { kind: 'missing'; looked: string[] };

type Found = Exclude<ResolvedPath, { kind: 'missing' }>;

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

async function answered<T>(ask: Promise<T>): Promise<T | null> {
  try {
    return await ask;
  } catch (error) {
    if (error instanceof GitError || (error instanceof RelayRequestError && error.kind === 'host')) return null;
    throw error;
  }
}

async function lookAt(relay: PathRelay, path: string): Promise<Found | null> {
  if (path === '/') return { kind: 'folder', path };
  if (await answered(relay.fsRead(path, 0))) return { kind: 'file', path };
  const slash = path.lastIndexOf('/');
  const listing = await answered(relay.fsList(path.slice(0, slash) || '/', true));
  const entry = listing?.entries.find((e) => e.name === path.slice(slash + 1));
  if (entry) return { kind: entry.isDir ? 'folder' : 'other', path };
  const inside = await answered(relay.fsList(path, true));
  return inside?.entries.length ? { kind: 'folder', path } : null;
}

async function shellFolder(relay: PathRelay, terminal: string): Promise<string> {
  const cwd = (await listTerminals(relay)).find((entry) => entry.terminal === terminal)?.cwd;
  if (!cwd?.startsWith('/')) throw new Error(t('native.terminal_path.no_folder'));
  return cwd;
}

export async function resolvePath(relay: PathRelay, terminal: string, path: string): Promise<ResolvedPath> {
  const looked: string[] = [];
  const look = async (full: string): Promise<Found | null> => {
    const place = normalizePath(full);
    if (looked.includes(place)) return null;
    looked.push(place);
    return lookAt(relay, place);
  };
  const missing = (): ResolvedPath => ({ kind: 'missing', looked });

  if (path.startsWith('/')) return (await look(path)) ?? missing();
  if (path.startsWith('~/')) return (await look(`${(await relay.browse('~')).path}/${path.slice(2)}`)) ?? missing();
  const cwd = await shellFolder(relay, terminal);
  let root: string | null | undefined;
  const lookFor = async (name: string): Promise<Found | null> => {
    const here = await look(`${cwd}/${name}`);
    if (here || !relay.capabilities.exec) return here;
    root ??= await answered(new GitReader(relay, cwd).toplevel());
    return root?.startsWith('/') ? look(`${root}/${name}`) : null;
  };
  const last = /^\.\.?\//.test(path) ? undefined : /\s(\S+)$/.exec(path)?.[1];
  return (await lookFor(path)) ?? (last ? await lookFor(last) : null) ?? missing();
}
