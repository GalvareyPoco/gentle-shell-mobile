import { writeFailure } from '../controls/controls';
import { linkFailure, type DesktopLink, type WriteCancel } from '../controls/desktopLink';
import { t } from '../i18n';
import { DesktopRequestError } from '../relay/desktop';
import { listedMatches, machineText, PAGE, parseSessionList, switchScope, TEXT, type SavedSession, type SessionsScope } from './sessions';

export interface SessionsState {
  scope: SessionsScope;
  query: string;
  entries: SavedSession[];
  nextCursor: string | null;
  loading: boolean;
  opening: string | null;
  error: string | null;
  readAt: number;
}

export interface SessionsBrowserOptions {
  link: Pick<DesktopLink, 'request' | 'write' | 'commandWrite' | 'reload' | 'connected'>;
  cancel?: () => WriteCancel;
  cwd: string;
  machine: string;
  onClose(): void;
}

export class SessionsBrowser {
  private _state: SessionsState = { scope: 'project', query: '', entries: [], nextCursor: null, loading: false, opening: null, error: null, readAt: Date.now() };
  private readonly listeners = new Set<() => void>();
  /** Which list read counts: a newer one (another scope, a reload) wins. */
  private generation = 0;
  /** A `new_session` on its way: another tap sends nothing more. */
  private creating = false;

  constructor(private readonly options: SessionsBrowserOptions) {}

  get state(): SessionsState {
    return this._state;
  }

  snapshot = (): SessionsState => this._state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async load(more = false): Promise<void> {
    if (this._state.opening) return;
    const cursor = more ? this._state.nextCursor : null;
    if (more && !cursor) return;
    const generation = ++this.generation;
    const scope = this._state.scope;
    this.update({ loading: true, error: null });
    try {
      const params: Record<string, unknown> = { scope, limit: PAGE };
      if (cursor) params.cursor = cursor;
      const page = parseSessionList(await this.options.link.request('list_sessions', params));
      if (generation !== this.generation) return;
      this.update({ entries: more ? [...this._state.entries, ...page.sessions] : page.sessions, nextCursor: page.nextCursor, loading: false, readAt: Date.now() });
    } catch (error) {
      if (generation !== this.generation) return;
      this.update({ entries: [], nextCursor: null, loading: false, error: this.reason(error) });
    }
  }

  setScope(scope: SessionsScope): void {
    if (scope === this._state.scope) return;
    this.update({ scope, entries: [], nextCursor: null });
    void this.load();
  }

  setQuery(query: string): void {
    this.update({ query });
  }

  visible(): SavedSession[] {
    const q = this._state.query.trim().toLowerCase();
    return this._state.entries.filter((e) => listedMatches(q, e.name, e.firstMessage, e.project));
  }

  openFirst(): void {
    const first = this.visible()[0];
    if (first) this.open(first);
  }

  /**
   * The current session just closes the screen; another of this project switches by id in this tab;
   * another folder's can't open from another machine's tab (`refuse_elsewhere`).
   */
  open(entry: SavedSession): void {
    if (entry.current) return this.options.onClose();
    if (this._state.opening) return;
    const where = switchScope(this._state.scope, entry, this.options.cwd);
    if (!where) {
      this.update({ error: machineText(TEXT.remoteElsewhere, this.options.machine) });
      return;
    }
    this.update({ opening: entry.id, loading: false, error: null });
    void this.switchTo(entry, where);
  }

  async newSession(): Promise<void> {
    if (this.creating) return;
    this.creating = true;
    try {
      const record = await this.options.link.commandWrite({ type: 'new_session' }, { cancel: this.options.cancel?.() });
      const data = (record.data ?? {}) as Record<string, unknown>;
      if (data.cancelled === true) return;
      this.options.link.reload();
      this.options.onClose();
    } catch (error) {
      this.update({ error: this.writeReason(error) ?? this.reason(error) });
    } finally {
      this.creating = false;
    }
  }

  private async switchTo(entry: SavedSession, where: { scope?: 'project' }): Promise<void> {
    try {
      const data = ((await this.options.link.write('switch_session', { id: entry.id, ...where }, { cancel: this.options.cancel?.() })) ?? {}) as Record<string, unknown>;
      if (data.cancelled === true) {
        this.update({ opening: null, error: TEXT.switchCancelled });
        return;
      }
      if (data.changed === true) this.options.link.reload();
      this.update({ opening: null });
      this.options.onClose();
    } catch (error) {
      // A session that isn't this project's there (`not_found` where only the project was searched)
      // can't open from here.
      const elsewhere = error instanceof DesktopRequestError && error.code === 'not_found' && where.scope === 'project';
      this.update({ opening: null, error: elsewhere ? machineText(TEXT.remoteElsewhere, this.options.machine) : (this.writeReason(error) ?? this.reason(error)) });
    }
  }

  private writeReason(error: unknown): string | null {
    const failure = writeFailure(error);
    const why = error instanceof Error ? error.message : String(error);
    const what = t('native.sessions.write_what');
    if (failure === 'not-sent') return t('native.controls.not_changed', { what, reason: why });
    if (failure === 'unknown') {
      this.options.link.reload();
      return t('native.controls.outcome_unknown', { reason: why, what: `${what.charAt(0).toLowerCase()}${what.slice(1)}` });
    }
    return null;
  }

  private reason(error: unknown): string {
    const failure = linkFailure(error, this.options.link);
    const machine = this.options.machine;
    if (failure.kind === 'down') return machineText(TEXT.remoteDown, machine);
    if (failure.kind === 'unserved') return machineText(TEXT.remoteUnserved, machine);
    return machineText(TEXT.remoteFailed, machine, failure.message);
  }

  private update(patch: Partial<SessionsState>): void {
    this._state = { ...this._state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
