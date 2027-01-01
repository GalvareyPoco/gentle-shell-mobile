import { isValidProfileName, normalizeRouting, PROFILES_KIND } from '../profiles/document';

type Rec = Record<string, unknown>;
type StoreStatus = 'ok' | 'missing' | 'invalid';
type Failure = { code: string; message: string };

const MINUTE = 60_000;

export interface FakeDesktopOptions {
  refuse?: string[];
  unsupported?: boolean;
  usage?: Rec;
}

const MODELS: Rec[] = [
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic', contextWindow: 200000, reasoning: true, input: ['text', 'image'] },
  { id: 'claude-opus-4-1', name: 'Claude Opus 4.1', provider: 'anthropic', contextWindow: 200000, reasoning: true, input: ['text', 'image'] },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', provider: 'anthropic', contextWindow: 200000, reasoning: true, input: ['text', 'image'] },
  { id: 'gpt-5', name: 'GPT-5', provider: 'openai', contextWindow: 400000, reasoning: true, input: ['text', 'image'] },
  { id: 'gpt-5-mini', name: 'GPT-5 mini', provider: 'openai', contextWindow: 400000, reasoning: true, input: ['text'] },
];

const COMMANDS: Rec[] = [
  { name: 'compact', description: 'Compact the conversation context', source: 'builtin' },
  { name: 'model', description: 'Pick the model', source: 'builtin' },
  { name: 'review', description: 'Review the uncommitted changes', source: 'prompt' },
  { name: 'skill:commit', description: 'Write a commit message for the staged changes', source: 'skill' },
  { name: 'gentle:desktop', description: 'Handle a versioned Gentle Desktop RPC request', source: 'extension' },
];

export class FakeAgentControls {
  models: Rec[] = MODELS;
  model: Rec = MODELS[0];
  stats: Rec | null = null;
  thinkingLevel = 'medium';
  contextTokens = 128000;
  autoCompaction = true;
  loading = false;
  unavailable: Rec[] = [];
  cannotCompact: string | null = null;

  get state(): Rec {
    const { id, name, provider, contextWindow, input } = this.model;
    return { model: { id, name, provider, contextWindow, ...(input ? { input } : {}) }, thinkingLevel: this.thinkingLevel };
  }

  answer(command: Rec): { data?: Rec; error?: string } | undefined {
    switch (command.type) {
      case 'get_state':
        return { data: { ...this.state, isStreaming: false, autoCompactionEnabled: this.autoCompaction } };
      case 'set_auto_compaction':
        this.autoCompaction = command.enabled === true;
        return { data: {} };
      case 'get_available_models':
        return { data: { models: this.models, ...(this.unavailable.length ? { unavailable: this.unavailable } : {}), ...(this.loading ? { loading: true } : {}) } };
      case 'set_model': {
        const model = this.models.find((m) => m.provider === command.provider && m.id === command.modelId);
        if (!model) return { error: `Model not found: ${String(command.provider)}/${String(command.modelId)}` };
        this.model = model;
        return { data: model };
      }
      case 'get_available_thinking_levels':
        return { data: { levels: ['off', 'minimal', 'low', 'medium', 'high'] } };
      case 'set_thinking_level':
        this.thinkingLevel = String(command.level);
        return { data: {} };
      case 'get_session_stats': {
        if (this.stats) return { data: this.stats };
        const window = Number(this.model.contextWindow) || 200000;
        return {
          data: {
            contextUsage: { tokens: this.contextTokens, contextWindow: window, percent: (this.contextTokens / window) * 100 },
            tokens: { input: 412000, output: 38000, cacheRead: 1200000, cacheWrite: 90000, total: 1740000 },
            cost: 3.42,
            totalMessages: 48,
            toolCalls: 31,
          },
        };
      }
      case 'new_session':
        return { data: { cancelled: false } };
      case 'compact': {
        const before = this.contextTokens;
        this.contextTokens = 24000;
        return { data: { summary: 'Earlier work: the checkout form validation.', firstKeptEntryId: 'e-40', tokensBefore: before } };
      }
      case 'get_commands':
        return { data: { commands: COMMANDS } };
      case 'bash':
        return { data: { output: `$ ${String(command.command)}\nREADME.md\nsrc\n`, exitCode: 0, cancelled: false, truncated: false } };
      default:
        return undefined;
    }
  }
}

