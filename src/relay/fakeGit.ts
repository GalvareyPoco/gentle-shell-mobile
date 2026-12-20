import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

export interface FakeRepo {
  status: string;
  branches: string;
  log: string | null;
  refs?: string;
  diffs?: Record<string, string>;
}

function refsFromBranches(branches: string): string {
  return branches
    .split('\n')
    .filter((line) => line.includes('\0'))
    .map((line) => {
      const [head, name, sha = '', upstream = ''] = line.split('\0');
      return [head, `refs/heads/${name}`, upstream, '', sha, ''].join('\0');
    })
    .map((line) => `${line}\n`)
    .join('');
}

function countLines(diff: string): [number, number] {
  let added = 0;
  let removed = 0;
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) inHunk = true;
    else if (line.startsWith('diff --git')) inHunk = false;
    else if (inHunk && line.startsWith('+')) added++;
    else if (inHunk && line.startsWith('-')) removed++;
  }
  return [added, removed];
}

function numstat(repo: FakeRepo, side: 'staged' | 'unstaged'): string {
  const renamedFrom = new Map<string, string>();
  const fields = repo.status.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (field.length < 4) continue;
    if (field[0] === 'R' || field[0] === 'C' || field[1] === 'R' || field[1] === 'C') {
      const from = fields[++i];
      if (side === 'staged' && (field[0] === 'R' || field[0] === 'C')) renamedFrom.set(field.slice(3), from);
    }
  }
  return Object.entries(repo.diffs ?? {})
    .filter(([key]) => key.startsWith(`${side}:`))
    .map(([key, diff]) => {
      const path = key.slice(side.length + 1);
      const [added, removed] = countLines(diff);
      const from = renamedFrom.get(path);
      return from === undefined ? `${added}\t${removed}\t${path}\0` : `${added}\t${removed}\t\0${from}\0${path}\0`;
    })
    .join('');
}

const NOT_A_REPO = 'fatal: not a git repository (or any of the parent directories): .git\n';

export class FakeGit {
  readonly runs: string[][] = [];

  constructor(readonly repos: Record<string, FakeRepo> = {}) {}

  handle(conn: FakeConnection, message: RelayMessage): boolean {
    if (message.type !== 'exec') return false;
    const id = message.id;
    const argv = Array.isArray(message.argv) ? message.argv.map(String) : [];
    const cwd = String(message.cwd ?? '');
    if (!cwd.startsWith('/') || argv.length === 0 || !argv[0]) {
      conn.deliver({ type: 'error', id, message: 'cwd must be an absolute folder of 1 to 4096 bytes' });
      return true;
    }
    this.runs.push(argv);
    if (argv[0] !== 'git') {
      conn.deliver({ type: 'exec_error', id, error: `program not found: ${argv[0]}` });
      return true;
    }
    const result = (code: number, stdout = '', stderr = '') => conn.deliver({ type: 'exec_result', id, code, stdout, stderr, truncated: false });
    const repo = this.repos[cwd];
    if (!repo) {
      result(128, '', NOT_A_REPO);
      return true;
    }
    let args = argv.slice(1);
    while (args[0] === '-c') args = args.slice(2);
    if (args[0] === '--no-optional-locks') args = args.slice(1);
    const path = args[args.length - 1];
    switch (args[0]) {
      case 'rev-parse':
        result(0, `${cwd}\n`);
        break;
      case 'status':
        result(0, repo.status);
        break;
      case 'branch':
        result(0, repo.branches);
        break;
      case 'for-each-ref':
        result(0, repo.refs ?? refsFromBranches(repo.branches));
        break;
      case 'log':
        if (repo.log === null) result(128, '', "fatal: your current branch 'main' does not have any commits yet\n");
        else result(0, repo.log);
        break;
      case 'diff': {
        if (args.includes('--numstat')) {
          result(0, numstat(repo, args.includes('--cached') ? 'staged' : 'unstaged'));
          break;
        }
        const group = args.includes('--no-index') ? 'untracked' : args.includes('--cached') ? 'staged' : 'unstaged';
        const diff = repo.diffs?.[`${group}:${path}`] ?? '';
        result(group === 'untracked' && diff ? 1 : 0, diff);
        break;
      }
      default:
        result(129, '', `git: '${args[0]}' is not scripted in this fake\n`);
    }
    return true;
  }
}
