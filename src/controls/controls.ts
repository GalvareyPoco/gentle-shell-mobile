import { t } from '../i18n';
import { formatDuration } from '../conversation/display';
import { LinkDownError, WriteCancelledError, type WriteCancel } from '../conversation/liveWait';
import { takesImages } from '../conversation/transcript';
import { RelayRequestError } from '../relay/client';
import { systemClock, type Clock, type TimerHandle } from '../relay/clock';
import { DesktopMethodRefused, DesktopRequestError, type DesktopMethod, type DesktopWriteMethod } from '../relay/desktop';
import type { RelayMessage } from '../relay/protocol';
import { profileRoutings, type Route } from '../profiles/document';
import { modelEfforts } from '../profiles/library';
import { providerName, routeName, subscriptionName } from '../providers/names';
import { parseCommands, type SlashCommand } from './slash';
import { isActiveStatus } from '../agents/activity';

type Rec = Record<string, unknown>;

export interface ControlsPort {
  readonly clock?: Clock;
  command(command: Rec, options?: { timeout?: boolean }): Promise<RelayMessage>;
  desktopRequest(method: DesktopMethod, params?: Rec): Promise<unknown>;
  desktopWrite(method: DesktopWriteMethod, params?: Rec, options?: { cancel?: WriteCancel }): Promise<unknown>;
  commandWrite(command: Rec, options?: { cancel?: WriteCancel; timeout?: boolean }): Promise<RelayMessage>;
}

export type WriteFailure = 'not-sent' | 'refused' | 'busy' | 'unknown';

export function busyText(error: unknown): string | null {
  if (!(error instanceof DesktopRequestError)) return null;
  if (error.code === 'session_switching') return t('phone.ui.switching');
  if (error.code === 'profile_apply_busy') return t('phone.ui.profiles_busy_apply');
  return null;
}

export function writeFailure(error: unknown): WriteFailure {
  if (error instanceof LinkDownError || error instanceof DesktopMethodRefused) return 'not-sent';
  if (error instanceof RelayRequestError && error.kind === 'not-connected') return 'not-sent';
  if (busyText(error)) return 'busy';
  if (error instanceof DesktopRequestError) return 'refused';
  if (error instanceof RelayRequestError && (error.kind === 'host' || error.kind === 'unsupported')) return 'refused';
  return 'unknown';
}

export class ControlWriteError extends Error {
  constructor(
    message: string,
    readonly failure: WriteFailure,
  ) {
    super(message);
    this.name = 'ControlWriteError';
  }
}

const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function writeError(error: unknown, what: string, refused: (error: unknown) => string, reread: () => unknown): ControlWriteError {
  const failure = writeFailure(error);
  if (failure === 'not-sent') return new ControlWriteError(t('native.controls.not_changed', { what, reason: reason(error) }), failure);
  if (failure === 'unknown') {
    void reread();
    return new ControlWriteError(t('native.controls.outcome_unknown', { reason: reason(error), what: `${what.charAt(0).toLowerCase()}${what.slice(1)}` }), failure);
  }
  return new ControlWriteError(busyText(error) ?? refused(error), failure);
}

export type Read<T> = { status: 'unknown' } | { status: 'ok'; data: T } | { status: 'refused' };

export interface ModelOption {
  id: string;
  name: string;
  provider: string;
  providerName: string;
  contextWindow: number | null;
  reasoning: boolean;
  images: boolean | null;
}

export interface MissingProvider {
  provider: string;
  why: string;
  signIn: boolean;
  command: string | null;
}

export interface SessionStats {
  percent: number | null;
  tokens: number | null;
  contextWindow: number | null;
  input: number | null;
  output: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  cost: number | null;
  messages: number | null;
  toolCalls: number | null;
  totalTokens: number | null;
  userMessages: number | null;
  assistantMessages: number | null;
  toolResults: number | null;
}

export interface Subagent {
  id: string;
  agent: string;
  status: string;
  model: string | null;
  thinking: string | null;
  lastStep: string;
  activeTool: string | null;
  tokens: number | null;
  cost: number | null;
}

export type ThreadItem =
  | { kind: 'text' | 'thinking' | 'note'; text: string }
  | { kind: 'tool'; name: string; args: string; running: boolean; isError: boolean; output: string };

export interface SubagentThread {
  version: number;
  items: ThreadItem[];
  dropped: number;
  truncated: boolean;
}

export interface Job {
  id: string;
  label: string;
  status: string;
  exitCode: number | null | undefined;
  startedAt: number | null;
  endedAt: number | null;
}

export interface JobOutput {
  output: string;
  truncated: boolean;
}

