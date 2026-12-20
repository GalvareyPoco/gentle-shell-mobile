// Read-only git argv run directly through `exec`, never a shell. The repository may be untrusted
// and its config can name programs git runs, so every read disables them (fsmonitor, external diff,
// textconv, signature checks).

import type { FileChange } from './parse';

export type ChangeGroup = 'staged' | 'unstaged' | 'untracked';

const NO_DAEMON = ['git', '-c', 'core.fsmonitor=false'];
const GIT = [...NO_DAEMON, '--no-optional-locks'];
const DIFF = [...NO_DAEMON, '-c', 'diff.autoRefreshIndex=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--submodule=short'];

export const LOG_COUNT = 50;

export function toplevelArgv(): string[] {
  return [...GIT, 'rev-parse', '--show-toplevel'];
}

export function statusArgv(): string[] {
  return [...GIT, 'status', '--porcelain=v1', '-z', '--untracked-files=all'];
}

export function branchesArgv(): string[] {
  return [...GIT, 'branch', '--list', '--no-color', '--no-column', '--format=%(HEAD)%00%(refname:short)%00%(objectname:short)%00%(upstream:short)'];
}

/** No field runs a program. */
const REF_FORMAT = '--format=%(HEAD)%00%(refname)%00%(upstream:short)%00%(upstream:track)%00%(objectname:short)%00%(subject)';

export function refsArgv(): string[] {
  return [...GIT, 'for-each-ref', '--sort=-committerdate', REF_FORMAT, 'refs/heads', 'refs/remotes', 'refs/tags'];
}

export function logArgv(): string[] {
  return [...GIT, 'log', '-n', String(LOG_COUNT), '--no-color', '--no-show-signature', '--format=%H%x00%h%x00%an%x00%at%x00%s%x1e'];
}

export function numstatArgv(side: 'staged' | 'unstaged'): string[] {
  return side === 'staged' ? [...DIFF, '--numstat', '-z', '--cached', '-M'] : [...DIFF, '--numstat', '-z'];
}

export function diffArgv(group: ChangeGroup, file: FileChange): string[] {
  if (group === 'untracked') return [...DIFF, '--no-index', '--', '/dev/null', file.path];
  if (group === 'staged') return file.from !== undefined ? [...DIFF, '--cached', '-M', '--', file.from, file.path] : [...DIFF, '--cached', '--', file.path];
  return [...DIFF, '--', file.path];
}
