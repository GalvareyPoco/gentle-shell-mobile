import type { ToolCore } from './client';
import { parseTerminals, type TerminalEntry } from './tools';

export async function openTerminal(relay: Pick<ToolCore, 'tool'>, cwd: string, rows: number, cols: number): Promise<string> {
  const answer = await relay.tool('terminal_open', { cwd, rows, cols });
  return String(answer.terminal ?? '');
}

export async function listTerminals(relay: Pick<ToolCore, 'tool'>): Promise<TerminalEntry[]> {
  return parseTerminals(await relay.tool('terminal_list', {}));
}

export async function attachTerminal(relay: Pick<ToolCore, 'tool'>, terminal: string): Promise<void> {
  await relay.tool('terminal_attach', { terminal });
}

export async function closeTerminal(relay: Pick<ToolCore, 'tool'>, terminal: string): Promise<void> {
  await relay.tool('terminal_close', { terminal });
}

export function sendTerminalInput(relay: Pick<ToolCore, 'notice'>, terminal: string, data: string): void {
  relay.notice('terminal_input', { terminal, data });
}

export function resizeTerminal(relay: Pick<ToolCore, 'notice'>, terminal: string, rows: number, cols: number): void {
  relay.notice('terminal_resize', { terminal, rows, cols });
}