export type OutputFailure = 'gone' | 'unavailable' | 'failed';

export interface ChangedFile {
  root: string;
  path: string;
  status: string;
  added: number;
  deleted: number;
}

export interface Changes {
  roots: { id: string; label: string }[];
  files: ChangedFile[];
  truncated: boolean;
}

export interface ProfileList {
  names: string[];
  active: string | null;
  summary: Record<string, string>;
  profiles?: [name: string, routes: Record<string, Route>][];
  unavailable?: string | null;
}

export type ProfileResult =
  | { status: 'confirm'; title: string; message: string; token: string }
  | { status: 'applied' | 'not_applied'; notes: { level: string; text: string }[] };

export const PERMISSION_MODES = ['normal', 'auto', 'yolo', 'super-yolo'] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];

export interface PermissionState {
  mode: PermissionMode;
  defaultMode: PermissionMode;
}

export type ReviewEffective = 'enabled' | 'disabled' | 'unknown';
export type ReviewSource = 'default' | 'global' | 'clone' | 'unknown';
export type ReviewSetting = 'enabled' | 'disabled' | 'unset' | 'unknown';
export type ReviewScope = 'clone' | 'global';

export interface ReviewMode {
  effective: ReviewEffective;
  source: ReviewSource;
  scopes: { global: ReviewSetting; clone: ReviewSetting };
}

export interface ReviewConfirmation {
  enabled: boolean;
  scope: ReviewScope;
  title: string;
  message: string;
  token: string;
}

export interface ControlsState {
  model: { id: string; name: string; provider: string; contextWindow?: number | null } | null;
  thinking: string | null;
  models: ModelOption[] | null;
  modelsLoading: boolean;
  missing: readonly MissingProvider[];
  efforts: ReadonlyMap<string, readonly string[]>;
  changingModel: ModelOption | null;
  modelError: string | null;
  modelsError: string | null;
  modelRefused: boolean;
  effortRefused: boolean;
  stats: Read<SessionStats>;
  agents: Read<Subagent[]>;
  jobs: Read<Job[]>;
  changes: Read<Changes>;
  profiles: Read<ProfileList>;
  profile: string | null;
  autoCompaction: boolean | null;
  commands: SlashCommand[] | null;
  permission: Read<PermissionState>;
  review: Read<ReviewMode>;
  reviewConfirm: ReviewConfirmation | null;
  reviewChanging: boolean;
  reviewError: string | null;
}

export const DEFAULT_LEVELS = ['off', 'minimal', 'low', 'medium', 'high'];

export const isLiveAgent = (a: Subagent): boolean => isActiveStatus(a.status);

export type JobOutcome = 'running' | 'succeeded' | 'failed';

export function jobOutcome(job: Job): JobOutcome {
  if (job.status === 'running' || job.status === 'started' || job.status === '') return 'running';
  return job.exitCode === 0 && job.status !== 'failed' ? 'succeeded' : 'failed';
}
export const isLiveJob = (j: Job): boolean => jobOutcome(j) === 'running';

export function jobStatus(job: Job): string {
  const outcome = jobOutcome(job);
  if (outcome === 'failed' && typeof job.exitCode === 'number') return `${t('session.plan.failed')} · exit ${job.exitCode}`;
  return outcome === 'running' ? t('session.todo.running.one') : outcome === 'succeeded' ? t('native.jobs.done') : t('session.plan.failed');
}

export const jobLabel = (job: Job): string => job.label || `${t('session.agents.job.prefix')} ${job.id}`;

export function jobElapsed(job: Job, now: number): string | null {
  if (job.startedAt == null) return null;
  return formatDuration(Math.max(0, (job.endedAt ?? now) - job.startedAt));
}

export function jobRows(jobs: readonly Job[]): Job[] {
  return [...jobs].sort((a, b) => (b.startedAt ?? -1) - (a.startedAt ?? -1)).slice(0, 20);
}

export function modelEffort(model: string | null, effort: string | null): string | null {
  if (!model) return null;
  const name = routeName(model);
  return effort ? `${name} · ${effort}` : name;
}

export const isRefusal = (error: unknown): boolean => error instanceof RelayRequestError && error.kind === 'host' && !busyText(error);

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const recs = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter((x): x is Rec => !!x && typeof x === 'object') : []);
const dataOf = (record: RelayMessage): Rec => (record.data && typeof record.data === 'object' ? (record.data as Rec) : {});

