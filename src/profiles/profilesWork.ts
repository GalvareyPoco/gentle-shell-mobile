import { busyText } from '../controls/controls';
import { linkFailure, LinkNotLiveError, WRITE_LIVE_LIMIT_MS, WriteCancelledError, type DesktopLink, type WriteCancel } from '../controls/desktopLink';
import { t } from '../i18n';
import { errorText, readConfig, StoreWriter, writeOutcome, writeRevisionOf, type ConfigState, type WriteKind, type WriteResult, type WriteTarget } from '../settings/desktopConfig';
import {
  changeCount,
  deleteProfile,
  documentToSave,
  duplicateProfile,
  EMPTY_DRAFT,
  followedFallbacks,
  newProfile,
  profileNames,
  renameProfile,
  whatBecame,
  type Draft,
  type ProfileChange,
} from './document';
import { pinsName, pinStatus, REPO_PIN_LABEL, type PinStatus } from './pins';
import { exportText, importProfile, type ProfileImport } from './transfer';

type Rec = Record<string, unknown>;
type Store = 'profiles' | 'pins' | 'profile_fallbacks';
type Mode = 'session' | 'default';

export type Tone = 'info' | 'good' | 'warn' | 'bad';

export interface ProfilesState {
  readonly stores: Readonly<Record<Store, ConfigState | null>>;
  readonly failures: Readonly<Partial<Record<Store, string>>>;
  readonly loadError: string | null;
  readonly binding: { kind: string; profile: string | null } | null;
  readonly selected: string | null;
  readonly draft: Draft;
  readonly unsaved: number;
  readonly status: { text: string; tone: Tone } | null;
  readonly notice: string | null;
  readonly busy: boolean;
  readonly stale: boolean;
  readonly staleError: string | null;
}

export const NOTHING_READ: ProfilesState = {
  stores: { profiles: null, pins: null, profile_fallbacks: null },
  failures: {},
  loadError: null,
  binding: null,
  selected: null,
  draft: EMPTY_DRAFT,
  unsaved: 0,
  status: null,
  notice: null,
  busy: false,
  stale: false,
  staleError: null,
};

export type Leave = { kind: 'switch'; name: string } | { kind: 'new' } | { kind: 'duplicate' } | { kind: 'away'; what: 'screen' | 'machine'; go(): void };

type Confirmation =
  | { kind: 'importConfirm'; imported: ProfileImport; replace: boolean }
  | { kind: 'delete'; name: string }
  | { kind: 'publish'; name: string; declare: boolean; folder: string | null; revision: string | null; saveFirst: number }
  | { kind: 'apply'; name: string; mode: Mode; title: string; message: string; token: string; saved: boolean };

export type Question = Confirmation | { kind: 'unsaved'; leave: Leave } | { kind: 'name'; mode: 'new' | 'duplicate' } | { kind: 'import' } | { kind: 'export'; name: string; text: string };

export type Operation =
  | Confirmation
  | { kind: 'save' | 'discard' | 'reread' | 'clear' | 'pin' | 'export' | 'askImport' | 'askDelete' }
  | { kind: 'seed'; document: Rec }
  | { kind: 'new' | 'duplicate' | 'rename'; name: string }
  | { kind: 'askImportOf'; imported: ProfileImport }
  | { kind: 'askPublish'; folder: string }
  | { kind: 'use'; mode: Mode };

export interface ProfilesView {
  draw(state: ProfilesState): void;
  ask(question: Question | null): void;
  show(editor: boolean): void;
}

type Sent = { ok: true; changed: boolean; state: ConfigState } | Extract<WriteResult, { ok: false }>;
type Refused = Exclude<Sent, { ok: true }>;
type Change = ProfileChange & { pins: PinStatus | null };
type Lost = { change: Change; why: string; found: { became: ReturnType<typeof whatBecame>; chosen: boolean; edits: string } | null };
type WriteOptions = { target?: WriteTarget; select?: string | null; keepDraft?: boolean; change?: Change; kind: WriteKind };

const withoutPeriod = (why: string) => why.replace(/\.$/, '');

const NOTE_TEXT = (notes: unknown): string =>
  (Array.isArray(notes) ? notes : [])
    .map((n) => (n && typeof (n as Rec).text === 'string' ? ((n as Rec).text as string).trim() : ''))
    .filter(Boolean)
    .join(' ');

export function carryProblem(state: ConfigState): string | null {
  if (state.roundTrip === null) return t('native.profiles.unchecked');
  return state.roundTrip.length ? state.roundTrip.join('; ') : null;
}

