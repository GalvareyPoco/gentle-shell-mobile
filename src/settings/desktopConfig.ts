import { LinkDownError, LinkNotLiveError, type WriteCancel } from '../controls/desktopLink';
import { t } from '../i18n';
import { RelayRequestError } from '../relay/client';
import { claimConfigWrite, DESKTOP_ID_LIMIT, DESKTOP_SCHEMA, desktopAnswerText, DesktopMethodRefused, DesktopRequestError, type ConfigWriteCapability, type DesktopMethod } from '../relay/desktop';
import { valueSafety } from './jsonSafety';

type Rec = Record<string, unknown>;

export type ConfigStoreName = 'profiles' | 'models' | 'profile_fallbacks' | 'subagents' | 'pins' | 'managed_assets' | 'persona' | 'banner' | 'notifications';
export type WriteTarget = 'global' | 'local' | 'repo';
export type ConfigStatus = 'ok' | 'missing' | 'invalid';

export const CONFIG_STORES: Record<ConfigStoreName, { scope: string; targets: readonly WriteTarget[] }> = {
  profiles: { scope: 'global', targets: ['global'] },
  models: { scope: 'global+project', targets: [] },
  profile_fallbacks: { scope: 'global', targets: ['global'] },
  subagents: { scope: 'global+project', targets: [] },
  pins: { scope: 'local+repo', targets: ['local', 'repo'] },
  managed_assets: { scope: 'global', targets: [] },
  persona: { scope: 'global+project', targets: ['global'] },
  banner: { scope: 'global', targets: ['global'] },
  notifications: { scope: 'global', targets: ['global'] },
};

export interface ConfigState {
  store: ConfigStoreName;
  status: ConfigStatus;
  revision: string;
  value: Rec | null;
  layers: { source: string; status: ConfigStatus }[];
  writeTargets: { target: WriteTarget; status: ConfigStatus; writeRevision: string }[] | null;
  roundTrip: string[] | null;
}

const STATUSES: readonly ConfigStatus[] = ['ok', 'missing', 'invalid'];

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(t('native.protocol.must_be_nonempty_text', { field: what }));
  return value;
}

export function parseConfigState(data: unknown, expected?: ConfigStoreName): ConfigState {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(t('native.protocol.must_be_object', { field: 'config' }));
  const d = data as Rec;
  const store = d.store as ConfigStoreName;
  const shape = CONFIG_STORES[store];
  if (!shape) throw new Error(t('native.protocol.unknown_store', { store: String(d.store) }));
  if (expected && store !== expected) throw new Error(t('native.protocol.asked_got', { expected, store }));
  if (d.scope !== shape.scope) throw new Error(t('native.protocol.scope_must_be', { store, scope: shape.scope }));
  const readOnly = shape.targets.length === 0;
  if (d.readOnly !== readOnly) throw new Error(t('native.protocol.read_only_must_be', { store, readOnly: String(readOnly) }));
  const status = d.status as ConfigStatus;
  if (!STATUSES.includes(status)) throw new Error(t('native.protocol.status_values'));
  let value: Rec | null = null;
  if (status === 'ok' || store === 'pins') {
    if (!d.value || typeof d.value !== 'object' || Array.isArray(d.value)) throw new Error(t('native.protocol.value_needed', { store, status }));
    value = d.value as Rec;
  }
  if (!Array.isArray(d.layers)) throw new Error(t('native.protocol.no_layers'));
  const layers = d.layers.map((l: unknown) => {
    const layer = (l ?? {}) as Rec;
    if (typeof layer.source !== 'string' || !STATUSES.includes(layer.status as ConfigStatus)) throw new Error(t('native.protocol.layer_fields'));
    return { source: layer.source, status: layer.status as ConfigStatus };
  });
  let writeTargets: ConfigState['writeTargets'] = null;
  if (readOnly) {
    if (d.writeTargets !== undefined && d.writeTargets !== null) throw new Error(t('native.protocol.read_only_targets', { store }));
  } else {
    if (!Array.isArray(d.writeTargets)) throw new Error(t('native.protocol.no_targets', { store }));
    writeTargets = d.writeTargets.map((entry: unknown) => {
      const w = (entry ?? {}) as Rec;
      const target = w.target as WriteTarget;
      if (!shape.targets.includes(target)) throw new Error(t('native.protocol.no_target', { store, target: String(w.target) }));
      const targetStatus = w.status as ConfigStatus;
      if (!STATUSES.includes(targetStatus)) throw new Error(t('native.protocol.target_status_values'));
      return { target, status: targetStatus, writeRevision: text(w.writeRevision, 'writeRevision') };
    });
  }
  return { store, status, revision: text(d.revision, 'revision'), value, layers, writeTargets, roundTrip: value ? valueProblems(data) : null };
}

function valueProblems(data: unknown): string[] | null {
  const text = desktopAnswerText(data);
  if (text === null) return null;
  return valueSafety(text, ['data', 'value']);
}

