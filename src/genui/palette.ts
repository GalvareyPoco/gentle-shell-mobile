import { colors } from '../theme';
import type { IconName } from '../ui/Icon';
import { themed } from '../theme/store';

export const COLORS = themed(() => ({
  blue: colors.info,
  green: colors.success,
  yellow: colors.warning,
  red: colors.danger,
  purple: colors.purple,
  teal: colors.teal,
  pink: colors.accent,
  gold: colors.champagne,
  gray: colors.muted,
} as const));

export type TintName = keyof typeof COLORS;

export function tintName(value: unknown): TintName | null {
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase();
  if (s in COLORS) return s as TintName;
  const synonyms: Record<string, TintName> = {
    orange: 'yellow',
    amber: 'yellow',
    violet: 'purple',
    indigo: 'purple',
    cyan: 'teal',
    aqua: 'teal',
    magenta: 'pink',
    rose: 'pink',
    grey: 'gray',
    slate: 'gray',
    neutral: 'gray',
  };
  return synonyms[s] ?? null;
}

export const color = (name: unknown, fallback: string = COLORS.pink): string => {
  const tint = tintName(name);
  return tint ? COLORS[tint] : fallback;
};

export const SERIES: string[] = themed(() => (['pink', 'blue', 'green', 'gold', 'purple', 'teal', 'red', 'yellow'] as const).map((n) => COLORS[n]));
export const seriesColor = (i: number): string => SERIES[i % SERIES.length];

const ALIASES: Record<string, string> = {
  lambda: 'square-function',
  function: 'square-function',
  fn: 'square-function',
  queue: 'layers',
  stream: 'layers',
  kafka: 'layers',
  api: 'server',
  service: 'server',
  cache: 'zap',
  redis: 'zap',
  db: 'database',
  postgres: 'database',
  sql: 'database',
  'user-group': 'users',
  team: 'users',
  people: 'users',
  person: 'user',
  actor: 'user',
  fingerprint: 'fingerprint-pattern',
  auth: 'fingerprint-pattern',
  phone: 'smartphone',
  mobile: 'smartphone',
  web: 'globe',
  browser: 'globe',
  internet: 'globe',
  storage: 'archive',
  bucket: 'archive',
  s3: 'archive',
  email: 'mail',
  chat: 'message-square',
  message: 'message-square',
  payment: 'credit-card',
  payments: 'credit-card',
  card: 'credit-card',
  cart: 'shopping-cart',
  k8s: 'container',
  kubernetes: 'container',
  docker: 'container',
  ai: 'sparkles',
  llm: 'sparkles',
  model: 'sparkles',
  worker: 'timer',
  job: 'timer',
  cron: 'timer',
  alert: 'triangle-alert',
  warning: 'triangle-alert',
  ok: 'circle-check',
  done: 'circle-check',
  check: 'circle-check',
  error: 'circle-x',
  fail: 'circle-x',
  failed: 'circle-x',
};

const APP_ICONS: Record<string, IconName> = {
  server: 'server',
  'server-cog': 'server',
  router: 'server',
  'hard-drive': 'server',
  inbox: 'inbox',
  settings: 'gear',
  'cloud-cog': 'gear',
  wrench: 'gear',
  hammer: 'gear',
  folder: 'folder',
  archive: 'folder',
  file: 'file',
  'file-text': 'file',
  'book-open': 'file',
  receipt: 'file',
  'circle-check': 'check',
  'shield-check': 'check',
  'circle-x': 'x',
  trash: 'x',
  'triangle-alert': 'error',
  bug: 'error',
  unplug: 'off',
  plug: 'clip',
  cable: 'clip',
  upload: 'up',
  'cloud-upload': 'up',
  'log-out': 'up',
  download: 'down',
  'cloud-download': 'down',
  'log-in': 'down',
  pause: 'stop',
};

export function lucideName(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return null;
  const n = name.trim().toLowerCase().replace(/[ _]/g, '-');
  return ALIASES[n] ?? n;
}

export function appIcon(name: unknown): IconName | null {
  const n = lucideName(name);
  return n ? (APP_ICONS[n] ?? null) : null;
}