export function pinsProblem({ stores, failures }: ProfilesState): string | null {
  if (failures.pins) return t('native.profiles.pins_unread', { error: failures.pins });
  return stores.pins && (stores.pins.status === 'invalid' || stores.pins.layers.some((l) => l.status === 'invalid')) ? t('native.profiles.pins_invalid') : null;
}

function unsavedIn({ stores: { profiles }, selected, draft }: ProfilesState): number {
  return profiles?.status === 'ok' && profiles.value && selected ? changeCount(profiles.value, selected, draft) : 0;
}

export class ProfilesWork {
  private readonly writer: StoreWriter<Store>;
  private now = NOTHING_READ;
  private place = { machine: '', session: false };
  private underWay = false;
  private refusedMeanwhile = false;
  private lastSaid: ProfilesState['status'] = null;
  private saved: string | null = null;
  private lost: Lost | null = null;

  constructor(
    private readonly link: DesktopLink,
    private readonly view: ProfilesView,
    private readonly cancel: () => WriteCancel | undefined = () => undefined,
  ) {
    this.writer = new StoreWriter<Store>(link, (store) => this.now.stores[store], cancel);
  }

  get state(): ProfilesState {
    return this.now;
  }

  open(place: { machine: string; session: boolean }): { ready: Promise<boolean>; stop(): void } {
    let live = true;
    this.place = place;
    return {
      ready: this.readAll(() => live),
      stop: () => {
        live = false;
      },
    };
  }

  edit(change: (draft: Draft) => Draft): void {
    this.update({ draft: change(this.now.draft) });
  }

  say(text: string, tone: Tone): void {
    this.lastSaid = { text, tone };
    this.update({ status: this.lastSaid });
  }

  leave(to: Leave, unsaved: 'ask' | 'drop' | 'save' = 'ask'): boolean {
    if (unsaved === 'save') {
      void this.alone(() => this.saveThen((saved) => this.goTo(to, saved)));
      return false;
    }
    if (unsaved === 'drop') {
      this.update({ draft: EMPTY_DRAFT });
      this.goTo(to, false);
      return false;
    }
    if (to.kind === 'switch' && to.name === this.now.selected) {
      this.view.show(true);
      return false;
    }
    if (this.now.unsaved > 0) {
      this.view.ask({ kind: 'unsaved', leave: to });
      return true;
    }
    if (to.kind !== 'away') this.goTo(to, false);
    return false;
  }

  async run(operation: Operation): Promise<void> {
    switch (operation.kind) {
      case 'askDelete':
        return this.askDelete();
      case 'askImportOf':
        return this.view.ask({ kind: 'importConfirm', imported: operation.imported, replace: this.isTaken(operation.imported) });
      case 'askPublish':
        return this.askPublish(operation.folder);
      case 'askImport':
        return this.savingFirst(() => this.view.ask({ kind: 'import' }));
      case 'export':
        return this.savingFirst(() => this.export());
      default:
        return this.alone(() => this.change(operation));
    }
  }

  private savingFirst(then: () => void): Promise<void> | void {
    return this.now.unsaved > 0 ? this.alone(() => this.saveThen(then)) : then();
  }

  private async alone(operation: () => Promise<void> | void): Promise<void> {
    if (this.underWay) {
      this.refusedMeanwhile = true;
      return this.update({ status: { text: t('native.profiles.under_way'), tone: 'bad' } });
    }
    this.underWay = true;
    this.refusedMeanwhile = false;
    this.lastSaid = this.now.status;
    this.saved = null;
    this.update({ busy: true });
    try {
      await operation();
    } finally {
      this.underWay = false;
      this.saved = null;
      this.update({ busy: false, ...(this.refusedMeanwhile ? { status: this.lastSaid } : {}) });
    }
  }

  private async change(operation: Exclude<Operation, { kind: 'askDelete' | 'askImportOf' | 'askPublish' | 'askImport' | 'export' }>): Promise<void> {
    switch (operation.kind) {
      case 'save':
        return this.saveThen();
      case 'discard':
        this.update({ draft: EMPTY_DRAFT });
        return this.say(t('native.profiles.discarded'), 'info');
      case 'reread':
        await this.rereadStale();
        return this.goOnFromLost();
      case 'seed':
        if ((await this.writeStore('profiles', operation.document, { select: 'current', kind: 'seed' })).ok) this.say(t('profiles.notice.seeded'), 'info');
        return;
      case 'new':
      case 'duplicate':
        return this.add(operation.kind, operation.name);
      case 'rename':
        return this.rename(operation.name);
      case 'delete':
        return this.remove(operation.name);
      case 'importConfirm':
        return this.addImport(operation.imported, operation.replace);
      case 'use':
        return this.use(operation.mode);
      case 'apply':
        if (operation.saved) this.saved = operation.name;
        return this.apply(operation.name, operation.mode, operation.token);
      case 'clear':
        return this.clearBinding();
      case 'pin':
        return this.pin();
      case 'publish':
        return this.publish(operation);
    }
  }