export function storeProblem(state: ConfigState, target: WriteTarget = 'global'): 'invalid' | null {
  if (state.status !== 'ok' && state.status !== 'missing') return 'invalid';
  const write = state.writeTargets?.find((t) => t.target === target);
  if (write && write.status !== 'ok' && write.status !== 'missing') return 'invalid';
  return null;
}

export function writeRevisionOf(state: ConfigState, target: WriteTarget = 'global'): string | null {
  return state.writeTargets?.find((t) => t.target === target)?.writeRevision ?? null;
}

export interface SetConfigResult {
  state: ConfigState;
  writeTarget: WriteTarget;
  writeRevision: string;
  changed: boolean;
}

export function parseSetConfigResult(data: unknown, store: ConfigStoreName): SetConfigResult {
  const state = parseConfigState(data, store);
  const d = data as Rec;
  const writeTarget = d.writeTarget as WriteTarget;
  if (!CONFIG_STORES[store].targets.includes(writeTarget)) throw new Error(t('native.protocol.no_target', { store, target: String(d.writeTarget) }));
  const writeRevision = text(d.writeRevision, 'writeRevision');
  if (writeRevisionOf(state, writeTarget) !== writeRevision) throw new Error(t('native.protocol.revision_mismatch', { target: writeTarget }));
  if (typeof d.changed !== 'boolean') throw new Error(t('native.protocol.changed_boolean'));
  return { state, writeTarget, writeRevision, changed: d.changed };
}

export interface DesktopPort {
  request(method: DesktopMethod, params?: Record<string, unknown>): Promise<unknown>;
}

export interface DesktopConfigWritePort {
  configWrite(capability: ConfigWriteCapability, params: Record<string, unknown>, options: { confirm(): void; cancel?: WriteCancel }): Promise<unknown>;
}

const CONFIG_WRITE = claimConfigWrite();

export async function readConfig(port: DesktopPort, store: ConfigStoreName): Promise<ConfigState> {
  return parseConfigState(await port.request('get_config', { store }), store);
}

declare const WRITABLE: unique symbol;

export interface WritableStore {
  readonly [WRITABLE]: true;
  readonly store: ConfigStoreName;
  readonly target: WriteTarget;
  readonly revision: string;
}

const minted = new WeakMap<object, () => string | null>();

export type WriteKind = 'replace' | 'seed' | 'field';

export function writeProblem(state: ConfigState | null, store: ConfigStoreName, target: WriteTarget, kind: WriteKind): string | null {
  if (!state) return t('native.guard.not_read', { store });
  if (CONFIG_STORES[store].targets.length === 0 || !CONFIG_STORES[store].targets.includes(target)) return t('native.guard.no_target', { store, target });
  if (storeProblem(state, target) === 'invalid') return t('native.guard.invalid', { store });
  const targetStatus = state.writeTargets?.find((w) => w.target === target)?.status ?? null;
  if (kind === 'seed') {
    if (state.status !== 'missing' || (targetStatus !== null && targetStatus !== 'missing')) return t('native.guard.exists', { store });
  } else if (kind === 'replace') {
    if (state.status === 'missing') return t('native.guard.missing', { store });
    if (state.status !== 'ok' || !state.value) return t('native.guard.not_document', { store });
    if (state.roundTrip === null) return t('native.guard.unchecked', { store });
    if (state.roundTrip.length) return t('native.guard.round_trip', { problems: state.roundTrip.join('; '), store });
  }
  if (!writeRevisionOf(state, target)) return t('native.guard.no_revision');
  return null;
}

export const MAX_DESKTOP_REQUEST_BYTES = 64 * 1024;

export class ConfigNotSentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigNotSentError';
  }
}

export class ConfigChangedError extends ConfigNotSentError {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigChangedError';
  }
}

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export async function writeConfig(port: DesktopConfigWritePort, token: WritableStore, data: Rec, options: { cancel?: WriteCancel } = {}): Promise<SetConfigResult> {
  const check = token && typeof token === 'object' ? minted.get(token) : undefined;
  if (!check) {
    throw new ConfigNotSentError(t('native.guard.not_minted'));
  }
  minted.delete(token);
  const { store, target, revision } = token;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ConfigNotSentError(t('native.guard.not_object', { store }));
  if (store === 'pins' && data.source !== target) throw new ConfigNotSentError(t('native.guard.pins_target', { source: String(data.source), target }));
  const params = { store, data, expectedRevision: revision };
  const bytes = utf8Bytes(JSON.stringify({ schema: DESKTOP_SCHEMA, requestId: 'x'.repeat(DESKTOP_ID_LIMIT), method: 'set_config', params }));
  if (bytes > MAX_DESKTOP_REQUEST_BYTES) {
    throw new ConfigNotSentError(t('native.guard.too_large', { store, bytes, max: MAX_DESKTOP_REQUEST_BYTES }));
  }
  const confirm = () => {
    const why = check();
    if (why) throw new ConfigChangedError(why);
  };
  return parseSetConfigResult(await port.configWrite(CONFIG_WRITE, params, { confirm, cancel: options.cancel }), store);
}

