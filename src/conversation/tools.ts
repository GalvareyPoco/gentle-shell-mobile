import type { ToolItem } from './types';

type Rec = Record<string, unknown>;

export interface ToolSummary {
  title: string;
  subject: string;
  added: number | null;
  removed: number | null;
}

/** Rust's `str::lines`: a trailing line break ends the last line, `\r\n` counts as one. */
function lines(text: string): string[] {
  if (text === '') return [];
  const out = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (text.endsWith('\n')) out.pop();
  return out;
}

export function firstLine(text: string, max: number): string {
  const all = lines(text);
  const line = all[0] ?? '';
  const chars = [...line];
  if (chars.length > max) return `${chars.slice(0, max).join('')}…`;
  return all.length > 1 ? `${line} …` : line;
}

export function diffCounts(diff: string): [number, number] {
  let added = 0;
  let removed = 0;
  for (const line of lines(diff)) {
    if (line.startsWith('+')) added++;
    else if (line.startsWith('-')) removed++;
  }
  return [added, removed];
}

export function summarize(name: string, args: Rec, details: unknown): ToolSummary {
  const arg = (key: string) => (typeof args[key] === 'string' ? (args[key] as string) : '');
  const number = (key: string) => (typeof args[key] === 'number' ? String(args[key]) : null);
  let title: string;
  let subject: string;
  switch (name) {
    case 'bash':
      [title, subject] = ['Bash', firstLine(arg('command'), 120)];
      break;
    case 'edit':
      [title, subject] = ['Edit', arg('path')];
      break;
    case 'write':
      [title, subject] = ['Write', arg('path')];
      break;
    case 'read':
      [title, subject] = ['Read', arg('path')];
      break;
    case 'grep':
      [title, subject] = ['Grep', arg('pattern')];
      break;
    case 'find':
      [title, subject] = ['Find', arg('pattern')];
      break;
    case 'ls':
      [title, subject] = ['List', arg('path')];
      break;
    case 'todo':
      [title, subject] = ['Todo', arg('action')];
      break;
    case 'browser': {
      const head = [arg('op'), arg('tab')].filter(Boolean).join(' ');
      const detail = ['url', 'target', 'js', 'text'].map(arg).find(Boolean);
      [title, subject] = ['Browser', firstLine(detail ? `${head} · ${detail}` : head, 120)];
      break;
    }
    case 'screen': {
      const head = [arg('op'), number('window')].filter((s): s is string => !!s).join(' ');
      const command = Array.isArray(args.command) ? args.command.filter((w): w is string => typeof w === 'string').join(' ') : null;
      const x = number('x');
      const y = number('y');
      const point = x != null && y != null ? `${x},${y}` : null;
      const detail = [command, point, arg('text'), arg('keys'), arg('app')].find((s): s is string => !!s);
      [title, subject] = ['Screen', firstLine(detail ? `${head} · ${detail}` : head, 120)];
      break;
    }
    default: {
      const words = name.replace(/_/g, ' ');
      const known = ['path', 'command', 'query', 'url', 'pattern', 'prompt', 'task'].map((k) => args[k]).find((v): v is string => typeof v === 'string');
      return { title: words.charAt(0).toUpperCase() + words.slice(1), subject: known != null ? firstLine(known, 120) : '', added: null, removed: null };
    }
  }
  let added: number | null = null;
  let removed: number | null = null;
  const diff = (details as { diff?: unknown } | null)?.diff;
  if (name === 'edit' && typeof diff === 'string') [added, removed] = diffCounts(diff);
  if (name === 'write' && typeof args.content === 'string') added = lines(args.content).length;
  return { title, subject, added, removed };
}

const LANGUAGES: Record<string, string> = {
  rs: 'rust',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  md: 'markdown',
  mdx: 'markdown',
  json: 'json',
  jsonl: 'json',
  jsonc: 'json',
  toml: 'toml',
  yaml: 'yaml',
  yml: 'yaml',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  fish: 'bash',
  go: 'go',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  java: 'java',
  rb: 'ruby',
  lua: 'lua',
  c: 'c',
  h: 'c',
  cc: 'c++',
  cpp: 'c++',
  cxx: 'c++',
  hpp: 'c++',
  cs: 'c#',
  css: 'css',
  scss: 'css',
  html: 'html',
  htm: 'html',
  sql: 'sql',
};

export function languageForPath(path: string): string | null {
  const file = path.split(/[/\\]/).pop() ?? path;
  const dot = file.lastIndexOf('.');
  if (dot < 0) return null;
  return LANGUAGES[file.slice(dot + 1).toLowerCase()] ?? null;
}

export function commandLanguage(command: string): string {
  const first = command.split(/\s+/).find(Boolean) ?? '';
  const program = first.split('/').pop() ?? first;
  if (program.startsWith('python')) return 'python';
  if (program === 'node' || program === 'bun' || program === 'deno') return 'javascript';
  if (program === 'ruby') return 'ruby';
  return 'bash';
}

const COMMAND_TOOLS = new Set(['bash', 'bash_background', 'monitor', 'codemode']);

export function cardHead(item: ToolItem): { title: string; subject: string; chip: string | null; added: number | null; removed: number | null } {
  const args = item.args || {};
  const arg = (key: string) => (typeof args[key] === 'string' && (args[key] as string).trim() ? (args[key] as string) : null);
  const summary = summarize(item.name, args, item.details);
  const commandLike = COMMAND_TOOLS.has(item.name);
  let chip: string | null = null;
  if (item.name === 'bash' || item.name === 'bash_background' || item.name === 'monitor') chip = commandLanguage(arg('command') ?? '');
  else if (item.name === 'codemode') chip = arg('language') ?? 'code';
  else if (item.name === 'read' || item.name === 'edit' || item.name === 'write') chip = languageForPath(arg('path') ?? '');
  else if (item.name.startsWith('subagent')) chip = arg('agent');
  const description = arg('description');
  const title = description && commandLike ? firstLine(description, 80) : summary.title;
  const input = item.name === 'codemode' ? (arg('code') ?? arg('command')) : commandLike ? arg('command') : null;
  const subject = commandLike ? (input != null ? firstLine(input, 120) : summary.subject) : summary.subject;
  if (chip && chip.toLowerCase() === title.toLowerCase()) chip = null;
  return { title, subject, chip, added: summary.added, removed: summary.removed };
}

export function runningToolLabel(item: ToolItem): string {
  const s = summarize(item.name, item.args || {}, item.details);
  return s.subject ? `${s.title} ${firstLine(s.subject, 60)}` : s.title;
}