  private update(patch: Partial<ProfilesState>): void {
    const next = { ...this.now, ...patch };
    this.now = { ...next, unsaved: unsavedIn(next) };
    this.view.draw(this.now);
  }

  private get document(): Rec | null {
    return this.now.stores.profiles?.value ?? null;
  }

  private get unreachable(): string {
    return t('native.profiles.unreachable', { machine: this.place.machine, seconds: Math.round(WRITE_LIVE_LIMIT_MS / 1000) });
  }

  private adopt(store: Store, state: ConfigState, select?: string | null, keepDraft = false): void {
    this.update({ stores: { ...this.now.stores, [store]: state }, failures: { ...this.now.failures, [store]: undefined } });
    if (store !== 'profiles') return;
    if (select !== undefined) this.update({ selected: select, draft: keepDraft ? this.now.draft : EMPTY_DRAFT });
    const current = this.now.selected;
    if (current && state.status === 'ok' && state.value && !profileNames(state.value).includes(current)) {
      this.update({ selected: null, draft: EMPTY_DRAFT, notice: t('native.profiles.gone', { name: current }) });
    }
  }

  private adoptLost({ change }: Lost, state: ConfigState): Lost['found'] {
    const { from, to } = change;
    const stored = state.status === 'ok' ? state.value : null;
    const became = stored ? whatBecame(change, stored) : 'unknown';
    const names = stored ? profileNames(stored) : [];
    const { selected, unsaved } = this.now;
    const chosen = selected === from;
    if (chosen && became === 'done') {
      this.adopt('profiles', state, to ?? names[0] ?? null, to !== undefined);
    } else if (chosen && unsaved > 0 && stored && !names.includes(from)) {
      const moved = to !== undefined && names.includes(to);
      this.update({ stores: { ...this.now.stores, profiles: state }, selected: moved ? to : from });
      return { became, chosen, edits: ` ${moved ? t('native.profiles.edits_moved', { to }) : t('native.profiles.edits_alone', { name: from })}` };
    } else {
      this.adopt('profiles', state);
    }
    return { became, chosen, edits: this.now.unsaved > 0 ? ` ${t('native.profiles.edits_stay')}` : '' };
  }

  private async readAll(live: () => boolean): Promise<boolean> {
    const { machine } = this.place;
    let profiles: ConfigState;
    try {
      profiles = await readConfig(this.link, 'profiles');
    } catch (error) {
      if (!live()) return false;
      const failure = linkFailure(error, this.link);
      this.update({
        loadError:
          failure.kind === 'unserved'
            ? t('profiles.error.remote_unserved', { machine })
            : failure.kind === 'down'
              ? t('profiles.error.remote_down', { machine })
              : `${t('profiles.error.cannot_open_prefix')} ${failure.message}`,
      });
      return false;
    }
    if (!live()) return false;
    const value = profiles.status === 'ok' ? profiles.value : null;
    this.adopt('profiles', profiles, value ? (typeof value.active === 'string' ? value.active : (profileNames(value)[0] ?? null)) : null);
    for (const store of ['pins', 'profile_fallbacks'] as const) {
      if (!live()) return false;
      await this.tryRead(store);
    }
    await this.readBinding();
    return true;
  }

  private async read(store: Store): Promise<void> {
    try {
      await this.writer.read(store, (state) => {
        if (store === 'profiles' && this.lost) this.lost.found = this.adoptLost(this.lost, state);
        else this.adopt(store, state);
      });
    } catch (error) {
      if (store !== 'profiles') this.update({ failures: { ...this.now.failures, [store]: errorText(error) } });
      throw error;
    }
  }

  private async tryRead(store: Store): Promise<void> {
    await this.read(store).catch(() => undefined);
  }

  private async readBinding(): Promise<void> {
    if (!this.place.session) return;
    await this.link.request('get_profile_binding').then(
      (data) => {
        const d = (data ?? {}) as Rec;
        this.update({ binding: { kind: String(d.kind ?? ''), profile: typeof d.profile === 'string' ? d.profile : null } });
      },
      () => this.update({ binding: null }),
    );
  }

  private markStale(stores: readonly Store[] | null): void {
    this.writer.markStale(stores ? [...stores] : null);
    this.update({ stale: !!this.writer.stale });
  }

