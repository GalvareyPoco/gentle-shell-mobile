import { t } from '../i18n';

export interface SlashCommand {
  name: string;
  description: string;
  source: string;
}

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
  if (!query) return [...commands];
  const rank = (name: string) => (name === query ? 0 : name.startsWith(query) ? 1 : 2);
  return commands.filter((c) => c.name.includes(query)).sort((a, b) => rank(a.name) - rank(b.name));
}

const CLOSES_TAB = ['exit', 'quit'];

export const closesTab = (text: string): boolean => CLOSES_TAB.some((name) => text.trim() === `/${name}`);

const RELOAD = 'reload';

export const reloads = (text: string): boolean => text.trim() === `/${RELOAD}`;

export function menuCommands(commands: readonly SlashCommand[], canClose: boolean, canReload = false): SlashCommand[] {
  const own = [...CLOSES_TAB, RELOAD];
  return [
    ...commands.filter((c) => !own.includes(c.name)),
    ...(canReload ? [{ name: RELOAD, description: t('session.builtins.reload'), source: 'app' }] : []),
    ...(canClose ? CLOSES_TAB.map((name) => ({ name, description: t('native.layout.close_why'), source: 'app' })) : []),
  ];
}

export const insertion = (name: string): string => `/${name} `;