const DIFFS: Record<string, string> = {
  'src/checkout/form.ts': [
    'diff --git a/src/checkout/form.ts b/src/checkout/form.ts',
    'index 3f1c2aa..8d0e4b1 100644',
    '--- a/src/checkout/form.ts',
    '+++ b/src/checkout/form.ts',
    '@@ -10,7 +10,9 @@ export function validate(form: CheckoutForm) {',
    ' const email = form.email.trim();',
    '-if (!email) return "Required";',
    '+if (!email) return "Enter an email";',
    '+if (!email.includes("@")) return "Enter an email";',
    ' return null;',
    '',
  ].join('\n'),
  'src/checkout/validate.ts': ['@@ -0,0 +1,3 @@', '+export function isEmail(value: string): boolean {', '+  return /^[^@\\s]+@[^@\\s]+$/.test(value);', '+}', ''].join('\n'),
};

const DEFAULT_USAGE: Rec = {
  providers: [
    {
      provider: 'anthropic',
      plan: 'Max 5x',
      status: 'ok',
      fetchedAt: 0,
      limits: [
        {
          name: 'Claude',
          limitReached: false,
          windows: [
            { label: '5-hour', usedPercent: 42, resetAt: null },
            { label: 'Weekly', usedPercent: 18, resetAt: null },
          ],
        },
      ],
    },
  ],
};

const HOUR = 60 * MINUTE;

function savedSessions(now: number): Rec[] {
  return [
    { id: 'ps-1', name: 'Checkout validation', modified: now - 2 * HOUR, messageCount: 12, firstMessage: 'Validate the checkout form before it submits', project: 'shop', current: true },
    { id: 'ps-2', modified: now - 26 * HOUR, messageCount: 1, firstMessage: 'Add retries to the payment client\n\nAttached files:\n- src/pay.ts', project: 'shop', current: false },
    { id: 'ps-3', name: 'Blog draft', modified: now - 3 * 86_400_000, messageCount: 40, firstMessage: 'Write the launch post', project: 'blog', current: false },
    { id: 'ps-4', modified: now - 9 * 86_400_000, messageCount: 0, firstMessage: '(no messages)', project: 'shop', current: false },
  ];
}

