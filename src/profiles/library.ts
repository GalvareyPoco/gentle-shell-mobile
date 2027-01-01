import { ORCHESTRATOR, THINKING_LEVELS, type Route } from './document';

export type Routing = Record<string, Route>;
export type NamedRouting = readonly [name: string, routing: Routing];
export type Levels = (model: string | null) => readonly string[] | null;
export type Folds = ReadonlyMap<string | null, boolean>;
export type Shared = { same: string | null } | 'mixed';
export type Job = 'orchestrator' | 'explore' | 'build' | 'verify' | 'review' | 'judges' | 'other';

export interface JobAgents {
  job: Job;
  agents: string[];
}

export interface ProfileGroup {
  word: string | null;
  profiles: number[];
  folds: boolean;
}

export type GroupRow = { kind: 'group'; word: string | null; count: number; open: boolean; folds: boolean };
export type LibraryRow = { kind: 'in-use' } | GroupRow | { kind: 'profile'; index: number };

const GROUPED_FROM = 10;
const OPEN_UP_TO = 8;
const TWO_PANES = 800;

const NO_ROUTE: Route = { model: null, thinking: null, tier: null };
const routeIn = (routing: Routing, agent: string): Route => (Object.prototype.hasOwnProperty.call(routing, agent) ? routing[agent] : NO_ROUTE);

export function matchingProfiles(profiles: readonly NamedRouting[], query: string): number[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return profiles.flatMap(([name, routing], index) => {
    const fields = [name, ...Object.values(routing).flatMap((route) => [route.model ?? '', route.thinking ?? ''])].map((field) => field.toLowerCase());
    return words.every((word) => fields.some((field) => field.includes(word))) ? [index] : [];
  });
}

const firstWord = (name: string) => name.split(/[-_./ ]/)[0].toLowerCase();

export function groupProfiles(names: readonly string[]): ProfileGroup[] {
  const members = new Map<string, number[]>();
  names.forEach((name, index) => {
    const word = firstWord(name);
    members.set(word, [...(members.get(word) ?? []), index]);
  });
  const shared = names.length < GROUPED_FROM ? [] : [...members].filter(([, profiles]) => profiles.length > 1);
  const groups: ProfileGroup[] = shared.map(([word, profiles]) => ({ word, profiles, folds: true }));
  const grouped = new Set(groups.flatMap((group) => group.profiles));
  const rest = names.map((_, index) => index).filter((index) => !grouped.has(index));
  if (rest.length) groups.push({ word: null, profiles: rest, folds: groups.length > 0 });
  return groups;
}

export const startsFolded = (group: ProfileGroup): boolean => group.folds && group.profiles.length > OPEN_UP_TO;

const isFolded = (group: ProfileGroup, folds: Folds) => group.folds && (folds.get(group.word) ?? startsFolded(group));

export function inUse(names: readonly string[], session: string | null, active: string | null, repo: string | null): string[] {
  return [...new Set([session, active, repo])].filter((name): name is string => name !== null && names.includes(name));
}

export function libraryRows(profiles: readonly NamedRouting[], query: string, used: readonly string[], folds: Folds): LibraryRow[] {
  const searching = query.trim() !== '';
  const names = profiles.map(([name]) => name);
  const rows: LibraryRow[] = [];
  let shown = matchingProfiles(profiles, query);
  if (!searching && used.length) {
    rows.push({ kind: 'in-use' }, ...used.map((name) => ({ kind: 'profile' as const, index: names.indexOf(name) })).filter((row) => row.index >= 0));
    shown = shown.filter((index) => !used.includes(names[index]));
  }
  const listed = new Set(shown);
  for (const group of groupProfiles(names)) {
    const members = group.profiles.filter((index) => listed.has(index));
    if (!members.length) continue;
    const open = searching || !isFolded(group, folds);
    rows.push({ kind: 'group', word: group.word, count: members.length, open, folds: group.folds });
    if (open) rows.push(...members.map((index) => ({ kind: 'profile' as const, index })));
  }
  return rows;
}

export function switchRows(profiles: readonly NamedRouting[], query: string, used: readonly string[]): LibraryRow[] {
  const open = new Map(groupProfiles(profiles.map(([name]) => name)).map((group) => [group.word, false]));
  return libraryRows(profiles, query, used, open);
}

export function revealFolds(names: readonly string[], used: readonly string[], folds: Folds, name: string): Folds {
  if (used.includes(name)) return folds;
  const group = groupProfiles(names).find((g) => g.profiles.includes(names.indexOf(name)));
  return group && isFolded(group, folds) ? new Map(folds).set(group.word, false) : folds;
}

export function libraryListWidth(width: number): number | null {
  return width >= TWO_PANES ? Math.min(320, Math.max(240, width * 0.27)) : null;
}

const JOB_AGENTS: readonly (readonly [Job, readonly string[]])[] = [
  ['orchestrator', [ORCHESTRATOR]],
  ['explore', ['gentle-ai-explore']],
  ['build', ['gentle-ai-worker', 'jd-fix-agent']],
  ['verify', ['gentle-ai-verify']],
  ['review', ['review-risk', 'review-reliability', 'review-resilience', 'review-readability', 'review-refuter', 'review-validator']],
  ['judges', ['jd-judge-a', 'jd-judge-b']],
];
const SHIPPED = new Set(JOB_AGENTS.flatMap(([, agents]) => agents));

export const isReview = (agent: string): boolean => agent.startsWith('review-');