  private async rereadStale(): Promise<void> {
    const pending = this.writer.stale;
    if (!pending) return;
    this.update({ staleError: null });
    try {
      for (const store of pending) await this.read(store);
      this.markStale(null);
    } catch (error) {
      this.update({ staleError: t('native.profiles.reread_failed', { stores: pending.join(t('profiles.delete.layers_join')), error: errorText(error) }) });
    }
  }

  private async send(store: Store, data: Rec, { target, kind, select, keepDraft, change }: WriteOptions): Promise<Sent> {
    const sent = await this.writer.write(store, data, { target, kind });
    if (sent.ok) {
      this.adopt(store, sent.result.state, select, keepDraft);
      if (store === 'profiles') await this.tryRead('pins');
      return { ok: true, changed: sent.result.changed, state: sent.result.state };
    }
    if (sent.kind === 'unknown') {
      if (change) this.lost = { change, why: withoutPeriod(sent.why), found: null };
      this.markStale(this.writer.stale);
      await this.rereadStale();
    } else if (sent.kind === 'conflict') {
      await this.tryRead(store);
    }
    return sent;
  }

  private async writeStore(store: Store, data: Rec, options: WriteOptions): Promise<Sent> {
    const { unreachable } = this;
    const editing = this.now.selected !== null && this.now.unsaved > 0;
    const sent = await this.send(store, data, options);
    if (sent.ok) return sent;
    if (this.saved !== null) this.fail(this.refusalAfterSave(store, sent, unreachable));
    else if (!options.change || !this.lost?.found) this.say(this.refusal(store, sent, unreachable, editing && this.now.selected === null), 'bad');
    return sent;
  }

  private fail(text: string, tone: Tone = 'bad'): void {
    this.say(this.saved === null ? text : `${t('profiles.say.saved_prefix')}${this.saved}${t('profiles.say.named_suffix')} ${text}`, tone);
  }

  private refusalAfterSave(store: Store, { kind, why }: Refused, unreachable: string): string {
    const notWritten = (reason: string) => t('native.profiles.store_not_written', { store, why: withoutPeriod(reason) });
    switch (kind) {
      case 'conflict':
        return notWritten(t('native.profiles.pins_store_changed'));
      case 'busy':
        return notWritten(t('native.profiles.applying_now'));
      case 'unknown':
        return t('native.profiles.store_write_unknown', { store, why: withoutPeriod(why) });
      case 'blocked':
        return why;
      case 'unreachable':
        return notWritten(unreachable);
      default:
        return notWritten(why);
    }
  }

  private refusal(store: Store, { kind, why }: Refused, unreachable: string, gone: boolean): string {
    switch (kind) {
      case 'conflict':
        return `${t('profiles.error.conflict_prefix')}${store}${t(gone ? 'profiles.error.conflict_deleted_suffix' : 'profiles.error.conflict_suffix')}`;
      case 'busy':
        return `${t('profiles.error.busy_save_prefix')}${store}${t('profiles.error.busy_save_suffix')}`;
      case 'unknown':
        return t(gone ? 'native.profiles.write_unknown_gone' : 'native.profiles.write_unknown', { why: withoutPeriod(why), store });
      case 'locked':
        return t('native.profiles.under_way');
      case 'blocked':
        return why;
      case 'unreachable':
        return `${t('profiles.error.not_saved_prefix')} ${unreachable}${store === 'profiles' ? t('native.profiles.edits_stay_until_back') : ''}`;
      default:
        return `${t('profiles.error.not_saved_prefix')} ${why}`;
    }
  }

  private async saveThen(then?: (saved: boolean) => Promise<void> | void): Promise<void> {
    const { selected: name, draft } = this.now;
    const current = this.document;
    if (!name || !current) return;
    if (changeCount(current, name, draft) === 0) return void (await then?.(false));
    let data: Rec;
    try {
      data = JSON.parse(documentToSave(current, name, draft)) as Rec;
    } catch (error) {
      return this.say(`${t('profiles.error.not_saved_prefix')} ${errorText(error)}`, 'bad');
    }
    const sent = await this.writeStore('profiles', data, { kind: 'replace' });
    if (!sent.ok) return;
    this.update({ draft: EMPTY_DRAFT, notice: null });
    const rewritten = JSON.stringify(sent.state.value) !== JSON.stringify(data);
    this.say(`${t('profiles.say.saved_prefix')}${name}${t('profiles.say.named_suffix')}${rewritten ? t('native.profiles.rewritten') : ''}`, 'good');
    this.saved = name;
    await then?.(true);
  }