export class FakeDesktop {
  readonly refuse: Set<string>;
  readonly unsupported: boolean;
  usage: Rec;
  agents: Rec[];
  jobs: Rec[];
  profiles: Rec = {
    kind: 'gentle-pi.agent_model_profiles',
    version: 1,
    active: 'balanced',
    profiles: {
      balanced: {
        orchestrator: { model: 'claude-sonnet-4-5', thinking: 'medium' },
        scout: { model: 'claude-haiku-4-5' },
        'future-agent': { model: 'openai/gpt-5', thinking: 'high', budget: { tokens: 5000 } },
      },
      deep: { orchestrator: { model: 'claude-opus-4-1', thinking: 'high' } },
      fast: { orchestrator: { model: 'claude-haiku-4-5', thinking: 'low', tier: 'fast' } },
    },
    workflow: { deep: { orchestratorMode: 'full-delegation' } },
    teamNotes: { owner: 'platform', since: 3 },
  };
  private readonly revisions = new Map<string, number>();
  persona = 'gentleman';
  pins: { local: string | null; repo: string | null } = { local: null, repo: null };
  readonly configWrites: Rec[] = [];
  configFailure: { code: string; message: string } | null = null;
  storeStatus: Partial<Record<string, StoreStatus>> = {};
  normalizing = false;
  fallbacks: Rec = {
    kind: 'gentle-pi.profile_model_fallbacks',
    version: 1,
    profiles: {
      fast: { orchestrator: ['anthropic/claude-sonnet-4-5'] },
      deep: { orchestrator: ['anthropic/claude-sonnet-4-5', 'openai/gpt-5'] },
    },
  };
  private readonly raw: Record<string, string> = {};
  readonly readFailures: Record<string, Failure> = {};
  readonly storeFailures: Record<string, Failure> = {};
  readonly swallow = new Set<string>();
  applyAnswer: Rec | null = null;
  configAnswer: Rec | null = null;
  status: Rec = {
    package: 'active',
    odd: 'active',
    persona: 'gentleman',
    devBinary: { state: 'inactive', sha256Prefix: null },
    assets: { delegation: { stale: 0, userOverrides: 1, activeAgentOverrides: 0 }, review: { stale: 0, userOverrides: 0, activeAgentOverrides: 0 } },
    modelConfig: { global: 'present', routing: 'valid' },
    severity: 'info',
  };
  updateStatus: Rec = {
    refreshed: false,
    offline: false,
    gentleShell: { current: '5.3.0', latest: '5.4.0', channel: 'release', state: 'update_available', command: 'gentle-shell upgrade', checkedAt: '2026-12-20T10:30:00.000Z' },
    pi: { current: '1.6.0', latest: '1.10.0', state: 'update_available', command: 'gentle-shell update', checkedAt: '2026-12-20T10:30:00.000Z' },
    packages: { available: false, items: [], truncated: false, command: 'gentle-shell update --extensions', checkedAt: null },
  };
  background: Rec = { effective: 'off', source: 'default', malformed: false, projectFile: 'absent', globalFile: 'absent', capability: 'ready' };
  private backgroundTokens = 0;
  backgroundFailure: { code: string; message: string } | null = null;
  auth: Rec = {
    providers: [
      { provider: 'anthropic', displayName: 'Anthropic', configured: true, type: 'oauth', source: 'stored' },
      { provider: 'google', displayName: 'Google', configured: false, type: null, source: null },
      { provider: 'openai', displayName: 'OpenAI', configured: true, type: 'api_key', source: 'environment' },
    ],
    truncated: false,
  };
  readonly bindings = new Map<string, Rec>();
  agentDefinitions: Rec[] = [
    { name: 'scout', description: 'Finds what the task touches', source: 'package' },
    { name: 'reviewer', description: 'Reviews a change', source: 'package' },
    { name: 'my-helper', description: 'A user agent', source: 'user' },
  ];
  readonly applied = new Map<string, string>();
  confirmFirst = new Set(['deep']);
  staleTokens = 0;
  notApplied: { profile: string; notes: Rec[] } | null = null;
  applyFailure: { code: string; message: string } | null = null;
  private tokens = 0;
  permission = { mode: 'normal', default_mode: 'normal' };
  permissionFailure: { code: string; message: string } | null = null;
  review = { effective: 'enabled', source: 'default', scopes: { global: 'unset', clone: 'unset' } };
  private reviewTokens = 0;
  savedSessions: Rec[];
  cancelSwitch = false;
  readonly switches: Rec[] = [];

  constructor(options: FakeDesktopOptions = {}, now = Date.now()) {
    this.refuse = new Set(options.refuse ?? []);
    this.unsupported = options.unsupported === true;
    this.usage = options.usage ?? DEFAULT_USAGE;
    this.agents = [
      { id: 'sa-1', agent: 'scout', status: 'running', model: 'claude-haiku-4-5', thinking: 'low', lastStep: 'running', turns: 4, toolCalls: 9, activeTool: 'grep', usage: { total: 34000, cost: 0.042 } },
      { id: 'sa-2', agent: 'reviewer', status: 'completed', model: 'gpt-5', thinking: 'medium', lastStep: 'completed', turns: 6, toolCalls: 12, activeTool: null, usage: { total: 120000, cost: 0.31 } },
      { id: 'sa-3', agent: 'planner', status: 'waiting', model: null, thinking: null, lastStep: 'waiting', turns: 1, toolCalls: 0, activeTool: null, usage: {} },
    ];
    this.savedSessions = savedSessions(now);
    this.jobs = [
      { id: 'job-1', label: 'pnpm dev', status: 'running', startedAt: now - 5 * MINUTE },
      { id: 'job-2', label: 'pnpm test', status: 'exited', exitCode: 1, startedAt: now - 20 * MINUTE, endedAt: now - 18 * MINUTE },
      { id: 'job-3', label: '', status: 'exited', exitCode: 0, startedAt: now - 10 * MINUTE, endedAt: now - 9 * MINUTE },
    ];
  }

  bump(store: string): void {
    this.revisions.set(store, (this.revisions.get(store) ?? 1) + 1);
  }

  externalEdit(store: string, change?: () => void): void {
    change?.();
    delete this.raw[store];
    this.bump(store);
  }

