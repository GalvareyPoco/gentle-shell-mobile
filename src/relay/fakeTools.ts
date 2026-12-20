import { parseCapabilities, type Capability } from './capabilities';
import { FakeBots, type FakeBotsOptions } from './fakeBots';
import { FakeEngram, type FakeEngramOptions } from './fakeEngram';
import { FakeFiles, type FakeFilesOptions } from './fakeFiles';
import { FakeGit, type FakeRepo } from './fakeGit';
import { FakeShell, type FakeShellOptions } from './fakeShell';
import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

export interface FakeToolsOptions extends FakeFilesOptions {
  home?: string;
  repos?: Record<string, FakeRepo>;
  engram?: FakeEngramOptions;
  bots?: FakeBotsOptions;
  machines?: unknown[];
  shell?: Pick<FakeShellOptions, 'user' | 'hostName' | 'commands'>;
}

export const NOTIFY_WORDS = {
  paired: 'a paired device may not change its notifications',
  notOwner: "only this machine's owner may change its notifications",
  badChannel: 'channel must be "push" or "ntfy"',
  noNtfy: "ntfy isn't set up on this machine",
} as const;

const NEEDS: Record<string, Capability> = {
  terminal_open: 'terminalSessions',
  terminal_list: 'terminalSessions',
  terminal_attach: 'terminalSessions',
  terminal_input: 'terminalSessions',
  terminal_resize: 'terminalSessions',
  terminal_close: 'terminalSessions',
  exec: 'exec',
  fs_list: 'files',
  fs_read: 'files',
  engram: 'engram',
  bot_create: 'botDefinitions',
  bot_list: 'botDefinitions',
  bot_delete: 'botDelete',
  bot_assignment_submit: 'botAssignments',
  bot_assignment_list: 'botAssignments',
  bot_assignment_start: 'botAssignmentRuns',
  bot_assignment_status: 'botAssignmentRuns',
  bot_assignment_reply_append: 'botAssignmentReplies',
  bot_assignment_reply_list: 'botAssignmentReplies',
  bot_activation_daily_set: 'botActivations',
  bot_activation_daily_get: 'botActivations',
};

export class FakeTools {
  readonly shell: FakeShell;
  readonly files: FakeFiles;
  readonly git: FakeGit;
  readonly engram: FakeEngram;
  readonly bots: FakeBots;
  machines: unknown[];

  constructor(options: FakeToolsOptions = {}) {
    const home = options.home ?? '/home/me';
    this.files = new FakeFiles(options);
    this.shell = new FakeShell({ ...options.shell, home, ls: (cwd) => this.files.names(cwd) });
    this.git = new FakeGit(options.repos);
    this.engram = new FakeEngram(options.engram);
    this.bots = new FakeBots(options.bots);
    this.machines = options.machines ?? [];
  }

  handle(conn: FakeConnection, message: RelayMessage, hello: RelayMessage): boolean {
    const type = String(message.type);
    const offers = parseCapabilities(hello);
    if (type === 'machines') {
      conn.deliver({ type: 'machines', host: offers.host, hostMoved: null, machines: offers.host ? this.machines : [] });
      return true;
    }
    const needs = NEEDS[type];
    if (!needs) return false;
    if (!offers[needs]) {
      conn.deliver({ type: 'error', id: message.id, message: `unknown message type "${type}"` });
      return true;
    }
    return (
      this.shell.handle(conn, message) ||
      this.git.handle(conn, message) ||
      this.files.handle(conn, message) ||
      this.engram.handle(conn, message) ||
      this.bots.handle(conn, message, offers.botAssignmentRuns)
    );
  }
}
