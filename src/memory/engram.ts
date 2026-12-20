import { t } from '../i18n';
import type { EngramAnswer, EngramRead } from '../relay/tools';

export const RECENT_PAGE = 60;
export const SEARCH_LIMIT = 40;

export interface Observation {
  id: number;
  type: string;
  title: string;
  content: string;
  project: string | null;
  scope: string;
  topicKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  name: string;
  memories: number;
}

export function readFor({ query, project, shown }: { query: string; project: string | null; shown: number }): EngramRead {
  const q = query.trim();
  const scope = project === null ? {} : { project };
  return q ? { kind: 'search', q, ...scope, limit: SEARCH_LIMIT } : { kind: 'recent', ...scope, limit: shown + 1 };
}

export function engramBody(answer: EngramAnswer): unknown {
  if (!('body' in answer) || answer.body === undefined) throw new Error(`${t('memory.error.answered_prefix')} ${answer.status} ${t('memory.error.without_json')}`);
  if (answer.status < 200 || answer.status >= 300) {
    const error = (answer.body as { error?: unknown } | null)?.error;
    throw new Error(typeof error === 'string' && error ? error : `${t('memory.error.answered_prefix')} ${answer.status}`);
  }
  return answer.body;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const maybe = (value: unknown) => (typeof value === 'string' ? value : null);

export function parseObservation(value: unknown): Observation | null {
  if (!value || typeof value !== 'object') return null;
  const o = value as Record<string, unknown>;
  if (typeof o.id !== 'number' || !Number.isInteger(o.id)) return null;
  return {
    id: o.id,
    type: text(o.type),
    title: text(o.title),
    content: text(o.content),
    project: maybe(o.project),
    scope: text(o.scope),
    topicKey: maybe(o.topic_key),
    createdAt: text(o.created_at),
    updatedAt: text(o.updated_at),
  };
}

export function parseObservations(body: unknown): Observation[] {
  return Array.isArray(body) ? body.map(parseObservation).filter((o): o is Observation => o !== null) : [];
}

export function parseProjects(body: unknown): ProjectSummary[] {
  const list = (body as { projects?: unknown } | null)?.projects;
  if (!Array.isArray(list)) return [];
  return list
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).name === 'string' && (p as Record<string, unknown>).name !== '')
    .map((p) => ({ name: p.name as string, memories: typeof p.observation_count === 'number' ? p.observation_count : 0 }))
    .sort((a, b) => b.memories - a.memories || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function parseCurrentProject(body: unknown): string | null {
  const project = (body as { project?: unknown } | null)?.project;
  return typeof project === 'string' && project ? project : null;
}