export function parseStats(data: Rec): SessionStats {
  const usage = (data.contextUsage ?? {}) as Rec;
  const tokens = (data.tokens ?? {}) as Rec;
  return {
    percent: num(usage.percent),
    tokens: num(usage.tokens),
    contextWindow: num(usage.contextWindow),
    input: num(tokens.input),
    output: num(tokens.output),
    cacheRead: num(tokens.cacheRead),
    cacheWrite: num(tokens.cacheWrite),
    cost: num(data.cost),
    messages: num(data.totalMessages),
    toolCalls: num(data.toolCalls),
    totalTokens: num(tokens.total),
    userMessages: num(data.userMessages),
    assistantMessages: num(data.assistantMessages),
    toolResults: num(data.toolResults),
  };
}

export function parseModels(data: Rec): ModelOption[] {
  return recs(data.models)
    .filter((m) => typeof m.id === 'string' && typeof m.provider === 'string')
    .map((m) => ({
      id: m.id as string,
      name: str(m.name) || (m.id as string),
      provider: m.provider as string,
      providerName: providerName(m.provider as string, str(m.providerName)),
      contextWindow: num(m.contextWindow),
      reasoning: m.reasoning === true,
      images: takesImages(m.input),
    }));
}

const MISSING_MOST = 20;
const MISSING_LETTERS = 600;

export function parseMissing(data: Rec): MissingProvider[] {
  const text = (value: unknown) => str(value).trim().slice(0, MISSING_LETTERS);
  return recs(data.unavailable)
    .slice(0, MISSING_MOST)
    .map((m) => ({ provider: text(m.provider), why: text(m.why), signIn: m.signIn === true, command: text(m.command) || null }))
    .filter((m, at, all) => m.provider && m.why && all.findIndex((other) => other.provider === m.provider) === at);
}

export function modelWithoutImages(models: readonly (Pick<ModelOption, 'id' | 'name' | 'provider'> & { images?: boolean | null })[] | null, model: { id: string; name: string; provider: string } | null): string | null {
  const listed = models?.find((m) => m.provider === model?.provider && m.id === model.id);
  return listed?.images === false ? model?.name || listed.name : null;
}

export function parseAgents(data: unknown): Subagent[] {
  const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
  return recs((data as Rec | null)?.agents)
    .filter((a) => typeof a.id === 'string' && a.id)
    .map((a) => {
      const usage = (a.usage && typeof a.usage === 'object' ? a.usage : {}) as Rec;
      return {
        id: a.id as string,
        agent: str(a.agent),
        status: str(a.status),
        model: text(a.model),
        thinking: text(a.thinking),
        lastStep: str(a.lastStep),
        activeTool: text(a.activeTool),
        tokens: num(usage.total),
        cost: num(usage.cost),
      };
    });
}

export function parseThread(data: unknown): SubagentThread {
  const d = (data ?? {}) as Rec;
  const items: ThreadItem[] = [];
  for (const item of recs(d.items)) {
    if (item.kind === 'text' || item.kind === 'thinking' || item.kind === 'note') items.push({ kind: item.kind, text: str(item.text) });
    else if (item.kind === 'tool') items.push({ kind: 'tool', name: str(item.name), args: str(item.args), running: item.running === true, isError: item.isError === true, output: str(item.output) });
  }
  return { version: num(d.version) ?? 0, items, dropped: num(d.dropped) ?? 0, truncated: d.truncated === true };
}

export function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  if (tokens < 1_000_000) return `${(tokens / 1e3).toFixed(1)}k`.replace('.0k', 'k');
  return `${(tokens / 1e6).toFixed(1)}M`.replace('.0M', 'M');
}

export const agentCost = (cost: number): string => `$${cost.toFixed(4)}`;

export function agentFigures(tokens: number | null, cost: number | null, elapsed: string | null): string {
  return [tokens != null ? formatTokens(tokens) : null, cost != null ? agentCost(cost) : null, elapsed].filter((x): x is string => !!x).join(' · ');
}

export function agentTally(agents: readonly Subagent[]): string {
  const active = agents.filter(isLiveAgent).length;
  const costs = agents.map((a) => a.cost).filter((c): c is number => c != null);
  const text = `${active} ${t.n('session.activity.active', active)} · ${agents.length - active} ${t.n('native.agents.done', agents.length - active)}`;
  return costs.length ? `${text} · ${agentCost(costs.reduce((a, b) => a + b, 0))}` : text;
}

export function parseJobs(data: unknown): Job[] {
  return recs((data as Rec | null)?.jobs)
    .filter((j) => typeof j.id === 'string' && j.id)
    .map((j) => ({
      id: j.id as string,
      label: str(j.label),
      status: str(j.status),
      exitCode: !('exitCode' in j) ? undefined : typeof j.exitCode === 'number' ? j.exitCode : null,
      startedAt: num(j.startedAt),
      endedAt: num(j.endedAt),
    }));
}