  setRaw(store: 'profiles' | 'profile_fallbacks', text: string): void {
    this.raw[store] = text;
    if (store === 'profiles') this.profiles = JSON.parse(text) as Rec;
    else this.fallbacks = JSON.parse(text) as Rec;
  }

  writeRevision(store: string, target = 'global'): string {
    return `w-${store}-${target}-${this.revisions.get(store) ?? 1}`;
  }

  configState(store: string): Rec | null {
    const shape = STORES[store];
    if (!shape) return null;
    const n = this.revisions.get(store) ?? 1;
    const set = this.storeStatus[store];
    let value: Rec;
    let layers: Rec[];
    let targetStatus: Record<string, string> = {};
    switch (store) {
      case 'profiles':
        value = this.profiles;
        layers = [{ source: 'global', status: set ?? 'ok' }];
        break;
      case 'profile_fallbacks':
        value = this.fallbacks;
        layers = [{ source: 'global', status: set ?? 'ok' }];
        break;
      case 'persona':
        value = { mode: this.persona };
        layers = [
          { source: 'global', status: set ?? 'ok' },
          { source: 'project', status: 'missing' },
        ];
        break;
      case 'pins': {
        const winner = this.pins.local && this.has(this.pins.local) ? { source: 'local', profile: this.pins.local } : this.pins.repo && this.has(this.pins.repo) ? { source: 'repo', profile: this.pins.repo } : null;
        value = { resolved: !!winner, invalid: set === 'invalid' ? [{ source: 'local' }] : [], stale: [], ...(winner ? { winner } : {}) };
        const local = set === 'invalid' ? 'invalid' : this.pins.local ? 'ok' : 'missing';
        layers = [
          { source: 'local', status: local },
          { source: 'repo', status: this.pins.repo ? 'ok' : 'missing' },
        ];
        targetStatus = { local, repo: this.pins.repo ? 'ok' : 'missing' };
        break;
      }
      default:
        value = { worker: { model: 'anthropic/claude-opus-4-1' } };
        layers = [{ source: 'global', status: set ?? 'ok' }];
    }
    const status = store === 'pins' ? (set === 'invalid' ? 'invalid' : !this.pins.local && !this.pins.repo ? 'missing' : 'ok') : (set ?? 'ok');
    if (status !== 'ok' && store !== 'pins') targetStatus = { global: status };
    const carries = status === 'ok' || store === 'pins';
    return {
      store,
      scope: shape.scope,
      readOnly: shape.targets.length === 0,
      status,
      revision: `sha256:${store}-${n}`,
      ...(carries ? { value: this.raw[store] && status === 'ok' ? rawMark(store) : value } : {}),
      layers,
      ...(shape.targets.length ? { writeTargets: shape.targets.map((target) => ({ target, status: targetStatus[target] ?? 'ok', writeRevision: this.writeRevision(store, target) })) } : {}),
    };
  }

  line(session: string, method: string, params: Rec, requestId: string, schema: unknown): string | null {
    const answer = this.answer(session, method, params);
    if (this.swallow.has(method)) return null;
    let line = JSON.stringify({ schema, type: 'response', requestId, ...answer });
    for (const [store, text] of Object.entries(this.raw)) line = line.split(JSON.stringify(rawMark(store))).join(text);
    return line;
  }

  private has(profile: string): boolean {
    return profile in ((this.profiles.profiles ?? {}) as Rec);
  }

