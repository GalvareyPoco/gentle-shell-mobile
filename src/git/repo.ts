import { t } from '../i18n';
import type { RelayClient } from '../relay/client';
import type { ExecResult } from '../relay/tools';
import { branchesArgv, diffArgv, logArgv, numstatArgv, statusArgv, toplevelArgv, type ChangeGroup } from './commands';
import { parseBranches, parseLog, parseNumstat, parseStatus, type Branches, type Commit, type FileChange, type GitStatus, type LineCount } from './parse';

export interface LineCounts {
  staged: Record<string, LineCount>;
  unstaged: Record<string, LineCount>;
}

export const GIT_TIMEOUT_MS = 20_000;

export const cutText = () => t('native.git.cut');

export class GitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitError';
  }
}

function failure(result: ExecResult): string {
  const text = result.stderr.trim();
  if (/not a git repository/i.test(text)) return t('files.not_a_git_repo');
  const fatal = text.split('\n').find((line) => line.startsWith('fatal:'));
  return (fatal ?? text.split('\n')[0] ?? '').replace(/^fatal:\s*/, '') || exitedText(result.code);
}

export function exitedText(code: number | null): string {
  return code === null ? t('native.git.exited_signal') : t('native.git.exited', { code });
}

export class GitReader {
  private top: Promise<string> | null = null;

  constructor(
    private readonly relay: Pick<RelayClient, 'exec'>,
    readonly cwd: string,
  ) {}

  toplevel(): Promise<string> {
    if (!this.top) {
      this.top = this.exec(this.cwd, toplevelArgv(), [0]).then((result) => {
        // Only git's line end goes: a folder's name may end in spaces.
        const top = result.stdout.replace(/\r?\n$/, '');
        if (!top) throw new GitError(t('native.git.no_toplevel'));
        return top;
      });
      this.top.catch(() => {
        this.top = null;
      });
    }
    return this.top;
  }

  async status(): Promise<GitStatus> {
    return parseStatus((await this.run(statusArgv())).stdout);
  }

  async lineCounts(): Promise<LineCounts> {
    const side = (which: 'staged' | 'unstaged') => this.run(numstatArgv(which)).then(
      (result) => parseNumstat(result.stdout),
      () => ({}),
    );
    const [staged, unstaged] = await Promise.all([side('staged'), side('unstaged')]);
    return { staged, unstaged };
  }

  async branches(): Promise<Branches> {
    return parseBranches((await this.run(branchesArgv())).stdout);
  }

  async log(): Promise<Commit[]> {
    const result = await this.relay.exec({ cwd: await this.toplevel(), argv: logArgv(), timeoutMs: GIT_TIMEOUT_MS });
    if (result.truncated) throw new GitError(cutText());
    if (result.code === 0) return parseLog(result.stdout);
    if (/does not have any commits yet|bad default revision/i.test(result.stderr)) return [];
    throw new GitError(failure(result));
  }

  /** One file's diff; `git diff --no-index` exits 1 when there is a difference. */
  async diff(group: ChangeGroup, file: FileChange): Promise<string> {
    return (await this.run(diffArgv(group, file), group === 'untracked' ? [0, 1] : [0])).stdout;
  }

  private async run(argv: string[], ok: number[] = [0]): Promise<ExecResult> {
    return this.exec(await this.toplevel(), argv, ok);
  }

  private async exec(cwd: string, argv: string[], ok: number[]): Promise<ExecResult> {
    const result = await this.relay.exec({ cwd, argv, timeoutMs: GIT_TIMEOUT_MS });
    if (result.truncated) throw new GitError(cutText());
    if (result.code === null || !ok.includes(result.code)) throw new GitError(failure(result));
    return result;
  }
}
