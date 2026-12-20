// `exec` runs any program, so this is a closed allow-list: callers name an `UpdateCommand`, never
// an argv.

import { t } from '../i18n';
import type { Capabilities } from '../relay/capabilities';
import { RelayRequestError } from '../relay/client';
import type { Folder } from '../relay/protocol';
import type { ExecRequest, ExecResult } from '../relay/tools';

export interface UpdateHost {
  readonly capabilities: Capabilities;
  exec(request: ExecRequest): Promise<ExecResult>;
  browse(path: string): Promise<Folder>;
}

export type UpdateCommand = 'upgrade' | 'update';

export const UPDATE_PROGRAM = 'gentle-shell';

const ALLOWED: Readonly<Record<UpdateCommand, readonly string[]>> = Object.freeze({
  upgrade: Object.freeze([UPDATE_PROGRAM, 'upgrade']),
  update: Object.freeze([UPDATE_PROGRAM, 'update']),
});

/** The longest the relay lets an `exec` run: an upgrade can take minutes. */
export const UPDATE_TIMEOUT_MS = 600000;

function isCommand(value: unknown): value is UpdateCommand {
  return value === 'upgrade' || value === 'update';
}

export function updateArgv(command: unknown): string[] | null {
  return isCommand(command) ? [...ALLOWED[command]] : null;
}

export function isUpdateArgv(argv: unknown): boolean {
  if (!Array.isArray(argv) || argv.length !== 2 || !argv.every((arg) => typeof arg === 'string')) return false;
  return Object.values(ALLOWED).some((allowed) => allowed[0] === argv[0] && allowed[1] === argv[1]);
}

export interface Confirmation {
  readonly command: UpdateCommand;
}

const confirmations = new WeakSet<Confirmation>();

export function confirmUpdate(command: UpdateCommand): Confirmation {
  if (!isCommand(command)) throw new Error(t('native.updates.refused'));
  const confirmation: Confirmation = Object.freeze({ command });
  confirmations.add(confirmation);
  return confirmation;
}

/**
 * How a run ended: `ok` when the program exited 0, with its output (stdout then stderr, as the
 * desktop reads it); `refused` when nothing was sent; `timeout` when the relay stopped waiting (it
 * may still run there).
 */
export type UpdateRun = { ok: true; text: string } | { ok: false; text: string; refused?: true; timeout?: true };

export async function runUpdate(host: UpdateHost, confirmation: Confirmation): Promise<UpdateRun> {
  const refused: UpdateRun = { ok: false, refused: true, text: t('native.updates.refused') };
  if (!confirmation || typeof confirmation !== 'object' || !confirmations.delete(confirmation)) return refused;
  const argv = updateArgv(confirmation.command);
  if (argv === null || !isUpdateArgv(argv) || !host.capabilities.exec) return refused;
  let cwd: string;
  try {
    cwd = (await host.browse('~')).path;
  } catch (error) {
    return { ok: false, text: error instanceof Error ? error.message : String(error) };
  }
  if (!cwd) return refused;
  let result: ExecResult;
  try {
    result = await host.exec({ cwd, argv, timeoutMs: UPDATE_TIMEOUT_MS });
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return error instanceof RelayRequestError && error.kind === 'timeout' ? { ok: false, text, timeout: true } : { ok: false, text };
  }
  const text = `${result.stdout}${result.stderr}`;
  return result.code === 0 ? { ok: true, text } : { ok: false, text };
}
