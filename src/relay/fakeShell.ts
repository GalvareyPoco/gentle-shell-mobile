import { base64ToBytes, bytesToBase64, decodeUtf8, utf8Encode } from './bytes';
import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

const MAX_TERMINALS = 8;
const RECENT = 64 * 1024;
const NO_TERMINAL = 'there is no such terminal';

interface FakeTerminal {
  id: string;
  cwd: string;
  rows: number;
  cols: number;
  controller: FakeConnection | null;
  recent: string;
  line: string;
}

export interface FakeShellOptions {
  home: string;
  user?: string;
  hostName?: string;
  ls?: (cwd: string) => string[];
  commands?: Record<string, string>;
}

export class FakeShell {
  failOpen: string | null = null;
  private readonly terminals: FakeTerminal[] = [];
  private opened = 0;

  constructor(private readonly options: FakeShellOptions) {}

  list(): { terminal: string; cwd: string }[] {
    return this.terminals.map((t) => ({ terminal: t.id, cwd: t.cwd }));
  }

  spawn(cwd: string, script: readonly string[] = []): string {
    const terminal = this.make(this.resolve(cwd), 24, 80);
    this.print(terminal, this.prompt(terminal));
    for (const line of script) this.type(terminal, `${line}\r`);
    return terminal.id;
  }

  handle(conn: FakeConnection, message: RelayMessage): boolean {
    const id = message.id;
    const fail = (text: string): true => {
      conn.deliver({ type: 'error', id, message: text });
      return true;
    };
    const find = () => this.terminals.find((t) => t.id === message.terminal);
    switch (message.type) {
      case 'terminal_list':
        conn.deliver({ type: 'terminals', id, terminals: this.list() });
        return true;
      case 'terminal_open': {
        if (this.failOpen !== null) return fail(this.failOpen);
        if (this.terminals.length >= MAX_TERMINALS) return fail('too many terminal sessions');
        const terminal = this.make(this.resolve(String(message.cwd ?? '~')), Number(message.rows), Number(message.cols));
        terminal.controller = conn;
        conn.deliver({ type: 'terminal_opened', id, terminal: terminal.id });
        this.print(terminal, this.prompt(terminal));
        return true;
      }
      case 'terminal_attach': {
        const terminal = find();
        if (!terminal) return fail(NO_TERMINAL);
        if (terminal.controller && !terminal.controller.isClosed) return fail('that terminal already has a controller');
        terminal.controller = conn;
        conn.deliver({ type: 'terminal_attached', id, terminal: terminal.id });
        if (terminal.recent) this.send(terminal, terminal.recent);
        return true;
      }
      case 'terminal_input': {
        const terminal = find();
        if (!terminal) return fail(NO_TERMINAL);
        if (terminal.controller !== conn) return fail('this client is not attached to that terminal');
        let text: string;
        try {
          text = decodeUtf8(base64ToBytes(String(message.data ?? ''))).text;
        } catch {
          return fail('terminal input is not valid base64');
        }
        this.type(terminal, text);
        return true;
      }
      case 'terminal_resize': {
        const terminal = find();
        if (!terminal) return fail(NO_TERMINAL);
        if (terminal.controller !== conn) return fail('this client is not attached to that terminal');
        terminal.rows = Number(message.rows);
        terminal.cols = Number(message.cols);
        return true;
      }
      case 'terminal_close': {
        const terminal = find();
        if (!terminal) return fail(NO_TERMINAL);
        this.remove(terminal);
        const other = terminal.controller && terminal.controller !== conn ? terminal.controller : null;
        other?.deliver({ type: 'terminal_exit', terminal: terminal.id });
        conn.deliver({ type: 'terminal_closed', id, terminal: terminal.id });
        return true;
      }
      default:
        return false;
    }
  }

  private make(cwd: string, rows: number, cols: number): FakeTerminal {
    const terminal: FakeTerminal = { id: `t-${++this.opened}`, cwd, rows, cols, controller: null, recent: '', line: '' };
    this.terminals.push(terminal);
    return terminal;
  }

  private remove(terminal: FakeTerminal): void {
    const at = this.terminals.indexOf(terminal);
    if (at >= 0) this.terminals.splice(at, 1);
  }

  private resolve(path: string): string {
    const home = this.options.home;
    if (path === '~' || path === '') return home;
    if (path.startsWith('~/')) return `${home}/${path.slice(2)}`;
    return path;
  }

  private prompt(terminal: FakeTerminal): string {
    const home = this.options.home;
    const where = terminal.cwd === home ? '~' : terminal.cwd.startsWith(`${home}/`) ? `~${terminal.cwd.slice(home.length)}` : terminal.cwd;
    return `${this.options.user ?? 'me'}@${this.options.hostName ?? 'box'}:${where}$ `;
  }

  private print(terminal: FakeTerminal, text: string): void {
    terminal.recent = (terminal.recent + text).slice(-RECENT);
    this.send(terminal, text);
  }

  private send(terminal: FakeTerminal, text: string): void {
    const conn = terminal.controller;
    if (!conn || conn.isClosed) return;
    conn.deliver({ type: 'terminal_output', terminal: terminal.id, data: bytesToBase64(utf8Encode(text)) });
  }

  private type(terminal: FakeTerminal, text: string): void {
    if (text.startsWith('\x1b')) return; // arrows and other keys: no history here
    for (const char of text) {
      if (char === '\r' || char === '\n') {
        const line = terminal.line;
        terminal.line = '';
        this.print(terminal, '\r\n');
        if (this.run(terminal, line.trim())) return;
        this.print(terminal, this.prompt(terminal));
      } else if (char === '\x7f' || char === '\b') {
        if (terminal.line) {
          terminal.line = Array.from(terminal.line).slice(0, -1).join('');
          this.print(terminal, '\b \b');
        }
      } else if (char === '\x03') {
        terminal.line = '';
        this.print(terminal, `^C\r\n${this.prompt(terminal)}`);
      } else if (char >= ' ') {
        terminal.line += char;
        this.print(terminal, char);
      }
    }
  }

  private run(terminal: FakeTerminal, line: string): boolean {
    const [command, ...args] = line.split(/\s+/);
    const rest = line.slice(command.length).trim();
    switch (command) {
      case '':
        return false;
      case 'exit':
        this.print(terminal, 'exit\r\n');
        this.remove(terminal);
        terminal.controller?.deliver({ type: 'terminal_exit', terminal: terminal.id });
        return true;
      case 'pwd':
        this.print(terminal, `${terminal.cwd}\r\n`);
        return false;
      case 'echo':
        this.print(terminal, `${rest}\r\n`);
        return false;
      case 'cd': {
        const target = args[0] ?? '~';
        terminal.cwd = target.startsWith('/') || target.startsWith('~') ? this.resolve(target) : `${terminal.cwd.replace(/\/$/, '')}/${target}`;
        return false;
      }
      case 'ls': {
        const names = this.options.ls?.(terminal.cwd) ?? [];
        if (names.length) this.print(terminal, `${names.join('  ')}\r\n`);
        return false;
      }
      case 'clear':
        this.print(terminal, '\x1b[H\x1b[2J');
        return false;
      default: {
        const canned = this.options.commands?.[line];
        if (canned !== undefined) this.print(terminal, canned.replace(/\r?\n/g, '\r\n'));
        else this.print(terminal, `bash: ${command}: command not found\r\n`);
        return false;
      }
    }
  }
}
