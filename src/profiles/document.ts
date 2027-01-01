import { t } from '../i18n';
import { routeName } from '../providers/names';
import { isIndexKey, PROTO_KEY } from '../settings/jsonSafety';

type Rec = Record<string, unknown>;

export const PROFILES_KIND = 'gentle-pi.agent_model_profiles';
export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export const ORCHESTRATOR = 'orchestrator';
const FAST_MODELS = ['gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna', 'gpt-6.1-sol', 'gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.3-astra'];

export type OrchestratorMode = 'organic' | 'full-delegation';

export interface Route {
  model: string | null;
  thinking: string | null;
  tier: string | null;
}

export type RoutePatch = Partial<Route>;

export interface Draft {
  routes: Record<string, RoutePatch>;
  mode?: OrchestratorMode;
  controlled?: boolean;
}

export const EMPTY_DRAFT: Draft = { routes: {} };

const isObject = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const hasOwn = (obj: Rec, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);
const own = (obj: Rec, key: string): unknown => (hasOwn(obj, key) ? obj[key] : undefined);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function isValidProfileName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) && name !== 'constructor' && name !== 'prototype';
}

function requireName(name: string): void {
  if (!isValidProfileName(name)) {
    throw new Error(t('native.profiles.invalid_name', { name: JSON.stringify(name) }));
  }
}

function requireOwnable(name: string, what: Named): void {
  if (name === PROTO_KEY) {
    throw new Error(t('native.profiles.proto_name', { what: namedWhat(what), name: JSON.stringify(name) }));
  }
}

type Named = 'agent' | 'profile';
const namedWhat = (what: Named) => t(what === 'agent' ? 'native.profiles.what_agent' : 'native.profiles.what_profile');

function requireOrderable(name: string, what: Named): void {
  if (isIndexKey(name)) {
    throw new Error(t('native.profiles.digit_name', { what: namedWhat(what), name: JSON.stringify(name) }));
  }
}

export function isModelId(value: string): boolean {
  const model = value.trim();
  return model.length > 0 && /^[A-Za-z0-9._~:@/+%-]+$/.test(model);
}

export const customInvalid = () => t('profiles.say.custom_invalid');

export function profileNames(doc: Rec): string[] {
  return isObject(doc.profiles) ? Object.keys(doc.profiles) : [];
}

export function profileOf(doc: Rec, name: string): Rec {
  const profiles = isObject(doc.profiles) ? doc.profiles : {};
  const profile = own(profiles, name);
  return isObject(profile) ? profile : {};
}

export function routeOf(entry: unknown): Route {
  if (typeof entry === 'string') return { model: isModelId(entry) ? entry.trim() : null, thinking: null, tier: null };
  if (!isObject(entry)) return { model: null, thinking: null, tier: null };
  const text = (k: string) => (typeof entry[k] === 'string' ? (entry[k] as string) : null);
  const level = (v: string | null) => (v && (THINKING_LEVELS as readonly string[]).includes(v) ? v : null);
  const model = text('model');
  const tier = text('tier');
  return { model: model && isModelId(model) ? model.trim() : null, thinking: level(text('thinking')) ?? level(text('effort')), tier: tier === 'standard' || tier === 'fast' ? tier : null };
}

export function workflowOf(doc: Rec, name: string): { mode: OrchestratorMode; controlled: boolean } {
  const found = isObject(doc.workflow) ? own(doc.workflow, name) : undefined;
  const entry = isObject(found) ? found : null;
  const mode = entry?.orchestratorMode === 'full-delegation' ? 'full-delegation' : 'organic';
  return { mode, controlled: entry?.controlledEngineering === true };
}

export function draftRoute(doc: Rec, name: string, draft: Draft, agent: string): Route {
  const stored = routeOf(profileOf(doc, name)[agent]);
  const patch = draft.routes[agent] ?? {};
  return {
    model: patch.model !== undefined ? patch.model : stored.model,
    thinking: patch.thinking !== undefined ? patch.thinking : stored.thinking,
    tier: patch.tier !== undefined ? patch.tier : stored.tier,
  };
}

const routingOfProfile = (profile: Rec): Record<string, Route> => Object.fromEntries(Object.entries(profile).map(([agent, entry]) => [agent, routeOf(entry)]));