export function parseChanges(data: unknown): Changes {
  const d = (data ?? {}) as Rec;
  return {
    roots: recs(d.roots).map((r) => ({ id: str(r.id), label: str(r.label) || str(r.id) })),
    files: recs(d.files)
      .filter((f) => typeof f.path === 'string')
      .map((f) => ({ root: str(f.root), path: f.path as string, status: str(f.status) || 'modified', added: Number(f.added) || 0, deleted: Number(f.deleted) || 0 })),
    truncated: d.truncated === true,
  };
}

export function parseProfiles(answer: unknown): ProfileList {
  const a = (answer ?? {}) as Rec;
  if (a.status !== 'ok') {
    const unavailable =
      a.status === 'invalid'
        ? t('native.profile.store_invalid')
        : a.status === 'missing'
          ? t('native.profile.store_missing')
          : t('native.profile.store_unreadable');
    return { names: [], active: null, summary: {}, unavailable };
  }
  const doc = (a.value && typeof a.value === 'object' && (a.value as Rec).profiles && typeof (a.value as Rec).profiles === 'object' ? a.value : {}) as Rec;
  const profiles = (doc.profiles ?? {}) as Record<string, Rec>;
  const names = Object.keys(profiles).sort((x, y) => x.localeCompare(y));
  const summary: Record<string, string> = {};
  for (const name of names) {
    const p = profiles[name] ?? {};
    const agents = Object.keys(p).length;
    const o = p.orchestrator as Rec | undefined;
    const main = o && typeof o === 'object' ? [routeName(str(o.model)), str(o.thinking)].filter(Boolean).join(' · ') : t('native.profile.keeps_model');
    summary[name] = [main, agents ? t.n('native.profile.agents', agents) : ''].filter(Boolean).join(' · ');
  }
  return { names, active: typeof doc.active === 'string' ? doc.active : null, summary, profiles: profileRoutings(doc), unavailable: null };
}

export function orderModels(models: readonly ModelOption[], current: { provider: string; id: string } | null, query: string): ModelOption[] {
  const key = (m: ModelOption) => {
    const rank = current && m.provider === current.provider && m.id === current.id ? 0 : 2;
    const primary = [...m.provider.toLowerCase()].map((c) => (c === '_' ? 2 * 45 - 1 : 2 * (c.codePointAt(0) ?? 0)));
    const upper = [...m.provider].map((c) => (c !== c.toLowerCase() ? 1 : 0));
    return { rank, primary, upper, provider: m.provider };
  };
  const cmp = (a: number[], b: number[]) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
    return a.length - b.length;
  };
  const sorted = models
    .map((m, i) => ({ m, i, k: key(m) }))
    .sort((a, b) => a.k.rank - b.k.rank || cmp(a.k.primary, b.k.primary) || cmp(a.k.upper, b.k.upper) || (a.k.provider < b.k.provider ? -1 : a.k.provider > b.k.provider ? 1 : 0) || a.i - b.i)
    .map((x) => x.m);
  const groups: ModelOption[][] = [];
  for (const m of sorted) {
    const group = groups.find((g) => g[0].provider === m.provider);
    if (group) group.push(m);
    else groups.push([m]);
  }
  const q = query.trim().toLowerCase();
  return groups.flat().filter((m) => !q || m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q) || m.provider.toLowerCase().includes(q) || !!subscriptionName(m.provider)?.toLowerCase().includes(q));
}

export const count = (n: number | null): string => (n == null ? '—' : n.toLocaleString('en-US'));
export const percentText = (p: number | null): string => (p == null ? '—' : `${Math.round(p)}%`);

type ReadKey = 'stats' | 'agents' | 'jobs' | 'changes' | 'profiles' | 'permission' | 'review';

const isMode = (v: unknown): v is PermissionMode => typeof v === 'string' && (PERMISSION_MODES as readonly string[]).includes(v);

export function parsePermission(data: unknown): PermissionState {
  const d = (data ?? {}) as Rec;
  if (!isMode(d.mode) || !isMode(d.default_mode)) throw new Error(t('native.controls.permission_no_modes'));
  return { mode: d.mode, defaultMode: d.default_mode };
}

const oneOf = <T extends string>(v: unknown, words: readonly T[]): T | null => (typeof v === 'string' && (words as readonly string[]).includes(v) ? (v as T) : null);