  private goTo(to: Leave, saved: boolean): void {
    if (to.kind === 'away') return to.go();
    if (to.kind !== 'switch') return this.view.ask({ kind: 'name', mode: to.kind });
    this.update({ selected: to.name, draft: EMPTY_DRAFT, notice: null });
    this.view.show(true);
    this.say(`${t(saved ? 'profiles.say.saved_showing_prefix' : 'profiles.say.showing_prefix')}${to.name}${t('profiles.say.named_suffix')}`, 'info');
  }

  private async use(mode: Mode): Promise<void> {
    const { selected, stores } = this.now;
    if (!selected) return;
    if (mode === 'default' && stores.profiles && carryProblem(stores.profiles)) return this.say(t('native.profiles.make_default_off'), 'bad');
    await this.saveThen(() => this.apply(selected, mode));
  }

  private async apply(name: string, mode: Mode, token?: string): Promise<void> {
    this.view.ask(null);
    const { profiles } = this.now.stores;
    if (mode === 'default' && (!profiles || carryProblem(profiles))) return this.fail(t('native.profiles.make_default_off'));
    if (this.writer.stale) return this.fail(this.writer.why('profiles')!);
    this.say(`${t('profiles.say.applying_prefix')}${name}${t('profiles.say.applying_suffix')}`, 'info');
    const { unreachable } = this;
    const notApplied = (why: string) => this.fail(`"${name}"${t('profiles.say.not_applied_mid')} ${why}`);
    let result: Rec;
    try {
      result = ((await this.link.write('apply_profile', token ? { profile: name, mode, confirmation: token } : { profile: name, mode }, { cancel: this.cancel() })) ?? {}) as Rec;
    } catch (error) {
      if (error instanceof WriteCancelledError) return;
      if (error instanceof LinkNotLiveError) return notApplied(unreachable);
      if (writeOutcome(error) === 'unknown') {
        this.fail(t('native.profiles.apply_unknown', { name, error: errorText(error) }));
        this.markStale(['profiles', 'pins']);
        await this.rereadStale();
        return this.readBinding();
      }
      const busy = busyText(error);
      return busy === null ? notApplied(errorText(error)) : this.fail(busy);
    }
    if (result.profile !== name || result.mode !== mode) {
      this.fail(t('native.profiles.apply_mismatch', { name }));
      return this.rereadApplied(true);
    }
    if (result.status === 'confirmation_required') {
      const c = (result.confirmation ?? {}) as Rec;
      if (typeof c.token !== 'string' || !c.token) return notApplied(t('native.profiles.no_token'));
      this.lastSaid = null;
      this.update({ status: null });
      this.view.ask({ kind: 'apply', name, mode, title: String(c.title ?? ''), message: String(c.message ?? ''), token: c.token, saved: this.saved !== null });
    } else if (result.status === 'applied') {
      this.say(NOTE_TEXT(result.notes) || `${t('profiles.say.applied_prefix')}${name}${t('profiles.say.named_suffix')}`, 'good');
      await this.rereadApplied(mode === 'default');
    } else if (result.status === 'not_applied') {
      const failed = (Array.isArray(result.notes) ? (result.notes as Rec[]) : []).some((n) => n.level !== 'info');
      this.fail(NOTE_TEXT(result.notes) || `${t('profiles.say.shell_did_not_apply_prefix')}${name}${t('profiles.say.named_suffix')}`, failed ? 'bad' : 'info');
    } else {
      notApplied(t('native.profiles.unknown_status', { status: String(result.status) }));
    }
  }

  private async rereadApplied(stores: boolean): Promise<void> {
    if (stores) {
      await this.tryRead('profiles');
      await this.tryRead('pins');
    }
    await this.readBinding();
  }

  private async clearBinding(): Promise<void> {
    this.say(t('native.profiles.clearing'), 'info');
    await this.sendClear();
    await this.readBinding();
  }

  private async sendClear(): Promise<void> {
    const { unreachable } = this;
    try {
      const d = ((await this.link.write('clear_profile_binding', {}, { cancel: this.cancel() })) ?? {}) as Rec;
      const after = (d.binding ?? {}) as Rec;
      if (d.status === 'cleared') {
        this.say(typeof after.profile === 'string' ? `${t('profiles.session.cleared_prefix')}${after.profile}${t('profiles.say.named_suffix')}` : t('profiles.session.cleared_none'), 'good');
      } else if (d.status === 'unchanged') {
        this.say(t('profiles.session.nothing_to_clear'), 'info');
      } else {
        this.say(t(d.status === 'not_cleared' ? 'profiles.session.not_cleared' : 'profiles.session.clear_mismatch'), 'bad');
      }
    } catch (error) {
      this.say(
        error instanceof LinkNotLiveError
          ? `${t('profiles.session.clear_failed_prefix')} ${unreachable}`
          : writeOutcome(error) === 'unknown'
            ? t('native.profiles.clear_unknown', { error: errorText(error) })
            : `${t('profiles.session.clear_failed_prefix')} ${errorText(error)}`,
        'bad',
      );
    }
  }