export function profileRoutings(doc: Rec): [string, Record<string, Route>][] {
  if (!isObject(doc.profiles)) return [];
  return Object.entries(doc.profiles).flatMap(([name, profile]) => (isObject(profile) ? [[name, routingOfProfile(profile)] as [string, Record<string, Route>]] : []));
}

export function draftRouting(doc: Rec, name: string, draft: Draft): Record<string, Route> {
  const agents = new Set([...Object.keys(profileOf(doc, name)), ...Object.keys(draft.routes)]);
  return Object.fromEntries([...agents].map((agent) => [agent, draftRoute(doc, name, draft, agent)]));
}

export function draftWith(draft: Draft, now: Record<string, Route>, next: Record<string, Route>, keys: readonly string[]): Draft {
  const none: Route = { model: null, thinking: null, tier: null };
  const routes = { ...draft.routes };
  for (const key of keys) {
    const from = hasOwn(now, key) ? now[key] : none;
    const to = hasOwn(next, key) ? next[key] : none;
    const patch: RoutePatch = {};
    for (const field of ['model', 'thinking', 'tier'] as const) if (from[field] !== to[field]) patch[field] = to[field];
    if (Object.keys(patch).length) routes[key] = { ...routes[key], ...patch };
  }
  return { ...draft, routes };
}

export function changeCount(doc: Rec, name: string, draft: Draft): number {
  let count = 0;
  for (const agent of Object.keys(draft.routes)) {
    const stored = routeOf(profileOf(doc, name)[agent]);
    const next = draftRoute(doc, name, draft, agent);
    for (const field of ['model', 'thinking', 'tier'] as const) if (next[field] !== stored[field]) count += 1;
  }
  const workflow = workflowOf(doc, name);
  if (draft.mode !== undefined && draft.mode !== workflow.mode) count += 1;
  if (draft.controlled !== undefined && draft.controlled !== workflow.controlled) count += 1;
  return count;
}

function checkPatch(patch: RoutePatch): void {
  if (typeof patch.model === 'string' && !isModelId(patch.model)) throw new Error(customInvalid());
  if (typeof patch.thinking === 'string' && !(THINKING_LEVELS as readonly string[]).includes(patch.thinking)) throw new Error(t('native.profiles.unknown_effort', { value: patch.thinking }));
  if (typeof patch.tier === 'string' && patch.tier !== 'standard' && patch.tier !== 'fast') throw new Error(t('native.profiles.unknown_tier', { value: patch.tier }));
}

export function applyDraft(doc: Rec, name: string, draft: Draft): Rec {
  const next = clone(doc);
  if (!isObject(next.profiles)) return next;
  const profiles = next.profiles;
  if (!Object.prototype.hasOwnProperty.call(profiles, name)) throw new Error(t('native.profiles.no_such', { name }));
  if (!isObject(profiles[name])) throw new Error(t('native.profiles.not_routing', { name }));
  const profile = profiles[name] as Rec;
  for (const [agent, patch] of Object.entries(draft.routes)) {
    checkPatch(patch);
    const stored = routeOf(profileOf(doc, name)[agent]);
    const changes = (['model', 'thinking', 'tier'] as const).filter((f) => patch[f] !== undefined && patch[f] !== stored[f]);
    if (!changes.length) continue;
    const existed = hasOwn(profile, agent);
    const raw = existed ? profile[agent] : undefined;
    if (!existed) {
      requireOwnable(agent, 'agent');
      requireOrderable(agent, 'agent');
    }
    const entry: Rec = typeof raw === 'string' ? { model: raw } : isObject(raw) ? raw : {};
    for (const field of changes) {
      const value = patch[field];
      if (field === 'thinking') delete entry.effort;
      if (value === null) delete entry[field];
      else entry[field] = field === 'model' ? (value as string).trim() : value;
    }
    if (Object.keys(entry).length === 0) {
      if (existed) delete profile[agent];
    } else {
      profile[agent] = entry;
    }
  }
  const stored = workflowOf(doc, name);
  const mode = draft.mode ?? stored.mode;
  const controlled = draft.controlled ?? stored.controlled;
  if (mode !== stored.mode || controlled !== stored.controlled) putWorkflow(next, name, mode, controlled);
  return next;
}