export function parseReview(data: unknown): ReviewMode {
  const d = (data ?? {}) as Rec;
  const scopes = (d.scopes ?? {}) as Rec;
  const settings = ['enabled', 'disabled', 'unset', 'unknown'] as const;
  const effective = oneOf(d.effective, ['enabled', 'disabled', 'unknown'] as const);
  const source = oneOf(d.source, ['default', 'global', 'clone', 'unknown'] as const);
  const global = oneOf(scopes.global, settings);
  const clone = oneOf(scopes.clone, settings);
  if (!effective || !source || !global || !clone) throw new Error(t('native.controls.review_undefined'));
  return { effective, source, scopes: { global, clone } };
}

export function permissionFailure(error: unknown): string {
  if (error instanceof DesktopRequestError && error.code === 'unsupported_method') return t('session.state.permission.unsupported');
  if (error instanceof RelayRequestError && error.kind === 'timeout') return t('session.state.permission.timeout');
  return `${t('session.state.permission.failed_prefix')} (${error instanceof Error ? error.message : String(error)}).`;
}

export function reviewFailure(error: unknown): string {
  if (error instanceof DesktopRequestError && error.code === 'review_mode_busy') return t('session.state.review.busy');
  if (error instanceof RelayRequestError && error.kind === 'timeout') return t('session.state.review.timeout');
  return `${t('session.state.review.failed_prefix')} (${error instanceof Error ? error.message : String(error)}).`;
}

const REPLACED = 'Another model was chosen instead';
const MODELS_RETRY_MS = [5_000, 20_000, 60_000];

export class SessionControls {
  private _state: ControlsState = {
    model: null,
    thinking: null,
    models: null,
    modelsLoading: false,
    missing: [],
    efforts: new Map(),
    changingModel: null,
    modelError: null,
    modelsError: null,
    modelRefused: false,
    effortRefused: false,
    stats: { status: 'unknown' },
    agents: { status: 'unknown' },
    jobs: { status: 'unknown' },
    changes: { status: 'unknown' },
    profiles: { status: 'unknown' },
    profile: null,
    autoCompaction: null,
    commands: null,
    permission: { status: 'unknown' },
    review: { status: 'unknown' },
    reviewConfirm: null,
    reviewChanging: false,
    reviewError: null,
  };
  private readonly listeners = new Set<() => void>();
  private desktopBusy = false;
  private desktopAgain = false;
  private levels = DEFAULT_LEVELS;
  private commandsAsked = false;
  private modelsWanted = false;
  private modelsAsking = false;
  private modelsRetries = 0;
  private modelsTimer: TimerHandle | null = null;
  private listing: Promise<ModelOption[]> | null = null;
  private listAgain = false;
  private listPartial = false;
  private modelsLeft = false;
  private modelAsks = 0;
  private unsureModel: ModelOption | null = null;
  private readonly clock: Clock;

  constructor(private readonly port: ControlsPort) {
    this.clock = port.clock ?? systemClock;
  }