  private async pin(): Promise<void> {
    const { selected: name, stores } = this.now;
    const pin = pinStatus(stores.pins);
    if (!name || !pin || !stores.pins) return;
    const set = !pinsName(pin.local, name);
    const revision = writeRevisionOf(stores.pins, 'local');
    const problem = pinsProblem(this.now);
    await this.saveThen(async () => {
      if (problem) return this.fail(problem);
      const pins = this.now.stores.pins;
      const now = pinStatus(pins);
      if (!now || !pins) return this.fail(t('profiles.pin.not_a_worktree'));
      if (writeRevisionOf(pins, 'local') !== revision || !pinsName(now.local, name) !== set) {
        return this.fail(t('native.profiles.pins_changed_pressed'), 'warn');
      }
      if (!(await this.writePin('local', set ? name : null)).ok) return;
      this.say(set ? `${t('profiles.pin.pinned_rpc_prefix')}${name}${t('profiles.pin.pinned_rpc_mid')}` : t('profiles.pin.removed_clone_rpc'), 'good');
    });
  }

  private askPublish(folder: string): void {
    const { selected: name, stores, unsaved } = this.now;
    const pin = pinStatus(stores.pins);
    if (!name || !pin || !stores.pins) return;
    this.view.ask({ kind: 'publish', name, declare: !pinsName(pin.repo, name), folder, revision: writeRevisionOf(stores.pins, 'repo'), saveFirst: unsaved });
  }

  private async publish({ name, declare, folder, revision }: Extract<Confirmation, { kind: 'publish' }>): Promise<void> {
    const problem = pinsProblem(this.now);
    await this.saveThen(async () => {
      if (!folder) return;
      if (problem) return this.fail(problem);
      const pins = this.now.stores.pins;
      const now = pinStatus(pins);
      if (!now || !pins) return this.fail(t('native.profiles.not_a_worktree_publish'));
      const declareNow = !pinsName(now.repo, name);
      if (writeRevisionOf(pins, 'repo') !== revision || declareNow !== declare) {
        this.fail(t('native.profiles.pins_changed_asked'), 'warn');
        return this.view.ask({ kind: 'publish', name, declare: declareNow, folder, revision: writeRevisionOf(pins, 'repo'), saveFirst: 0 });
      }
      const sent = await this.writePin('repo', declare ? name : null);
      if (!sent.ok) return;
      this.say(
        !sent.changed
          ? `${t('profiles.publish.already_prefix')}${REPO_PIN_LABEL}${t('profiles.publish.already_suffix')}`
          : declare
            ? `${t('profiles.publish.declared_prefix')}${name}${t('profiles.publish.declared_mid')}${REPO_PIN_LABEL}${t('profiles.publish.declared_suffix')}`
            : `${t('profiles.publish.removed_prefix')}${REPO_PIN_LABEL}${t('profiles.publish.removed_suffix')}`,
        'good',
      );
    });
  }

  private writePin(source: 'local' | 'repo', profile: string | null): Promise<Sent> {
    return this.writeStore('pins', { source, profile }, { target: source, kind: 'field' });
  }

  private async add(how: 'new' | 'duplicate', typed: string): Promise<void> {
    const current = this.document;
    if (!current) return;
    const from = this.now.selected;
    const name = how === 'new' ? typed.trim() : typed.trim() || `${from}-copy`;
    let next: Rec;
    try {
      next = how === 'new' ? newProfile(current, name) : duplicateProfile(current, from ?? '', typed);
    } catch (error) {
      return this.say(errorText(error), 'bad');
    }
    const sent = await this.writeStore('profiles', next, { select: name, kind: 'replace' });
    if (!sent.ok) return;
    this.view.show(true);
    this.update({ notice: null });
    this.say(
      `${t('profiles.name.renamed_prefix')}${name}${how === 'new' ? t('profiles.name.created_mid') : `${t('profiles.name.duplicated_mid')}${from}${t('profiles.say.named_suffix')}`}`,
      'good',
    );
  }

