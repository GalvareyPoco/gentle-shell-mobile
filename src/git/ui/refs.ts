import type { RelayClient } from '../../relay/client';
import { refsArgv } from '../commands';
import { cutText, exitedText, GIT_TIMEOUT_MS, GitError, type GitReader } from '../repo';

export interface RefEntry {
  name: string;
  current: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  gone: boolean;
  sha: string;
  subject: string;
}

export interface Refs {
  branches: RefEntry[];
  remotes: RefEntry[];
  tags: RefEntry[];
}

export function parseTrack(track: string): { ahead: number; behind: number; gone: boolean } {
  const inner = track.trim().replace(/^\[/, '').replace(/\]$/, '');
  let ahead = 0;
  let behind = 0;
  for (const part of inner.split(',').map((p) => p.trim())) {
    if (part.startsWith('ahead ')) ahead = Number(part.slice(6)) || 0;
    else if (part.startsWith('behind ')) behind = Number(part.slice(7)) || 0;
  }
  return { ahead, behind, gone: inner === 'gone' };
}

export function parseRefs(raw: string): Refs {
  const out: Refs = { branches: [], remotes: [], tags: [] };
  for (const line of raw.split('\n')) {
    const [head, refname, upstream = '', track = '', sha = '', ...subject] = line.split('\0');
    if (!refname) continue;
    const entry = (name: string): RefEntry => ({ name, current: head === '*', upstream: upstream || null, ...parseTrack(track), sha, subject: subject.join('\0') });
    if (refname.startsWith('refs/heads/')) out.branches.push(entry(refname.slice(11)));
    else if (refname.startsWith('refs/remotes/')) {
      const name = refname.slice(13);
      if (!name.endsWith('/HEAD')) out.remotes.push(entry(name));
    } else if (refname.startsWith('refs/tags/')) out.tags.push(entry(refname.slice(10)));
  }
  return out;
}

export async function readRefs(relay: Pick<RelayClient, 'exec'>, git: GitReader): Promise<Refs> {
  const result = await relay.exec({ cwd: await git.toplevel(), argv: refsArgv(), timeoutMs: GIT_TIMEOUT_MS });
  if (result.truncated) throw new GitError(cutText());
  if (result.code !== 0) {
    const text = result.stderr.trim();
    const fatal = text.split('\n').find((l) => l.startsWith('fatal:'));
    throw new GitError((fatal ?? text.split('\n')[0] ?? '').replace(/^fatal:\s*/, '') || exitedText(result.code));
  }
  return parseRefs(result.stdout);
}