  get state(): ControlsState {
    return this._state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  snapshot = (): ControlsState => this._state;

  refreshAll(): Promise<void> {
    return this.readState().then(() => Promise.all([this.readStats(), this.refreshDesktop()])).then(() => undefined);
  }

  refreshAgain(): Promise<void> {
    this.desktopAgain = this.desktopBusy;
    return this.refreshAll();
  }

  forgetCommands(): void {
    this.commandsAsked = false;
    this.update({ commands: null });
  }

  async readState(): Promise<void> {
    let data: Rec;
    try {
      data = dataOf(await this.port.command({ type: 'get_state' }));
    } catch {
      return;
    }
    const patch: Partial<ControlsState> = { autoCompaction: typeof data.autoCompactionEnabled === 'boolean' ? data.autoCompactionEnabled : null };
    const m = (data.model ?? null) as Rec | null;
    if (m && typeof m.id === 'string' && m.id && m.id !== 'unknown') {
      const provider = str(m.provider);
      const listed = this._state.models?.find((k) => k.provider === provider && k.id === m.id);
      patch.model = { id: m.id, name: listed?.name ?? (str(m.name) || m.id), provider, contextWindow: num(m.contextWindow) ?? listed?.contextWindow ?? null };
    }
    if (typeof data.thinkingLevel === 'string' && data.thinkingLevel) patch.thinking = data.thinkingLevel;
    const unsure = this.unsureModel;
    if (unsure && patch.model?.id === unsure.id && patch.model.provider === unsure.provider) {
      this.unsureModel = null;
      patch.modelError = null;
    }
    this.update(patch);
  }

  readAutoCompaction(): Promise<void> {
    return this.readState();
  }

  async setAutoCompaction(enabled: boolean, cancel?: WriteCancel): Promise<void> {
    try {
      await this.port.commandWrite({ type: 'set_auto_compaction', enabled }, { cancel });
    } catch (error) {
      throw writeError(error, 'Auto-compaction', reason, () => this.readState());
    }
    this.update({ autoCompaction: enabled });
  }

  async readStats(): Promise<SessionStats | null> {
    return this.read('stats', async () => {
      const stats = parseStats(dataOf(await this.port.command({ type: 'get_session_stats' })));
      if (stats.percent != null || stats.tokens == null) return stats;
      const window = stats.contextWindow ?? this._state.model?.contextWindow ?? null;
      return window && window > 0 ? { ...stats, percent: (stats.tokens * 100) / window, contextWindow: window } : stats;
    });
  }

  async refreshDesktop(): Promise<void> {
    if (this.desktopBusy) return;
    this.desktopBusy = true;
    try {
      do {
        this.desktopAgain = false;
        await this.readAgents();
        await this.readJobs();
        await this.readChanges();
        await this.readProfiles();
        await this.readPermission();
        await this.readReview();
      } while (this.desktopAgain);
    } finally {
      this.desktopBusy = false;
    }
  }

  readAgents(): Promise<Subagent[] | null> {
    return this.read('agents', async () => parseAgents(await this.port.desktopRequest('list_subagents')));
  }
  readJobs(): Promise<Job[] | null> {
    return this.read('jobs', async () => parseJobs(await this.port.desktopRequest('list_jobs')));
  }
  readChanges(): Promise<Changes | null> {
    return this.read('changes', async () => parseChanges(await this.port.desktopRequest('get_changes')));
  }
  readProfiles(): Promise<ProfileList | null> {
    return this.read('profiles', async () => parseProfiles(await this.port.desktopRequest('get_config', { store: 'profiles' })));
  }

  readPermission(): Promise<PermissionState | null> {
    return this.read('permission', async () => parsePermission(await this.port.desktopRequest('get_permission_mode')));
  }
  readReview(): Promise<ReviewMode | null> {
    return this.read('review', async () => parseReview(await this.port.desktopRequest('get_review_mode')));
  }

  async setPermission(mode: PermissionMode, cancel?: WriteCancel): Promise<{ persistError: string | null }> {
    let data: Rec;
    try {
      data = ((await this.port.desktopWrite('set_permission_mode', { mode, persist: true }, { cancel })) ?? {}) as Rec;
    } catch (error) {
      throw writeError(error, t('native.controls.what.permission'), permissionFailure, () => this.readPermission());
    }
    this.update({ permission: { status: 'ok', data: parsePermission(data) } });
    const persist = data.persist_error && typeof data.persist_error === 'object' ? (data.persist_error as Rec) : null;
    return { persistError: persist ? `${t('session.state.permission.persist_prefix')} (${str(persist.message) || str(persist.code)}).` : null };
  }

  async setReview(enabled: boolean, scope: ReviewScope, token?: string, cancel?: WriteCancel): Promise<void> {
    if (this._state.reviewChanging) return;
    this.update({ reviewChanging: true, reviewConfirm: null, reviewError: null });
    try {
      const params: Rec = token ? { enabled, scope, confirmationToken: token } : { enabled, scope };
      let data: Rec;
      try {
        data = ((await this.port.desktopWrite('set_review_mode', params, { cancel })) ?? {}) as Rec;
      } catch (error) {
        throw writeError(error, t('session.review.title'), reviewFailure, () => this.readReview());
      }
      const mode = parseReview(data.mode);
      if (data.status === 'confirmation_required') {
        const c = (data.confirmation ?? {}) as Rec;
        if (!str(c.token)) throw new Error(t('native.profiles.no_token'));
        this.update({ review: { status: 'ok', data: mode }, reviewConfirm: { enabled, scope, title: str(c.title), message: str(c.message), token: str(c.token) } });
      } else if (data.status === 'applied') {
        this.update({ review: { status: 'ok', data: mode } });
      } else {
        throw new Error(t('native.controls.unknown_status', { status: String(data.status) }));
      }
    } catch (error) {
      const words = error instanceof ControlWriteError ? error.message : reviewFailure(error);
      this.update({ reviewError: words });
      throw error instanceof ControlWriteError ? error : new Error(words);
    } finally {
      this.update({ reviewChanging: false });
    }
  }

  dismissReview(): void {
    this.update({ reviewConfirm: null, reviewError: null });
  }

  listModels(): Promise<ModelOption[]> {
    this.modelsLeft = false;
    this.listing ??= this.readModels().finally(() => {
      this.listing = null;
      if (!this.listAgain) return;
      this.listAgain = false;
      this.modelsChanged();
    });
    return this.listing;
  }

  private async readModels(): Promise<ModelOption[]> {
    try {
      const data = dataOf(await this.port.command({ type: 'get_available_models' }));
      const models = parseModels(data);
      const missing = parseMissing(data);
      const modelsLoading = data.loading === true;
      this.listPartial = modelsLoading || missing.length > 0;
      this.modelsRetries = 0;
      this.update({ models, missing, modelsLoading, modelsError: null, efforts: modelEfforts(data) });
      return models;
    } catch (error) {
      if (!isRefusal(error)) {
        this.listPartial ||= this._state.models !== null || !this.modelsLeft;
        this.update({ modelsLoading: false, modelsError: reason(error) });
        throw error;
      }
      this.update({ modelRefused: true, modelsLoading: false, modelsError: null });
      return [];
    }
  }

  loadModels(): () => void {
    this.modelsWanted = true;
    this.askModels();
    return () => {
      this.modelsWanted = false;
      this.stopModels();
    };
  }

  reconnected(): void {
    this.modelsRetries = 0;
    if (this.listPartial) this.modelsChanged();
    else this.askModels();
  }

  modelsChanged(): void {
    if (this.listing) this.listAgain = true;
    else if (this._state.models || this.listPartial) {
      this.stopModelsTimer();
      this.listModels().catch(() => this.modelsLater(() => this.modelsChanged()));
    }
  }

  private askModels(): void {
    this.stopModelsTimer();
    if (!this.modelsWanted || this.modelsAsking || this._state.models || this._state.modelRefused) return;
    this.modelsAsking = true;
    this.listModels().then(
      () => {
        this.modelsAsking = false;
      },
      () => {
        this.modelsAsking = false;
        this.retryModels();
      },
    );
  }

  private retryModels(): void {
    if (this.modelsWanted) this.modelsLater(() => this.askModels());
  }

  private modelsLater(read: () => void): void {
    if (this.modelsLeft || this.modelsRetries >= MODELS_RETRY_MS.length) return;
    this.modelsTimer = this.clock.setTimeout(() => {
      this.modelsTimer = null;
      read();
    }, MODELS_RETRY_MS[this.modelsRetries++]);
  }

  stopModels(): void {
    this.modelsLeft = true;
    this.listAgain = false;
    this.listPartial &&= this._state.models !== null;
    this.stopModelsTimer();
  }

  private stopModelsTimer(): void {
    if (this.modelsTimer !== null) this.clock.clearTimeout(this.modelsTimer);
    this.modelsTimer = null;
  }

  async setModel(model: ModelOption, cancel?: WriteCancel): Promise<boolean> {
    const ask = ++this.modelAsks;
    const isLast = () => ask === this.modelAsks;
    this.unsureModel = null;
    this.update({ changingModel: model, modelError: null });
    try {
      await this.port.commandWrite({ type: 'set_model', provider: model.provider, modelId: model.id }, { cancel, timeout: false });
    } catch (error) {
      if (!isLast()) return false;
      this.update({ changingModel: null });
      if (reason(error) === REPLACED) {
        void this.readState();
        return false;
      }
      const failure = writeError(error, t('native.controls.what.model'), reason, () => this.readState());
      if (failure.failure === 'unknown') this.unsureModel = model;
      if (!(error instanceof WriteCancelledError)) this.update({ modelError: failure.message });
      throw failure;
    }
    this.update({ model: { id: model.id, name: model.name, provider: model.provider, contextWindow: model.contextWindow }, ...(isLast() ? { changingModel: null } : {}) });
    void this.readStats();
    return isLast();
  }

  dismissModelError(): void {
    if (this._state.modelError !== null) this.update({ modelError: null });
  }

  async listLevels(): Promise<string[]> {
    try {
      const levels = dataOf(await this.port.command({ type: 'get_available_thinking_levels' })).levels;
      if (Array.isArray(levels) && levels.length) this.levels = levels.map(String);
    } catch (error) {
      if (!isRefusal(error)) throw error;
      this.update({ effortRefused: true });
    }
    return this.levels;
  }

  async setLevel(level: string, cancel?: WriteCancel): Promise<void> {
    try {
      await this.port.commandWrite({ type: 'set_thinking_level', level }, { cancel });
    } catch (error) {
      throw writeError(error, t('native.controls.what.effort'), reason, () => this.readState());
    }
    this.update({ thinking: level });
  }

  async compact(cancel?: WriteCancel): Promise<{ before: number | null; after: number | null }> {
    const known = this._state.stats.status === 'ok' ? this._state.stats.data.tokens : null;
    let record: RelayMessage;
    try {
      record = await this.port.commandWrite({ type: 'compact' }, { cancel, timeout: false });
    } catch (error) {
      throw writeError(error, t('native.controls.what.compaction'), reason, () => this.readStats());
    }
    const data = dataOf(record);
    const stats = await this.readStats();
    return { before: num(data.tokensBefore) ?? known, after: stats?.tokens ?? null };
  }

  async applyProfile(profile: string, confirmation?: string, cancel?: WriteCancel): Promise<ProfileResult> {
    const params: Rec = confirmation ? { profile, mode: 'session', confirmation } : { profile, mode: 'session' };
    let result: Rec;
    try {
      result = ((await this.port.desktopWrite('apply_profile', params, { cancel })) ?? {}) as Rec;
    } catch (error) {
      throw writeError(error, t('native.controls.what.profile', { name: profile }), reason, () => Promise.all([this.readProfiles(), this.readState()]));
    }
    const notes = () => recs(result.notes).map((n) => ({ level: str(n.level), text: str(n.text) }));
    switch (result.status) {
      case 'confirmation_required': {
        const confirm = (result.confirmation ?? {}) as Rec;
        if (typeof confirm.token !== 'string' || !confirm.token || typeof confirm.title !== 'string' || typeof confirm.message !== 'string') {
          throw new Error(t('native.controls.confirmation_incomplete'));
        }
        return { status: 'confirm', title: confirm.title, message: confirm.message, token: confirm.token };
      }
      case 'applied':
        this.update({ profile });
        void this.readProfiles();
        void this.readState();
        void this.readStats();
        return { status: 'applied', notes: notes() };
      case 'not_applied':
        return { status: 'not_applied', notes: notes() };
      default:
        throw new Error(t('native.profiles.unknown_status', { status: String(result.status) }));
    }
  }

  async cancelAgent(id: string, cancel?: WriteCancel): Promise<void> {
    try {
      await this.port.desktopWrite('cancel_subagent', { id }, { cancel });
    } catch (error) {
      throw writeError(error, t('native.controls.what.helper'), reason, () => this.readAgents());
    }
  }

  async agentThread(id: string, sinceVersion?: number): Promise<SubagentThread> {
    return parseThread(await this.port.desktopRequest('get_subagent_thread', sinceVersion == null ? { id } : { id, sinceVersion }));
  }

  async jobOutput(id: string): Promise<JobOutput | { failure: OutputFailure }> {
    try {
      const data = ((await this.port.desktopRequest('get_job_output', { id })) ?? {}) as Rec;
      const job = parseJobs({ jobs: [data.job] })[0];
      if (job && this._state.jobs.status === 'ok') {
        this.update({ jobs: { status: 'ok', data: this._state.jobs.data.map((j) => (j.id === job.id ? job : j)) } });
      }
      return { output: str(data.output), truncated: data.truncated === true };
    } catch (error) {
      const code = error instanceof DesktopRequestError ? error.code : '';
      return { failure: code === 'not_found' ? 'gone' : code === 'jobs_unavailable' ? 'unavailable' : 'failed' };
    }
  }

  async cancelJob(id: string, cancel?: WriteCancel): Promise<void> {
    try {
      await this.port.desktopWrite('cancel_job', { id }, { cancel });
    } catch (error) {
      throw writeError(error, t('native.controls.what.job'), reason, () => this.readJobs());
    }
  }

  async changeDiff(file: ChangedFile): Promise<{ diff: string; truncated: boolean }> {
    const data = ((await this.port.desktopRequest('get_change_diff', { root: file.root, path: file.path })) ?? {}) as Rec;
    return { diff: str(data.diff), truncated: data.truncated === true };
  }

  loadCommands(): void {
    if (this.commandsAsked) return;
    this.commandsAsked = true;
    this.port.command({ type: 'get_commands' }).then(
      (record) => this.update({ commands: parseCommands(record) }),
      (error: unknown) => {
        if (isRefusal(error)) this.update({ commands: [] });
        else this.commandsAsked = false;
      },
    );
  }

  private async read<K extends ReadKey>(key: K, load: () => Promise<Extract<ControlsState[K], { status: 'ok' }>['data']>): Promise<Extract<ControlsState[K], { status: 'ok' }>['data'] | null> {
    try {
      const data = await load();
      this.update({ [key]: { status: 'ok', data } } as Partial<ControlsState>);
      return data;
    } catch (error) {
      if (isRefusal(error)) this.update({ [key]: { status: 'refused' } } as Partial<ControlsState>);
      return null;
    }
  }

  private update(patch: Partial<ControlsState>): void {
    this._state = { ...this._state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
