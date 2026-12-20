import { t } from '../i18n';
import type { Capabilities } from '../relay/capabilities';
import { RelayRequestError } from '../relay/client';
import type { Folder } from '../relay/protocol';
import type { ExecRequest, ExecResult } from '../relay/tools';
import { parseCtl, type MusicState } from './envelope';

export interface MusicHost {
  readonly capabilities: Capabilities;
  exec(request: ExecRequest): Promise<ExecResult>;
  browse(path: string): Promise<Folder>;
}

export const MUSIC_ACTIONS = ['start', 'status', 'toggle', 'next', 'stop', 'volume', 'mood'] as const;

export type MusicCommand =
  | { action: 'start' | 'status' | 'toggle' | 'next' | 'stop' }
  | { action: 'volume'; percent: number }
  | { action: 'mood'; text: string };

export const MOOD_MAX = 200;
export const MOOD_SHELL = 'gentle-shell';
export const CONTROL_TIMEOUT_MS = 8000;
export const SLOW_TIMEOUT_MS = 120000;
const DETECT_TIMEOUT_MS = 15000;

const PLAIN_ACTIONS = new Set<string>(['start', 'status', 'toggle', 'next', 'stop']);

export function playerCandidates(home: string): string[] {
  return [
    `${home}/.local/share/gentle-shell-gpui/toolchain/music/bin/gentle-stream`,
    `${home}/Library/Application Support/gentle-shell-gpui/toolchain/music/bin/gentle-stream`,
    'gentle-stream',
    `${home}/.gentle-shell/music/bin/gentle-stream`,
  ];
}

export function clampVolume(value: number): number | null {
  if (typeof value !== 'number' || Number.isNaN(value)) return null;
  return Math.min(100, Math.max(0, Math.round(value)));
}

const BREAKS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;
const BIDI = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/g;

/**
 * A mood as one plain line: control characters out, white space folded to single spaces, no leading
 * dash (the player would read it as an option), at most `MOOD_MAX` characters.
 */
export function sanitizeMood(text: string): string | null {
  if (typeof text !== 'string') return null;
  let mood = text.replace(BIDI, '').replace(BREAKS, ' ').replace(/\s+/g, ' ');
  mood = mood.replace(/^[\s-]+/, '');
  mood = Array.from(mood).slice(0, MOOD_MAX).join('').trim();
  return mood === '' ? null : mood;
}

const own = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, key) ? (value as Record<string, unknown>)[key] : undefined;

export function ctlArgv(program: string, command: unknown): string[] | null {
  const action = own(command, 'action');
  if (typeof action !== 'string') return null;
  if (PLAIN_ACTIONS.has(action)) return [program, 'ctl', action, '--json'];
  if (action === 'volume') {
    const percent = clampVolume(own(command, 'percent') as number);
    return percent === null ? null : [program, 'ctl', 'volume', String(percent), '--json'];
  }
  if (action === 'mood') {
    const mood = sanitizeMood(own(command, 'text') as string);
    return mood === null ? null : [program, '--gentle-shell', MOOD_SHELL, 'ctl', 'mood', mood, '--json'];
  }
  return null;
}

/** The last check before `exec`: `argv` is exactly one `ctlArgv` makes, for a player the desktop looks for in `home`. */
export function isMusicArgv(argv: readonly string[], home: string): boolean {
  if (!Array.isArray(argv) || !argv.every((arg) => typeof arg === 'string')) return false;
  const [program, ...rest] = argv;
  if (!playerCandidates(home).includes(program)) return false;
  if (rest.length === 3) return rest[0] === 'ctl' && PLAIN_ACTIONS.has(rest[1]) && rest[2] === '--json';
  if (rest.length === 4) return rest[0] === 'ctl' && rest[1] === 'volume' && /^(100|[1-9]?[0-9])$/.test(rest[2]) && rest[3] === '--json';
  if (rest.length === 6) {
    return rest[0] === '--gentle-shell' && rest[1] === MOOD_SHELL && rest[2] === 'ctl' && rest[3] === 'mood' && sanitizeMood(rest[4]) === rest[4] && rest[5] === '--json';
  }
  return false;
}

export type CtlOutcome = { ok: true; state: MusicState | null } | { ok: false; message: string; timeout?: true };

export class MusicCtl {
  private home: string | null = null;
  private player: string | null = null;
  detected: MusicState | null = null;

  constructor(private readonly host: MusicHost) {}

  get program(): string | null {
    return this.player;
  }

  async detect(): Promise<boolean> {
    this.player = null;
    this.detected = null;
    if (!this.host.capabilities.exec) return false;
    let home: string;
    try {
      home = (await this.host.browse('~')).path;
    } catch {
      return false;
    }
    if (!home.startsWith('/')) return false;
    this.home = home.length > 1 ? home.replace(/\/+$/, '') : home;
    for (const program of playerCandidates(this.home)) {
      let result: ExecResult;
      try {
        result = await this.exec([program, 'ctl', 'status', '--json'], DETECT_TIMEOUT_MS);
      } catch (error) {
        if (error instanceof RelayRequestError && error.kind === 'host') continue;
        return false;
      }
      const envelope = parseCtl(result.stdout);
      if (envelope.kind === 'malformed') return false;
      this.player = program;
      if (envelope.kind === 'running') this.detected = envelope.state;
      return true;
    }
    return false;
  }

  async run(command: MusicCommand | unknown, timeoutMs: number = CONTROL_TIMEOUT_MS): Promise<CtlOutcome> {
    timeoutMs = runTimeout(timeoutMs);
    const refused: CtlOutcome = { ok: false, message: t('native.music.refused') };
    if (this.player === null || this.home === null) return ctlArgv('gentle-stream', command) === null ? refused : { ok: true, state: null };
    const argv = ctlArgv(this.player, command);
    if (argv === null || !isMusicArgv(argv, this.home)) return refused;
    let result: ExecResult;
    try {
      result = await this.exec(argv, timeoutMs);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return error instanceof RelayRequestError && error.kind === 'timeout' ? { ok: false, message, timeout: true } : { ok: false, message };
    }
    const envelope = parseCtl(result.stdout);
    switch (envelope.kind) {
      case 'running':
        return { ok: true, state: envelope.state };
      case 'stopped':
        return { ok: true, state: null };
      case 'error':
        return envelope.code === 'nothing_playing' ? { ok: true, state: null } : { ok: false, message: envelope.message };
      default:
        return { ok: false, message: lastLine(result.stderr) ?? t(result.code === 0 ? 'native.music.no_answer' : 'native.music.failed') };
    }
  }

  /** Every exec goes through here, and only an argv `isMusicArgv` lets through. */
  private exec(argv: string[], timeoutMs: number): Promise<ExecResult> {
    if (this.home === null || !isMusicArgv(argv, this.home)) return Promise.reject(new Error(t('native.music.refused')));
    return this.host.exec({ cwd: this.home, argv: [...argv], timeoutMs });
  }
}

function runTimeout(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return CONTROL_TIMEOUT_MS;
  return Math.min(value, SLOW_TIMEOUT_MS);
}

function lastLine(text: string): string | null {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  return lines.length ? lines[lines.length - 1].trim() : null;
}