  private setConfig(params: Rec): Rec {
    const ok = (data: unknown) => ({ ok: true, data });
    const fail = (code: string, message: string) => ({ ok: false, error: { code, message } });
    this.configWrites.push(params);
    const store = String(params.store);
    const shape = STORES[store];
    if (!shape) return fail('unknown_store', `Unknown store ${store}`);
    if (!shape.targets.length) return fail('read_only', `${store} is read-only`);
    const keys = Object.keys(params).sort().join(',');
    if (keys !== 'data,expectedRevision,store') return fail('invalid_request', 'set_config takes exactly store, data and expectedRevision');
    const data = params.data as Rec;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('invalid_data', 'data must be an object');
    const target = store === 'pins' ? String(data.source) : 'global';
    if (!shape.targets.includes(target)) return fail('invalid_data', `no write target ${target}`);
    if (params.expectedRevision !== this.writeRevision(store, target)) return fail('revision_conflict', 'The configuration changed since it was read.');
    if (this.configFailure) {
      const { code, message } = this.configFailure;
      this.configFailure = null;
      return fail(code, message);
    }
    const failure = this.storeFailures[store];
    if (failure) {
      delete this.storeFailures[store];
      return fail(failure.code, failure.message);
    }
    let changed = true;
    if (store === 'profiles') {
      if (data.kind !== 'gentle-pi.agent_model_profiles' || data.version !== 1 || !data.profiles || typeof data.profiles !== 'object') return fail('invalid_data', 'Not a profiles document.');
      const kept = this.normalizing ? normalizeProfiles(data) : data;
      changed = JSON.stringify(kept) !== JSON.stringify(this.profiles);
      this.profiles = kept;
      this.storeStatus.profiles = 'ok';
      delete this.raw.profiles;
    } else if (store === 'profile_fallbacks') {
      if (data.kind !== 'gentle-pi.profile_model_fallbacks' || data.version !== 1 || !data.profiles || typeof data.profiles !== 'object') return fail('invalid_data', 'Not a profile fallbacks document.');
      changed = JSON.stringify(data) !== JSON.stringify(this.fallbacks);
      this.fallbacks = data;
      delete this.raw.profile_fallbacks;
    } else if (store === 'persona') {
      if (data.mode !== 'gentleman' && data.mode !== 'neutral') return fail('invalid_data', 'mode must be gentleman or neutral');
      changed = data.mode !== this.persona;
      this.persona = String(data.mode);
    } else if (store === 'pins') {
      const profile = data.profile === null ? null : String(data.profile);
      if (profile !== null && !this.has(profile)) return fail('invalid_data', `No profile named ${profile}`);
      const layer = target as 'local' | 'repo';
      changed = this.pins[layer] !== profile;
      this.pins = { ...this.pins, [layer]: profile };
    }
    this.bump(store);
    if (this.configAnswer) {
      const answer = this.configAnswer;
      this.configAnswer = null;
      return ok(answer);
    }
    const state = this.configState(store)!;
    return ok({ ...state, writeTarget: target, writeRevision: this.writeRevision(store, target), changed });
  }