export type Written = { ok: true; result: SetConfigResult };
export type Unwritten = { ok: false; kind: 'blocked' | 'refused' | 'conflict' | 'busy' | 'unknown' | 'unreachable'; why: string };
type WriteResult = Written | Unwritten | { ok: false; kind: 'locked'; why: string };

export interface StoreOperation<S extends ConfigStoreName> {
  write(store: S, data: Rec, opts: { target?: WriteTarget; kind: WriteKind }): Promise<Written | Unwritten>;
  end(): void;
}

export class StoreWriter<S extends ConfigStoreName = ConfigStoreName> {
  private lock = false;
  private staleStores: S[] | null = null;
  private readonly reading = new Map<S, number>();

  constructor(
    private readonly port: DesktopPort & DesktopConfigWritePort,
    private readonly stateOf: (store: S) => ConfigState | null,
    private readonly cancel?: () => WriteCancel | undefined,
  ) {}

  get locked(): boolean {
    return this.lock;
  }

  get stale(): readonly S[] | null {
    return this.staleStores;
  }

  markStale(stores: S[] | null): void {
    this.staleStores = stores && stores.length ? stores : null;
  }

  why(store: S, target: WriteTarget = 'global', kind: WriteKind = 'replace'): string | null {
    if (this.staleStores) return t('native.guard.stale', { stores: this.staleStores.join(t('profiles.delete.layers_join')) });
    if (this.reading.get(store)) return t('native.guard.reading', { store });
    return writeProblem(this.stateOf(store), store, target, kind);
  }

  async read(store: S, adopt: (state: ConfigState) => void): Promise<ConfigState> {
    this.reading.set(store, (this.reading.get(store) ?? 0) + 1);
    try {
      const state = await readConfig(this.port, store);
      adopt(state);
      return state;
    } finally {
      const n = (this.reading.get(store) ?? 1) - 1;
      if (n > 0) this.reading.set(store, n);
      else this.reading.delete(store);
    }
  }

  private guard(store: S, target: WriteTarget, kind: WriteKind): { token: WritableStore } | { why: string } {
    const why = this.why(store, target, kind);
    if (why) return { why };
    const from = this.stateOf(store)!;
    const token = { store, target, revision: writeRevisionOf(from, target)! } as WritableStore;
    minted.set(token, () => this.stillCurrent(store, target, kind, from, token.revision));
    return { token };
  }

  private stillCurrent(store: S, target: WriteTarget, kind: WriteKind, from: ConfigState, revision: string): string | null {
    const now = this.stateOf(store);
    const changed = t('native.guard.changed', { store });
    if (this.reading.get(store) || this.staleStores || !now) return changed;
    if (now.revision !== from.revision || writeRevisionOf(now, target) !== revision) return changed;
    return writeProblem(now, store, target, kind);
  }

  begin(): StoreOperation<S> | null {
    if (this.lock) return null;
    this.lock = true;
    let ended = false;
    return {
      write: async (store, data, opts) => (ended ? { ok: false, kind: 'blocked', why: t('native.guard.not_minted') } : this.send(store, data, opts)),
      end: () => {
        if (!ended) this.lock = false;
        ended = true;
      },
    };
  }

  async write(store: S, data: Rec, opts: { target?: WriteTarget; kind: WriteKind }): Promise<WriteResult> {
    const operation = this.begin();
    if (!operation) return { ok: false, kind: 'locked', why: '' };
    try {
      return await operation.write(store, data, opts);
    } finally {
      operation.end();
    }
  }

  private async send(store: S, data: Rec, opts: { target?: WriteTarget; kind: WriteKind }): Promise<Written | Unwritten> {
    const guarded = this.guard(store, opts.target ?? 'global', opts.kind);
    if ('why' in guarded) return { ok: false, kind: 'blocked', why: guarded.why };
    try {
      return { ok: true, result: await writeConfig(this.port, guarded.token, data, { cancel: this.cancel?.() }) };
    } catch (error) {
      const why = errorText(error);
      if (error instanceof ConfigChangedError) return { ok: false, kind: 'blocked', why };
      if (error instanceof LinkNotLiveError) return { ok: false, kind: 'unreachable', why };
      if (writeOutcome(error) === 'unknown') {
        this.markStale([store]);
        return { ok: false, kind: 'unknown', why };
      }
      const code = configErrorCode(error);
      if (code === 'revision_conflict') return { ok: false, kind: 'conflict', why };
      return { ok: false, kind: code === 'profile_apply_busy' ? 'busy' : 'refused', why };
    } finally {
      minted.delete(guarded.token);
    }
  }
}

export function writeOutcome(error: unknown): 'refused' | 'unknown' {
  if (error instanceof DesktopRequestError || error instanceof ConfigNotSentError || error instanceof LinkDownError || error instanceof DesktopMethodRefused) return 'refused';
  if (error instanceof RelayRequestError && (error.kind === 'host' || error.kind === 'not-connected' || error.kind === 'unsupported')) return 'refused';
  return 'unknown';
}

function configErrorCode(error: unknown): string | null {
  return error instanceof DesktopRequestError ? error.code : null;
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