  private askDelete(): void {
    const { selected: name, stores, failures } = this.now;
    if (!name) return;
    if (name === this.document?.active) return this.say(`${t('profiles.delete.active_prefix')} ${name}${t('profiles.delete.active_suffix')}`, 'bad');
    if (!stores.pins || pinsProblem(this.now)) return this.say(t('native.profiles.delete_waits_pins', { name }), 'bad');
    const pin = pinStatus(stores.pins);
    const layers = [pin && pinsName(pin.local, name) ? t('native.profiles.local_pin') : null, pin && pinsName(pin.repo, name) ? t('native.profiles.repo_pin') : null].filter(Boolean);
    if (layers.length) {
      return this.say(`${t('profiles.delete.pinned_prefix')}${name}${t('profiles.delete.pinned_mid')}${layers.join(t('profiles.delete.layers_join'))}${t('profiles.delete.pinned_suffix')}`, 'bad');
    }
    if (!stores.profile_fallbacks && !failures.profile_fallbacks) return this.say(t('native.profiles.delete_waits_fallbacks'), 'info');
    const problem = this.fallbacksProblem(name);
    if (problem) return this.say(t('native.profiles.fallbacks_read_only', { name, problem }), 'bad');
    this.view.ask({ kind: 'delete', name });
  }

  private followed(from: string, to?: string): Rec | null {
    const state = this.now.stores.profile_fallbacks;
    return state?.status === 'ok' && state.value ? followedFallbacks(state.value, from, to) : null;
  }

  private fallbacksProblem(from: string, to?: string): string | null {
    return this.followed(from, to) ? carryProblem(this.now.stores.profile_fallbacks!) : null;
  }

  private async writeChange(change: Change, select: string | null): Promise<void> {
    const sent = await this.writeStore('profiles', change.sent, { select, keepDraft: change.to !== undefined, change, kind: 'replace' });
    if (sent.ok) return this.follow(change, true);
    if (sent.kind === 'unknown') return this.goOnFromLost();
  }

  private async goOnFromLost(): Promise<void> {
    const { lost } = this;
    if (!lost?.found) return;
    this.lost = null;
    const { change, why, found } = lost;
    const { from, to } = change;
    if (found.became === 'done') {
      await this.tryRead('pins');
      return this.follow(change, found.chosen, `${t('native.profiles.lost_done', { why })} `);
    }
    const { machine } = this.place;
    const text =
      found.became === 'not_done'
        ? t(to === undefined ? 'native.profiles.lost_not_deleted' : 'native.profiles.lost_not_renamed', { name: from, why })
        : to === undefined
          ? t('native.profiles.lost_delete_unknown', { name: from, why, machine })
          : t('native.profiles.lost_rename_unknown', { from, to, why, machine });
    this.say(`${text}${found.edits}`, 'bad');
  }

  private follow(change: Change, chosen: boolean, lead = ''): Promise<void> {
    return change.to === undefined ? this.followDelete(change.from, chosen, lead) : this.followRename(change, change.to, lead);
  }

  private async remove(name: string): Promise<void> {
    const current = this.document;
    if (!current) return;
    let next: Rec;
    try {
      next = deleteProfile(current, name);
    } catch (error) {
      return this.say(`${t('profiles.delete.not_deleted_prefix')} ${errorText(error)}`, 'bad');
    }
    await this.writeChange({ from: name, before: current, sent: next, pins: null }, profileNames(next)[0] ?? null);
  }

  private async followDelete(name: string, chosen: boolean, lead: string): Promise<void> {
    const { machine } = this.place;
    if (chosen) this.view.show(false);
    const deleted = `${lead}${t('profiles.delete.deleted_prefix')}${name}${t('profiles.say.named_suffix')}`;
    if (!this.now.stores.profile_fallbacks) return this.say(`${deleted} ${t('native.profiles.deleted_fallbacks_unread', { name, machine })}`, 'warn');
    const followed = this.followed(name);
    const second = followed && (await this.send('profile_fallbacks', followed, { kind: 'replace' }));
    if (!second || second.ok) return this.say(deleted, 'good');
    if (second.kind === 'unknown') return this.say(`${deleted} ${t('native.profiles.deleted_fallbacks_unknown', { name, machine, why: withoutPeriod(second.why) })}`, 'bad');
    this.say(`${lead}${t('native.profiles.deleted_fallbacks_failed', { name, machine, why: second.kind === 'conflict' ? t('native.profiles.fallbacks_changed') : withoutPeriod(second.why) })}`, 'bad');
  }

  private async rename(answer: string): Promise<void> {
    const { selected: from, stores, failures } = this.now;
    const current = this.document;
    if (!from || !current) return;
    let next: Rec;
    try {
      next = renameProfile(current, from, answer);
    } catch (error) {
      return this.say(errorText(error), 'bad');
    }
    const to = answer.trim();
    if (failures.pins || !stores.pins) return this.say(t('native.profiles.rename_waits_pins', { name: from }), 'bad');
    if (!stores.profile_fallbacks && !failures.profile_fallbacks) return this.say(t('native.profiles.rename_waits_fallbacks'), 'info');
    const problem = this.fallbacksProblem(from, to);
    if (problem) return this.say(t('native.profiles.rename_fallbacks_read_only', { name: from, problem }), 'bad');
    await this.writeChange({ from, to, before: current, sent: next, pins: pinStatus(stores.pins) }, to);
  }