  answer(session: string, method: string, params: Rec): Rec {
    const ok = (data: unknown) => ({ ok: true, data });
    const fail = (code: string, message: string) => ({ ok: false, error: { code, message } });
    if (this.refuse.has(method)) return fail('unsupported_method', `${method} is not supported here`);
    switch (method) {
      case 'list_subagents':
        return ok({ agents: this.agents });
      case 'cancel_subagent': {
        const agent = this.agents.find((a) => a.id === params.id);
        if (!agent) return fail('not_found', 'No such subagent');
        this.agents = this.agents.map((a) => (a === agent ? { ...a, status: 'cancelled', lastStep: 'cancelled', activeTool: null } : a));
        return ok({ cancelled: true });
      }
      case 'get_subagent_thread': {
        const agent = this.agents.find((a) => a.id === params.id);
        if (!agent) return fail('not_found', 'No such subagent');
        const items: Rec[] = [
          { kind: 'text', text: 'Looking at the checkout form' },
          { kind: 'tool', name: 'grep', args: '{"pattern":"email"}', running: agent.status === 'running', isError: false, output: 'src/checkout/form.ts:12' },
        ];
        const version = 2;
        return ok({ id: agent.id, version, items: params.sinceVersion === version ? [] : items, dropped: 0, truncated: false });
      }
      case 'list_jobs':
        return ok({ jobs: this.jobs });
      case 'get_job_output': {
        const job = this.jobs.find((j) => j.id === params.id);
        if (!job) return fail('not_found', 'No such job');
        const output: Record<string, string> = {
          'job-1': '> vite\n\n  VITE v6.0.0  ready in 412 ms\n\n  ➜  Local:   ready on http://localhost:5173/\n',
          'job-2': 'FAIL src/checkout/form.test.ts\n  ✕ rejects an email without @ (4 ms)\n\nTests: 1 failed, 23 passed, 24 total\n',
        };
        return ok({ job, output: output[String(job.id)] ?? '', truncated: job.id === 'job-1' });
      }
      case 'cancel_job':
        this.jobs = this.jobs.map((j) => (j.id === params.id ? { ...j, status: 'cancelled', endedAt: Date.now() } : j));
        return ok({ cancelled: true });
      case 'get_changes':
        return ok({
          roots: [{ id: 'repo', label: 'shop' }],
          files: [
            { root: 'repo', path: 'src/checkout/form.ts', status: 'modified', added: 12, deleted: 3 },
            { root: 'repo', path: 'src/checkout/validate.ts', status: 'added', added: 40, deleted: 0 },
          ],
          truncated: false,
        });
      case 'get_change_diff':
        return ok({ diff: DIFFS[String(params.path)] ?? '', truncated: false });
      case 'get_config': {
        const failure = this.readFailures[String(params.store)];
        if (failure) {
          delete this.readFailures[String(params.store)];
          return fail(failure.code, failure.message);
        }
        const state = this.configState(String(params.store));
        return state ? ok(state) : fail('unknown_store', `Unknown store ${String(params.store)}`);
      }
      case 'set_config':
        return this.setConfig(params);
      case 'get_background_subagents':
        return ok(this.background);
      case 'set_background_subagents': {
        const policy = params.policy === 'on' ? 'on' : params.policy === 'off' ? 'off' : null;
        if (!policy) return fail('invalid_params', 'policy must be on or off');
        if (typeof params.confirmationToken !== 'string' || params.confirmationToken !== `bg-tok-${this.backgroundTokens}` || this.backgroundTokens === 0) {
          this.backgroundTokens += 1;
          return ok({
            policy,
            status: 'confirmation_required',
            state: this.background,
            confirmation: {
              title: `Turn background subagents ${policy}?`,
              message: policy === 'on' ? 'Helpers launched from now on run in the background on this machine.' : 'Helpers launched from now on run in the foreground.',
              token: `bg-tok-${this.backgroundTokens}`,
            },
          });
        }
        if (this.backgroundFailure) {
          const { code, message } = this.backgroundFailure;
          this.backgroundFailure = null;
          return fail(code, message);
        }
        const before = this.background.effective;
        this.background = { ...this.background, effective: policy, source: 'global', globalFile: 'present' };
        return ok({ policy, status: 'applied', changed: before !== policy, state: this.background });
      }
      case 'get_auth_status':
        return ok(this.auth);
      case 'reload_credentials':
        return ok({ reloaded: true, aborted: false, failedProviders: [], ...this.auth });
      case 'get_profile_binding':
        return ok(this.bindings.get(session) ?? { kind: 'follow', profile: (this.profiles.active as string) ?? null, origin: this.profiles.active ? 'global' : null });
      case 'clear_profile_binding': {
        const before = this.bindings.get(session);
        this.bindings.delete(session);
        const binding = { kind: 'follow', profile: (this.profiles.active as string) ?? null, origin: this.profiles.active ? 'global' : null };
        return ok({ status: before ? 'cleared' : 'unchanged', changed: !!before, binding });
      }
      case 'list_agent_definitions':
        return ok({ agents: this.agentDefinitions, truncated: false });
      case 'apply_profile': {
        const name = String(params.profile);
        const mode = String(params.mode);
        if (this.applyAnswer) {
          const answer = this.applyAnswer;
          this.applyAnswer = null;
          return ok(answer);
        }
        if (this.applyFailure) {
          const { code, message } = this.applyFailure;
          this.applyFailure = null;
          return fail(code, message);
        }
        if (!(name in (this.profiles.profiles as Rec))) return fail('unknown_profile', `No profile named ${name}`);
        if (this.notApplied?.profile === name) return ok({ profile: name, mode, status: 'not_applied', notes: this.notApplied.notes });
        const token = typeof params.confirmation === 'string' ? params.confirmation : null;
        const valid = token === `tok-${name}-${this.tokens}`;
        if (this.confirmFirst.has(name) && (!valid || this.staleTokens-- > 0)) {
          this.tokens += 1;
          const orchestrator = ((this.profiles.profiles as Record<string, Rec>)[name].orchestrator ?? {}) as Rec;
          return ok({
            profile: name,
            mode,
            status: 'confirmation_required',
            confirmation: { title: `Use “${name}” in this session?`, message: `Its orchestrator runs on ${String(orchestrator.model)}.\nSubagents keep their routes.`, token: `tok-${name}-${this.tokens}` },
          });
        }
        this.applied.set(session, name);
        if (mode === 'session') this.bindings.set(session, { kind: 'explicit', profile: name, origin: 'session' });
        if (mode === 'default') {
          this.profiles = { ...this.profiles, active: name };
          this.bump('profiles');
        }
        return ok({ profile: name, mode, status: 'applied', notes: [{ level: 'info', text: `The orchestrator follows “${name}” in this session.` }] });
      }
      case 'get_subscription_usage':
        return ok(this.usage);
      case 'refresh_subscription_usage':
        return ok({ refreshed: true });
      case 'get_usage_stats':
        return ok(usageStats(params));
      case 'get_status':
        return ok(this.status);
      case 'get_update_status':
        if (Object.keys(params).some((k) => k !== 'refresh') || (params.refresh !== undefined && typeof params.refresh !== 'boolean')) return fail('invalid_params', 'params must be {} or { refresh }');
        return ok({ ...this.updateStatus, refreshed: params.refresh === true });
      case 'list_sessions': {
        const scope = params.scope === 'all' ? 'all' : 'project';
        const limit = typeof params.limit === 'number' ? params.limit : 20;
        if (limit < 1 || limit > 50) return fail('invalid_params', 'limit must be 1 to 50');
        const here = (this.savedSessions.find((s) => s.current)?.project as string | undefined) ?? 'shop';
        const listed = scope === 'all' ? this.savedSessions : this.savedSessions.filter((s) => s.project === here);
        const start = typeof params.cursor === 'string' ? Number(params.cursor.replace('page-', '')) : 0;
        const page = listed.slice(start, start + limit);
        const next = start + limit < listed.length ? `page-${start + limit}` : null;
        return ok({ sessions: page, nextCursor: next });
      }
      case 'switch_session': {
        this.switches.push(params);
        const id = String(params.id ?? '');
        const target = this.savedSessions.find((s) => s.id === id);
        const here = (this.savedSessions.find((s) => s.current)?.project as string | undefined) ?? 'shop';
        if (!target || (params.scope !== 'all' && target.project !== here)) return fail('not_found', `No session ${id} in this project`);
        if (this.cancelSwitch) {
          this.cancelSwitch = false;
          return ok({ id, changed: false, cancelled: true });
        }
        if (target.current) return ok({ id, changed: false });
        this.savedSessions = this.savedSessions.map((s) => ({ ...s, current: s.id === id }));
        return ok({ id, changed: true });
      }
      case 'get_permission_mode':
        return ok(this.permission);
      case 'set_permission_mode': {
        if (this.permissionFailure) {
          const { code, message } = this.permissionFailure;
          this.permissionFailure = null;
          return fail(code, message);
        }
        const mode = String(params.mode);
        if (!['normal', 'auto', 'yolo', 'super-yolo'].includes(mode)) return fail('invalid_params', `Unknown permission mode ${mode}`);
        const before = this.permission;
        const persisted = params.persist === true;
        this.permission = { mode, default_mode: persisted ? mode : before.default_mode };
        return ok({ ...this.permission, persisted, changed: before.mode !== mode || before.default_mode !== this.permission.default_mode });
      }
      case 'get_review_mode':
        return ok(this.review);
      case 'set_review_mode': {
        const enabled = params.enabled === true;
        const scope = params.scope === 'global' ? 'global' : 'clone';
        if (params.confirmationToken !== `review-tok-${this.reviewTokens}` || this.reviewTokens === 0) {
          this.reviewTokens += 1;
          const here = scope === 'clone' ? 'here' : 'machine-wide';
          return ok({
            status: 'confirmation_required',
            enabled,
            scope,
            mode: this.review,
            confirmation: {
              title: `Turn ${enabled ? 'on' : 'off'} review mode ${here}?`,
              message: `Reviews ${enabled ? 'run' : 'stop'} for ${scope === 'clone' ? 'this repository' : 'every repository'}.`,
              token: `review-tok-${this.reviewTokens}`,
            },
          });
        }
        const scopes = { ...this.review.scopes, [scope]: enabled ? 'enabled' : 'disabled' };
        const effective = scopes.global === 'disabled' ? 'disabled' : scopes.clone !== 'unset' ? scopes.clone : scopes.global === 'enabled' ? 'enabled' : 'enabled';
        const source = scopes.global === 'disabled' ? 'global' : scopes.clone !== 'unset' ? 'clone' : scopes.global === 'enabled' ? 'global' : 'default';
        this.review = { effective, source, scopes };
        return ok({ status: 'applied', changed: true, enabled, scope, mode: this.review });
      }
      default:
        return fail('unsupported_method', `Unknown method ${method}`);
    }
  }
}