export const canReview = (model: string): boolean => !model.startsWith('antigravity/');

export function agentJobs(names: readonly string[]): JobAgents[] {
  const jobs: JobAgents[] = JOB_AGENTS.map(([job, agents]) => ({ job, agents: agents.filter((agent) => agent === ORCHESTRATOR || names.includes(agent)) }));
  jobs.push({ job: 'other', agents: names.filter((name) => !SHIPPED.has(name)) });
  return jobs.filter(({ agents }) => agents.length > 0);
}

export const takesEffort = (draft: Routing, agent: string): boolean => agent !== ORCHESTRATOR || routeIn(draft, agent).model !== null;

function shared(values: readonly (string | null)[]): Shared {
  const first = values[0] ?? null;
  return values.every((value) => value === first) ? { same: first } : 'mixed';
}

export const sharedModel = (draft: Routing, agents: readonly string[]): Shared => shared(agents.map((agent) => routeIn(draft, agent).model));

export const sharedThinking = (draft: Routing, agents: readonly string[]): Shared =>
  shared(agents.filter((agent) => takesEffort(draft, agent)).map((agent) => routeIn(draft, agent).thinking));

const alike = (a: Route, b: Route) => a.model === b.model && a.thinking === b.thinking && (a.tier === 'fast') === (b.tier === 'fast');

export function jobRoute(draft: Routing, agents: readonly string[]): { entry: Route; differ: number } {
  const routes = agents.map((agent) => routeIn(draft, agent));
  let entry = NO_ROUTE;
  let most = 0;
  for (const route of routes) {
    const same = routes.filter((other) => alike(route, other)).length;
    if (same > most) [entry, most] = [route, same];
  }
  return { entry, differ: routes.length - most };
}

const withoutStrayTier = (route: Route): Route => (route.model === null && route.thinking === null ? NO_ROUTE : route);

export function setModel(draft: Routing, agents: readonly string[], model: string | null, levels: Levels): Routing {
  const next = new Map(Object.entries(draft));
  const supported = levels(model);
  for (const agent of agents) {
    if (agent === ORCHESTRATOR && model === null) {
      next.delete(agent);
      continue;
    }
    const route = routeIn(draft, agent);
    const changed = route.model !== model;
    const thinking = changed && route.thinking !== null && supported ? clampLevel(route.thinking, supported) : route.thinking;
    next.set(agent, withoutStrayTier({ model, thinking, tier: changed ? null : route.tier }));
  }
  return Object.fromEntries(next);
}

export function setThinking(draft: Routing, agents: readonly string[], level: string | null, levels: Levels): Routing {
  const next = new Map(Object.entries(draft));
  for (const agent of agents) {
    if (!takesEffort(draft, agent)) continue;
    const route = routeIn(draft, agent);
    const supported = levels(route.model);
    next.set(agent, withoutStrayTier({ ...route, thinking: level !== null && supported ? clampLevel(level, supported) : level }));
  }
  return Object.fromEntries(next);
}

const offering = (draft: Routing, agents: readonly string[], offers: (model: string) => boolean) =>
  agents.filter((agent) => {
    const { model } = routeIn(draft, agent);
    return model !== null && offers(model);
  });

export function setFast(draft: Routing, stored: Routing, agents: readonly string[], on: boolean, offers: (model: string) => boolean): Routing {
  const next = new Map(Object.entries(draft));
  for (const agent of offering(draft, agents, offers)) {
    const saved = routeIn(stored, agent).tier;
    next.set(agent, { ...routeIn(draft, agent), tier: on ? 'fast' : saved === 'fast' ? 'standard' : saved });
  }
  return Object.fromEntries(next);
}

export function fastState(draft: Routing, agents: readonly string[], offers: (model: string) => boolean): boolean | null {
  const those = offering(draft, agents, offers);
  return those.length ? those.every((agent) => routeIn(draft, agent).tier === 'fast') : null;
}

export function rowLevels(draft: Routing, agents: readonly string[], levels: Levels): string[] {
  const supported = agents.filter((agent) => takesEffort(draft, agent)).map((agent) => levels(routeIn(draft, agent).model));
  return THINKING_LEVELS.filter((level) => supported.some((own) => own === null || own.includes(level)));
}

export function thinkingLevels(model: Record<string, unknown>): string[] {
  if (model.reasoning !== true) return ['off'];
  const map = (model.thinkingLevelMap && typeof model.thinkingLevelMap === 'object' ? model.thinkingLevelMap : {}) as Record<string, unknown>;
  return THINKING_LEVELS.filter((level) => (map[level] === undefined ? level !== 'xhigh' && level !== 'max' : map[level] !== null));
}

export function modelEfforts(data: unknown): ReadonlyMap<string, readonly string[]> {
  const models = (data as { models?: unknown } | null | undefined)?.models;
  const known = (Array.isArray(models) ? models : []).filter((m): m is Record<string, unknown> => !!m && typeof m === 'object');
  return new Map(known.map((m) => [`${String(m.provider)}/${String(m.id)}`, thinkingLevels(m)]));
}

export function clampLevel(level: string, supported: readonly string[]): string {
  if (supported.includes(level)) return level;
  const all: readonly string[] = THINKING_LEVELS;
  const at = Math.max(0, all.indexOf(level));
  return [...all.slice(at + 1), ...all.slice(0, at).reverse()].find((other) => supported.includes(other)) ?? supported[0] ?? 'off';
}