  private async followRename({ from, pins: pinBefore }: Change, to: string, lead: string): Promise<void> {
    const { machine } = this.place;
    this.update({ notice: null });
    let message = `${lead}${t('profiles.name.renamed_prefix')}${from}${t('profiles.name.renamed_mid')}${to}${t('profiles.say.named_suffix')}`;
    let tone: Tone = 'good';
    if (pinBefore && pinsName(pinBefore.repo, from)) {
      message += `${t('profiles.name.declaration_still_names_prefix')}${REPO_PIN_LABEL}${t('profiles.name.declaration_still_names_mid')}${from}${t('profiles.name.declaration_still_names_suffix')}`;
    }
    if (!this.now.stores.profile_fallbacks) {
      message += t('native.profiles.renamed_fallbacks_unread', { from, machine });
      tone = 'warn';
    } else {
      const followed = this.followed(from, to);
      const second = followed && (await this.send('profile_fallbacks', followed, { kind: 'replace' }));
      if (second && !second.ok) {
        tone = 'bad';
        message +=
          second.kind === 'unknown'
            ? t('native.profiles.renamed_fallbacks_unknown', { why: withoutPeriod(second.why), from, to, machine })
            : ` ${t('profiles.import.fallbacks_failed_prefix')} ${second.kind === 'conflict' ? t('native.profiles.fallbacks_changed') : withoutPeriod(second.why)}.${t('native.profiles.renamed_fallbacks_tail', { from, to, machine })}`;
      }
    }
    if (pinBefore && pinsName(pinBefore.local, from) && this.clonePinStillNames(from)) {
      const third = await this.send('pins', { source: 'local', profile: to }, { target: 'local', kind: 'field' });
      if (third.ok) {
        message += t('profiles.name.clone_pin_followed');
      } else {
        tone = 'bad';
        message +=
          third.kind === 'unknown'
            ? t('native.profiles.renamed_pin_unknown', { why: withoutPeriod(third.why), from, to })
            : t('native.profiles.renamed_pin_failed', { why: third.kind === 'conflict' ? t('native.profiles.pins_store_changed') : withoutPeriod(third.why), from, to });
      }
    }
    this.say(message, tone);
  }

  private clonePinStillNames(name: string): boolean {
    const { pins } = this.now.stores;
    if (pins?.layers.find((layer) => layer.source === 'local')?.status !== 'ok') return false;
    const local = pinStatus(pins)?.local;
    return local?.kind !== 'valid' || local.profile === name;
  }

  private export(): void {
    const { selected: name, stores } = this.now;
    if (!name || !stores.profiles?.value) return;
    const notExported = (why: string) => this.fail(`${t('profiles.export.not_exported_prefix')} ${why}`);
    const problem = carryProblem(stores.profiles);
    if (problem) return notExported(t('native.profiles.export_unsafe', { problem }));
    try {
      this.view.ask({ kind: 'export', name, text: exportText(stores.profiles.value, name) });
    } catch (error) {
      notExported(errorText(error));
    }
  }

  private isTaken(imported: ProfileImport): boolean {
    return profileNames(this.document ?? {}).includes(imported.name);
  }

  private async addImport(imported: ProfileImport, replace: boolean): Promise<void> {
    if (!replace && this.isTaken(imported)) return this.view.ask({ kind: 'importConfirm', imported, replace: true });
    const current = this.document;
    if (!current) return;
    let next: Rec;
    try {
      next = importProfile(current, imported);
    } catch (error) {
      return this.say(`${t('profiles.import.not_imported_prefix')} ${errorText(error)}`, 'bad');
    }
    const sent = await this.writeStore('profiles', next, { select: imported.name, kind: 'replace' });
    if (!sent.ok) return;
    this.view.show(true);
    this.update({ notice: null });
    const routes = Object.keys(imported.config).length;
    let message = `${t('profiles.import.imported_prefix')}${imported.name}${t('profiles.import.imported_mid')}${routes} ${t(routes === 1 ? 'profiles.say.route' : 'profiles.say.routes')}).`;
    if (imported.dropped.length) message += `${t('profiles.import.dropped_prefix')}${imported.dropped.join(', ')}.`;
    this.say(message, 'good');
  }
}