const STORES: Record<string, { scope: string; targets: string[] }> = {
  profiles: { scope: 'global', targets: ['global'] },
  profile_fallbacks: { scope: 'global', targets: ['global'] },
  persona: { scope: 'global+project', targets: ['global'] },
  pins: { scope: 'local+repo', targets: ['local', 'repo'] },
  models: { scope: 'global+project', targets: [] },
};

const rawMark = (store: string) => `@@raw-${store}@@`;

export function normalizeProfiles(doc: Rec): Rec {
  const profiles: Rec = {};
  for (const [name, config] of Object.entries((doc.profiles ?? {}) as Rec)) {
    if (!isValidProfileName(name)) continue;
    const routing = normalizeRouting(config);
    if (routing) profiles[name] = routing;
  }
  const out: Rec = { kind: PROFILES_KIND, version: 1, profiles };
  if (typeof doc.active === 'string' && doc.active in profiles) out.active = doc.active;
  const workflow: Rec = {};
  const raw = doc.workflow && typeof doc.workflow === 'object' && !Array.isArray(doc.workflow) ? (doc.workflow as Rec) : {};
  for (const [name, value] of Object.entries(raw)) {
    const entry = (value && typeof value === 'object' ? value : {}) as Rec;
    const mode = entry.orchestratorMode;
    if ((mode !== 'organic' && mode !== 'full-delegation') || !(name in profiles)) continue;
    const controlled = entry.controlledEngineering === true;
    if (mode !== 'organic' || controlled) workflow[name] = controlled ? { orchestratorMode: mode, controlledEngineering: true } : { orchestratorMode: mode };
  }
  if (Object.keys(workflow).length) out.workflow = workflow;
  for (const [key, value] of Object.entries(doc)) if (!['kind', 'version', 'profiles', 'active', 'workflow'].includes(key)) out[key] = value;
  return out;
}

const localDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function usageStats(params: Rec = {}, now = Date.now()): Rec {
  const range = params.range === '30d' || params.range === 'all' ? params.range : '7d';
  const scope = params.scope === 'all' ? 'all' : 'project';
  const span = range === '7d' ? 7 : range === '30d' ? 30 : 40;
  const pattern = [182000, 96000, 240000, 0, 51000, 310000, 128000];
  const tokens = Array.from({ length: span }, (_, i) => pattern[(i + 7 - (span % 7)) % 7]);
  const byDay = tokens.map((t, i) => ({ day: localDay(now - (span - 1 - i) * 86_400_000), tokens: t, cost: t / 100000 })).filter((d) => d.tokens > 0);
  const total = tokens.reduce((a, b) => a + b, 0);
  const cost = total / 100000;
  const messages = Math.round(total / 5000);
  const share = (n: number) => ({ share: n, cost: cost * n, tokens: Math.round(total * n), messages: Math.round(messages * n) });
  return {
    range,
    scope,
    totals: { cost, totalTokens: total, inputTokens: Math.round(total * 0.8), outputTokens: Math.round(total * 0.2), cacheReadTokens: total * 3, cacheWriteTokens: Math.round(total * 0.1), sessions: Math.round(span * 1.3), messages },
    byDay,
    byModel: [
      { model: 'claude-sonnet-4-5', ...share(0.72) },
      { model: 'gpt-5', ...share(0.28) },
    ],
    byProvider: [
      { provider: 'anthropic', ...share(0.72) },
      { provider: 'openai', ...share(0.28) },
    ],
    ...(scope === 'all'
      ? {
          byProject: [
            { name: 'shop', sessions: Math.round(span * 0.9), ...share(0.8) },
            { name: 'blog', sessions: Math.round(span * 0.4), ...share(0.2) },
          ].map(({ share: _share, ...p }) => p),
        }
      : {}),
    truncated: { byModel: false, byDay: false, byProvider: false, ...(scope === 'all' ? { byProject: false } : {}) },
  };
}