function putWorkflow(doc: Rec, name: string, mode: OrchestratorMode, controlled: boolean): void {
  const meaningful = mode !== 'organic' || controlled;
  const map = isObject(doc.workflow) ? doc.workflow : null;
  if (!meaningful) {
    if (!map) return;
    delete map[name];
    if (Object.keys(map).length === 0) delete doc.workflow;
    return;
  }
  const workflow = map ?? (doc.workflow = {} as Rec);
  const current = own(workflow, name);
  const entry: Rec = isObject(current) ? current : {};
  entry.orchestratorMode = mode;
  if (controlled) entry.controlledEngineering = true;
  else delete entry.controlledEngineering;
  (workflow as Rec)[name] = entry;
}

export function validateDocument(doc: Rec): string | null {
  if (doc.kind !== PROFILES_KIND) return t('native.profiles.doc_kind', { kind: PROFILES_KIND });
  if (doc.version !== 1) return t('native.profiles.doc_version');
  if (!isObject(doc.profiles)) return t('native.profiles.doc_no_profiles');
  if (doc.active !== undefined && (typeof doc.active !== 'string' || !hasOwn(doc.profiles, doc.active))) return t('native.profiles.doc_active');
  return null;
}

export function documentToSave(doc: Rec, name: string, draft: Draft): string {
  const next = applyDraft(doc, name, draft);
  const problem = validateDocument(next);
  if (problem) throw new Error(problem);
  return JSON.stringify(next);
}

export function newProfile(doc: Rec, name: string): Rec {
  if (!name.trim()) throw new Error(t('profiles.name.no_name_new'));
  requireName(name);
  if (profileNames(doc).includes(name)) throw new Error(t('native.profiles.exists', { name }));
  requireOrderable(name, 'profile');
  const next = clone(doc);
  (next.profiles as Rec)[name] = {};
  return next;
}

export function duplicateProfile(doc: Rec, from: string, to: string): Rec {
  const name = to.trim() || `${from}-copy`;
  requireName(from);
  if (!profileNames(doc).includes(from)) throw new Error(t('native.profiles.no_such', { name: from }));
  const next = newProfile(doc, name);
  (next.profiles as Rec)[name] = clone(profileOf(doc, from));
  const workflow = workflowOf(doc, from);
  if (workflow.mode !== 'organic' || workflow.controlled) {
    const source = (doc.workflow as Rec)[from] as Rec;
    if (!isObject(next.workflow)) next.workflow = {};
    (next.workflow as Rec)[name] = clone(source);
  }
  return next;
}

function renameKey(obj: Rec, from: string, to: string): Rec {
  const next: Rec = {};
  for (const [key, value] of Object.entries(obj)) {
    if (key === to) continue;
    next[key === from ? to : key] = value;
  }
  return next;
}

export function renameProfile(doc: Rec, from: string, to: string): Rec {
  const name = to.trim();
  if (!name) throw new Error(`${t('profiles.name.no_name_rename_prefix')}${from}${t('profiles.name.no_name_rename_suffix')}`);
  requireName(from);
  if (!profileNames(doc).includes(from)) throw new Error(t('native.profiles.no_such', { name: from }));
  requireName(name);
  if (profileNames(doc).includes(name)) throw new Error(t('native.profiles.exists', { name }));
  requireOrderable(name, 'profile');
  const next = clone(doc);
  next.profiles = renameKey(next.profiles as Rec, from, name);
  if (isObject(next.workflow)) {
    const workflow = renameKey(next.workflow, from, name);
    if (Object.keys(workflow).length) next.workflow = workflow;
    else delete next.workflow;
  }
  if (next.active === from) next.active = name;
  return next;
}

export function deleteProfile(doc: Rec, name: string): Rec {
  requireName(name);
  if (!profileNames(doc).includes(name)) throw new Error(t('native.profiles.no_such', { name }));
  if (doc.active === name) throw new Error(`${t('profiles.delete.active_prefix')} ${name}${t('profiles.delete.active_suffix')}`);
  const next = clone(doc);
  delete (next.profiles as Rec)[name];
  if (isObject(next.workflow)) {
    delete next.workflow[name];
    if (Object.keys(next.workflow).length === 0) delete next.workflow;
  }
  return next;
}

