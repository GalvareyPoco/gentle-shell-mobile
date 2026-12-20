export interface SlashCommand {
  name: string;
  description: string;
  source: string;
}

/** Commands that are channels, not something to type: never offered. */
const HIDDEN = new Set(['gentle:desktop', 'gentle-ui:event']);

export function parseCommands(record: unknown): SlashCommand[] {
  const data = (record as { data?: { commands?: unknown } } | null)?.data;
  const list = Array.isArray(data?.commands) ? data.commands : [];
  return list
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object' && typeof (c as Record<string, unknown>).name === 'string')
    .filter((c) => !HIDDEN.has(c.name as string))
    .map((c) => ({
      name: c.name as string,
      description: typeof c.description === 'string' ? c.description : '',
      source: typeof c.source === 'string' ? c.source : '',
    }));
}

/** A command name that is safe to send as `/name`: no arguments, lines, shell marks or invisible characters. */
const PLAIN_NAME = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
export const NAME_LIMIT = 64;

export function commandName(raw: string): string | null {
  const name = raw.trim().replace(/^\/+/, '').split(/\s/)[0] ?? '';
  return name.length <= NAME_LIMIT && PLAIN_NAME.test(name) ? name : null;
}

export function slashQuery(text: string): string | null {
  if (!text.startsWith('/')) return null;
  const query = text.slice(1);
  return /\s/.test(query) ? null : query;
}

export function slashMatches(text: string, commands: readonly SlashCommand[]): SlashCommand[] {
  const query = slashQuery(text);
  if (query === null) return [];
  return commands.filter((c) => c.name.includes(query));
}

export const insertion = (name: string): string => `/${name} `;