export function normalizeEntry(value: unknown): Rec | null {
  if (typeof value === 'string') return isModelId(value) ? { model: value.trim() } : null;
  if (!isObject(value)) return null;
  const route = routeOf(value);
  if (!route.model && !route.thinking && !route.tier) return Object.keys(value).length === 0 ? {} : null;
  const entry: Rec = {};
  if (route.model) entry.model = route.model;
  if (route.thinking) entry.thinking = route.thinking;
  if (route.tier) entry.tier = route.tier;
  return entry;
}

export function isSafeAgentName(name: string): boolean {
  return /^[A-Za-z0-9._:@/+%-]+$/.test(name);
}

export function normalizeRouting(value: unknown): Rec | null {
  if (!isObject(value)) return null;
  const routing: Rec = {};
  for (const [agent, raw] of Object.entries(value)) {
    if (!isSafeAgentName(agent)) continue;
    requireOwnable(agent, 'agent');
    const entry = normalizeEntry(raw);
    if (entry) routing[agent] = entry;
  }
  return routing;
}

export function seedDocument(models: Rec | null): Rec {
  const saved: Rec = {};
  for (const [agent, raw] of Object.entries(models ?? {})) {
    requireOwnable(agent, 'agent');
    const entry = normalizeEntry(raw);
    if (entry) saved[agent] = entry;
  }
  const current = normalizeRouting(saved) ?? {};
  for (const agent of Object.keys(current)) requireOrderable(agent, 'agent');
  const doc: Rec = { kind: PROFILES_KIND, version: 1, profiles: { current } };
  if (Object.keys(current).length > 0) doc.active = 'current';
  return doc;
}

export interface ProfileChange {
  from: string;
  to?: string;
  before: Rec;
  sent: Rec;
}

function meaningOf(doc: Rec, name: string): string | null {
  if (!isObject(doc.profiles)) return null;
  const routing = normalizeRouting(own(doc.profiles, name));
  if (!routing) return null;
  const { mode, controlled } = workflowOf(doc, name);
  return JSON.stringify([Object.keys(routing).sort().map((agent) => [agent, routing[agent]]), mode, controlled]);
}

export function whatBecame({ from, to, before, sent }: ProfileChange, stored: Rec): 'done' | 'not_done' | 'unknown' {
  if (validateDocument(stored) !== null) return 'unknown';
  const names = profileNames(stored);
  try {
    const was = meaningOf(before, from);
    if (was === null) return 'unknown';
    if (names.includes(from)) return meaningOf(stored, from) === was && (to === undefined || !names.includes(to)) ? 'not_done' : 'unknown';
    if (to !== undefined) return names.includes(to) && meaningOf(stored, to) === meaningOf(sent, to) ? 'done' : 'unknown';
    const known = profileNames(before);
    return names.some((name) => !known.includes(name) && meaningOf(stored, name) === was) ? 'unknown' : 'done';
  } catch {
    return 'unknown';
  }
}

export const FALLBACKS_KIND = 'gentle-pi.profile_model_fallbacks';

export function followedFallbacks(root: Rec, from: string, to?: string): Rec | null {
  if (root.kind !== FALLBACKS_KIND || root.version !== 1 || !isObject(root.profiles)) return null;
  if (!Object.prototype.hasOwnProperty.call(root.profiles, from)) return null;
  const next = clone(root);
  const profiles = next.profiles as Rec;
  const chains = profiles[from];
  delete profiles[from];
  if (to !== undefined) {
    requireOwnable(to, 'profile');
    profiles[to] = chains;
  }
  return next;
}

export function supportsFast(model: string | null): boolean {
  if (!model) return false;
  const at = model.indexOf('/');
  if (at < 0) return false;
  return ['openai', 'openai-codex'].includes(model.slice(0, at)) && FAST_MODELS.includes(model.slice(at + 1));
}

export function formatSelection(route: Route): string {
  if (!route.model) return route.thinking ? `inherit · ${route.thinking}` : 'inherit';
  return [routeName(route.model), route.thinking, route.tier === 'fast' ? 'Fast' : route.tier === 'standard' ? 'Standard' : null].filter(Boolean).join(' · ');
}
