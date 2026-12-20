import { NavigationContext } from '@react-navigation/native';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { parseModels, type ModelOption } from '../controls/controls';
import { linkFailure, LinkNotLiveError, WRITE_LIVE_LIMIT_MS, WriteCancelledError, type DesktopLink } from '../controls/desktopLink';
import { useWriteCancel } from '../controls/useWriteCancel';
import { t as tNow, useT, type Translate } from '../i18n';
import { errorText, readConfig, StoreWriter, storeProblem, writeOutcome, writeProblem, writeRevisionOf, type ConfigState, type WriteKind, type WriteTarget } from '../settings/desktopConfig';
import { Choice, Note } from '../settings/parts';
import { alpha, colors, field, radius, space, type } from '../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { Button, styles as common } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Spinner } from '../ui/motion';
import { OptionRow } from '../ui/OptionRow';
import {
  allFast,
  changeCount,
  deleteProfile,
  documentToSave,
  draftRoute,
  duplicateProfile,
  EMPTY_DRAFT,
  followedFallbacks,
  newProfile,
  ORCHESTRATOR,
  profileNames,
  profileOf,
  renameProfile,
  routeOf,
  formatSelection,
  seedDocument,
  supportsFast,
  THINKING_LEVELS,
  validateDocument,
  workflowOf,
  type Draft,
  type OrchestratorMode,
  type RoutePatch,
} from './document';
import { LeaveHostContext } from './leaveHost';
import { ExportSheet, ImportSheet } from './TransferSheets';
import { exportText, importProfile, type ProfileImport } from './transfer';
import { pinLine, pinsName, pinStatus, pinWinner, REPO_PIN_LABEL } from './pins';
import { themed, useTheme } from '../theme/store';

type Rec = Record<string, unknown>;
type Tone = 'info' | 'good' | 'warn' | 'bad';
type Store = 'profiles' | 'pins' | 'profile_fallbacks';
type Stores = Record<Store, ConfigState | null>;

const ALL_ROW = '*';
const SETTINGS_FILE = 'settings.json';

const makeDefaultOffText = (t: Translate) => t('native.profiles.make_default_off');

const invalidStoreText = (t: Translate) => t('native.profiles.invalid_store');

type Leave = { kind: 'switch'; name: string } | { kind: 'new' } | { kind: 'duplicate' } | { kind: 'away'; what: 'screen' | 'machine'; go(): void };

/** Asks before something outside the editor drops its draft: true when it took over (it calls `go` itself, or not at all). */
export type LeaveGuard = (go: () => void) => boolean;

type Sheet =
  | { kind: 'model' | 'effort'; key: string }
  | { kind: 'name'; mode: 'new' | 'duplicate' | 'rename' }
  | { kind: 'export'; name: string; text: string }
  | { kind: 'import' }
  | { kind: 'importConfirm'; imported: ProfileImport; replace: boolean }
  | { kind: 'delete'; name: string }
  | { kind: 'publish'; name: string; declare: boolean; folder: string; revision: string | null; saveFirst: number }
  | { kind: 'clear' }
  | { kind: 'seed' }
  | { kind: 'unsaved'; leave: Leave }
  | { kind: 'apply'; name: string; mode: 'session' | 'default'; title: string; message: string; token: string };

type Binding = { kind: string; profile: string | null };

type Sent = { ok: true; changed: boolean; state: ConfigState } | { ok: false; kind: 'locked' | 'blocked' | 'refused' | 'conflict' | 'busy' | 'unknown' | 'unreachable'; why: string };

const NOTE_TEXT = (notes: unknown): string =>
  (Array.isArray(notes) ? notes : [])
    .map((n) => (n && typeof (n as Rec).text === 'string' ? ((n as Rec).text as string).trim() : ''))
    .filter(Boolean)
    .join(' ');

function carryProblem(state: ConfigState, t: Translate): string | null {
  if (state.roundTrip === null) return t('native.profiles.unchecked');
  return state.roundTrip.length ? state.roundTrip.join('; ') : null;
}

export interface ProfilesEditorProps {
  link: DesktopLink;
  machine: string;
  session: boolean;
  folder: string | null;
  onLeaveGuard?(guard: LeaveGuard | null, unsaved?: () => number): void;
  offline?: boolean;
}

export function ProfilesEditor({ link, machine, session, folder, onLeaveGuard, offline = false }: ProfilesEditorProps) {
  useTheme();
  const t = useT();
  const [stores, setStores] = useState<Stores>({ profiles: null, pins: null, profile_fallbacks: null });
  const [failures, setFailures] = useState<Partial<Record<Store, string>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [agents, setAgents] = useState<string[]>([]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [selected, setSelectedState] = useState<string | null>(null);
  const [draft, setDraftState] = useState<Draft>(EMPTY_DRAFT);
  const [status, setStatus] = useState<{ text: string; tone: Tone } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  /** The stores to read again after a write whose outcome is unknown; no write until they are. */
  const [stale, setStaleState] = useState<Store[] | null>(null);
  const [staleError, setStaleError] = useState<string | null>(null);
  const [seedSource, setSeedSource] = useState<{ routing: Rec | null; error: string | null } | null>(null);

  // What async continuations read: the latest, not the render's.
  const storesRef = useRef<Stores>(stores);
  const selectedRef = useRef<string | null>(null);
  const draftRef = useRef<Draft>(EMPTY_DRAFT);
  /**
   * Every write goes through it: the lock (one at a time, taken before anything is sent), the
   * stores to read again after an unknown outcome, the reads in progress, and the guard that alone
   * can mint the token a `set_config` is built from (settings/desktopConfig.ts).
   */
  // The editor going cancels a write still waiting for the session: it is never sent after.
  const writeCancel = useWriteCancel();
  const [writer] = useState(() => new StoreWriter<Store>(link, (store) => storesRef.current[store], writeCancel));
  const unreachable = t('native.profiles.unreachable', { machine, seconds: Math.round(WRITE_LIVE_LIMIT_MS / 1000) });

  const say = (text: string, tone: Tone) => setStatus({ text, tone });
  const setSelected = (name: string | null) => {
    selectedRef.current = name;
    setSelectedState(name);
  };
  const setDraft = (next: Draft | ((d: Draft) => Draft)) => {
    draftRef.current = typeof next === 'function' ? next(draftRef.current) : next;
    setDraftState(draftRef.current);
  };
  const setStale = (next: readonly Store[] | null) => {
    writer.markStale(next ? [...next] : null);
    setStaleState(writer.stale ? [...writer.stale] : null);
  };
  const unsavedNow = () => {
    const state = storesRef.current.profiles;
    const name = selectedRef.current;
    return state?.status === 'ok' && state.value && name ? changeCount(state.value, name, draftRef.current) : 0;
  };

  const adopt = useCallback((store: Store, state: ConfigState, select?: string | null, keepDraft = false) => {
    storesRef.current = { ...storesRef.current, [store]: state };
    setStores(storesRef.current);
    setFailures((f) => ({ ...f, [store]: undefined }));
    if (store !== 'profiles') return;
    if (select !== undefined) {
      selectedRef.current = select;
      setSelectedState(select);
      if (!keepDraft) {
        draftRef.current = EMPTY_DRAFT;
        setDraftState(EMPTY_DRAFT);
      }
    }
    const current = selectedRef.current;
    if (current && state.status === 'ok' && state.value && !profileNames(state.value).includes(current)) {
      selectedRef.current = null;
      setSelectedState(null);
      draftRef.current = EMPTY_DRAFT;
      setDraftState(EMPTY_DRAFT);
      setNotice(tNow('native.profiles.gone', { name: current }));
    }
  }, []);

  const read = useCallback(
    async (store: Store) => {
      try {
        return await writer.read(store, (state) => adopt(store, state));
      } catch (error) {
        if (store !== 'profiles') setFailures((f) => ({ ...f, [store]: errorText(error) }));
        throw error;
      }
    },
    [writer, adopt],
  );
  const readBinding = useCallback(async () => {
    if (!session) return;
    await link.request('get_profile_binding').then(
      (data) => {
        const d = (data ?? {}) as Rec;
        setBinding({ kind: String(d.kind ?? ''), profile: typeof d.profile === 'string' ? d.profile : null });
      },
      () => setBinding(null),
    );
  }, [link, session]);

  useEffect(() => {
    let live = true;
    void (async () => {
      let profiles: ConfigState;
      try {
        profiles = await readConfig(link, 'profiles');
      } catch (error) {
        if (!live) return;
        const failure = linkFailure(error, link);
        setLoadError(
          failure.kind === 'unserved'
            ? tNow('profiles.error.remote_unserved', { machine })
            : failure.kind === 'down'
              ? tNow('profiles.error.remote_down', { machine })
              : `${tNow('profiles.error.cannot_open_prefix')} ${failure.message}`,
        );
        return;
      }
      if (!live) return;
      const value = profiles.status === 'ok' ? profiles.value : null;
      adopt('profiles', profiles, value ? (typeof value.active === 'string' ? value.active : (profileNames(value)[0] ?? null)) : null);
      for (const store of ['pins', 'profile_fallbacks'] as const) {
        if (!live) return;
        await read(store).catch(() => undefined);
      }
      await readBinding();
      await link.request('list_agent_definitions').then(
        (data) => {
          // Entries that aren't records (null, a string, …) are skipped, never read.
          const raw = (data as Rec | null)?.agents;
          const list = Array.isArray(raw) ? raw.filter((a): a is Rec => !!a && typeof a === 'object') : [];
          if (live) setAgents(list.map((a) => a.name).filter((n): n is string => typeof n === 'string' && n !== ORCHESTRATOR));
        },
        () => undefined,
      );
      await link.command({ type: 'get_available_models' }).then(
        (record) => live && setModels(parseModels((record.data ?? {}) as Rec)),
        () => undefined,
      );
    })();
    return () => {
      live = false;
    };
  }, [link, machine, adopt, read, readBinding]);

  const profilesStatus = stores.profiles?.status ?? null;
  useEffect(() => {
    if (profilesStatus !== 'missing') {
      setSeedSource(null);
      return;
    }
    let live = true;
    void readConfig(link, 'models').then(
      (state) => live && setSeedSource({ routing: state.status === 'ok' ? state.value : null, error: storeProblem(state) ? tNow('native.profiles.reported_invalid') : null }),
      (error: unknown) => live && setSeedSource({ routing: null, error: errorText(error) }),
    );
    return () => {
      live = false;
    };
  }, [profilesStatus, link]);

  const navigation = useContext(NavigationContext);
  const leaveHost = useContext(LeaveHostContext);
  useEffect(() => {
    if (leaveHost) {
      leaveHost((go) => {
        if (unsavedNow() === 0) return false;
        setSheet({ kind: 'unsaved', leave: { kind: 'away', what: 'screen', go } });
        return true;
      });
      return () => leaveHost(null);
    }
    if (!navigation) return;
    return navigation.addListener('beforeRemove', (e) => {
      if (unsavedNow() === 0) return;
      e.preventDefault();
      const action = e.data.action;
      setSheet({ kind: 'unsaved', leave: { kind: 'away', what: 'screen', go: () => navigation.dispatch(action) } });
    });
  }, [navigation, leaveHost]);
  useEffect(() => {
    if (!onLeaveGuard) return;
    onLeaveGuard((go) => {
      if (unsavedNow() === 0) return false;
      setSheet({ kind: 'unsaved', leave: { kind: 'away', what: 'machine', go } });
      return true;
    }, unsavedNow);
    return () => onLeaveGuard(null);
  }, [onLeaveGuard]);

  const profilesState = stores.profiles;
  const header = (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header">
        {t('profiles.title')}
      </Text>
      <Text style={styles.muted}>{t('profiles.header.hint')}</Text>
      <Text style={styles.faint}>{t('native.profiles.shell_on', { machine })}</Text>
    </View>
  );

  if (loadError) {
    return (
      <View style={styles.pad}>
        <Note tone="danger">{loadError}</Note>
      </View>
    );
  }
  if (!profilesState) {
    return (
      <View style={styles.loading}>
        <Spinner color={colors.muted} size={14} />
        <Text style={styles.muted}>{t('profiles.loading')}</Text>
      </View>
    );
  }

  const rereadStale = async () => {
    const pending = writer.stale;
    if (!pending) return;
    setStaleError(null);
    try {
      for (const store of pending) await read(store);
      setStale(null);
    } catch (error) {
      setStaleError(t('native.profiles.reread_failed', { stores: pending.join(t('profiles.delete.layers_join')), error: errorText(error) }));
    }
  };

  const send = async (store: Store, data: Rec, opts: { target?: WriteTarget; select?: string | null; keepDraft?: boolean; kind: WriteKind }): Promise<Sent> => {
    if (writer.locked) return { ok: false, kind: 'locked', why: '' };
    setBusy(true);
    try {
      const sent = await writer.write(store, data, { target: opts.target, kind: opts.kind });
      if (sent.ok) {
        adopt(store, sent.result.state, opts.select, opts.keepDraft);
        if (store === 'profiles') await read('pins').catch(() => undefined);
        return { ok: true, changed: sent.result.changed, state: sent.result.state };
      }
      if (sent.kind === 'unknown') {
        setStale(writer.stale);
        await rereadStale();
      } else if (sent.kind === 'conflict') {
        await read(store).catch(() => undefined);
      }
      return sent;
    } finally {
      setBusy(writer.locked);
    }
  };

  const failed = (store: Store, sent: Exclude<Sent, { ok: true }>): string => {
    switch (sent.kind) {
      case 'conflict':
        return `${t('profiles.error.conflict_prefix')}${store}${t('profiles.error.conflict_suffix')}`;
      case 'busy':
        return `${t('profiles.error.busy_save_prefix')}${store}${t('profiles.error.busy_save_suffix')}`;
      case 'unknown':
        return t('native.profiles.write_unknown', { why: sent.why, store });
      case 'blocked':
        return sent.why;
      case 'unreachable':
        return `${t('profiles.error.not_saved_prefix')} ${unreachable}${store === 'profiles' ? t('native.profiles.edits_stay_until_back') : ''}`;
      default:
        return `${t('profiles.error.not_saved_prefix')} ${sent.why}`;
    }
  };

  const write = async (store: Store, data: Rec, opts: { target?: WriteTarget; select?: string | null; keepDraft?: boolean; kind: WriteKind }): Promise<Sent> => {
    const sent = await send(store, data, opts);
    if (!sent.ok && sent.kind !== 'locked') say(failed(store, sent), 'bad');
    return sent;
  };

  const invalid = profilesState.status === 'invalid' || storeProblem(profilesState) === 'invalid' || (profilesState.status === 'ok' && (!profilesState.value || validateDocument(profilesState.value) !== null));
  if (invalid) {
    return (
      <View style={styles.fill}>
        {header}
        <View style={styles.pad}>
          <Note tone="danger">{invalidStoreText(t)}</Note>
        </View>
      </View>
    );
  }
  if (profilesState.status === 'missing') {
    let seed: Rec | null = null;
    let seedError: string | null = null;
    if (seedSource) {
      try {
        seed = seedDocument(seedSource.routing);
      } catch (error) {
        seedError = errorText(error);
      }
    }
    const routes = seed ? Object.keys(((seed.profiles as Rec).current ?? {}) as Rec).length : 0;
    const body = seed
      ? (routes ? t.n('native.profiles.seed_body', routes, { machine }) : t('native.profiles.seed_body_empty', { machine })) +
        (seedSource?.error ? t('native.profiles.seed_unread', { error: seedSource.error }) : '')
      : '';
    return (
      <View style={styles.fill}>
        {header}
        <View style={[styles.body, styles.gap]}>
          <Text style={styles.muted}>{t('native.profiles.store_missing', { machine })}</Text>
          {seedError ? <Note tone="danger">{seedError}</Note> : null}
          <View style={styles.actions}>
            <Button small kind="primary" icon="plus" label={t('native.profiles.create_store')} disabled={busy || !seed || !!writeProblem(profilesState, 'profiles', 'global', 'seed')} onPress={() => setSheet({ kind: 'seed' })} />
          </View>
          {status ? <Text style={[styles.status, { color: TONE[status.tone] }]}>{status.text}</Text> : null}
        </View>
        {sheet?.kind === 'seed' && seed ? (
          <ConfirmSheet
            title={t('native.profiles.create_store_title')}
            body={body}
            confirm={t('native.profiles.create')}
            kind="primary"
            onCancel={() => setSheet(null)}
            onConfirm={() => {
              setSheet(null);
              void write('profiles', seed, { select: 'current', kind: 'seed' }).then((sent) => sent.ok && say(t('profiles.notice.seeded'), 'info'));
            }}
          />
        ) : null}
      </View>
    );
  }

  const doc = profilesState.value!;
  const names = profileNames(doc);
  const readOnly = (() => {
    const problem = carryProblem(profilesState, t);
    return problem ? t('native.profiles.read_only', { problem }) : null;
  })();
  const pin = pinStatus(stores.pins);
  const pinsProblem = failures.pins
    ? t('native.profiles.pins_unread', { error: failures.pins })
    : stores.pins && (stores.pins.status === 'invalid' || stores.pins.layers.some((l) => l.status === 'invalid'))
      ? t('native.profiles.pins_invalid')
      : null;
  const pinsKnown = !!stores.pins && !pinsProblem;
  const fallbacks = stores.profile_fallbacks;

  const unsaved = selected ? changeCount(doc, selected, draft) : 0;
  const profile = selected ? profileOf(doc, selected) : {};
  const rowAgents = [...agents, ...Object.keys(profile).filter((k) => k !== ORCHESTRATOR && !agents.includes(k))];
  const rowKeys = [ORCHESTRATOR, ...rowAgents];

  const saveThen = async (then?: (saved: boolean) => Promise<void> | void): Promise<void> => {
    const name = selectedRef.current;
    const current = storesRef.current.profiles?.value;
    if (!name || !current) return;
    if (changeCount(current, name, draftRef.current) === 0) return void (await then?.(false));
    let data: Rec;
    try {
      data = JSON.parse(documentToSave(current, name, draftRef.current)) as Rec;
    } catch (error) {
      return say(`${t('profiles.error.not_saved_prefix')} ${errorText(error)}`, 'bad');
    }
    const sent = await write('profiles', data, { kind: 'replace' });
    if (!sent.ok) return;
    setDraft(EMPTY_DRAFT);
    setNotice(null);
    const rewritten = JSON.stringify(sent.state.value) !== JSON.stringify(data);
    say(`${t('profiles.say.saved_prefix')}${name}${t('profiles.say.named_suffix')}${rewritten ? t('native.profiles.rewritten') : ''}`, 'good');
    await then?.(true);
  };

  const proceed = (leave: Leave, saved: boolean) => {
    if (leave.kind === 'away') {
      leave.go();
    } else if (leave.kind === 'switch') {
      setSelected(leave.name);
      setDraft(EMPTY_DRAFT);
      setNotice(null);
      say(`${t(saved ? 'profiles.say.saved_showing_prefix' : 'profiles.say.showing_prefix')}${leave.name}${t('profiles.say.named_suffix')}`, 'info');
    } else {
      setSheet({ kind: 'name', mode: leave.kind });
    }
  };
  const leave = (next: Leave) => {
    if (next.kind === 'switch' && next.name === selected) return;
    if (unsaved > 0) return setSheet({ kind: 'unsaved', leave: next });
    proceed(next, false);
  };

  const edit = (key: string, patch: RoutePatch) => {
    const keys = key === ALL_ROW ? rowAgents : [key];
    setDraft((d) => {
      const routes = { ...d.routes };
      for (const k of keys) routes[k] = { ...routes[k], ...patch };
      return { ...d, routes };
    });
    setSheet(null);
  };

  const rereadApplied = async () => {
    await read('profiles').catch(() => undefined);
    await read('pins').catch(() => undefined);
    await readBinding();
  };

  const apply = async (name: string, mode: 'session' | 'default', token?: string) => {
    setSheet(null);
    if (writer.locked) return;
    // Gentle Shell would rewrite profiles.json for a default; not on a store this app can't write.
    const state = storesRef.current.profiles;
    if (mode === 'default' && (!state || carryProblem(state, t))) return say(makeDefaultOffText(t), 'bad');
    if (writer.stale) return say(writer.why('profiles')!, 'bad');
    setBusy(true);
    say(`${t('profiles.say.applying_prefix')}${name}${t('profiles.say.applying_suffix')}`, 'info');
    await writer.exclusive(() => applyLocked(name, mode, token));
    setBusy(writer.locked);
  };

  const applyLocked = async (name: string, mode: 'session' | 'default', token?: string) => {
    {
      let result: Rec;
      try {
        result = ((await link.write('apply_profile', token ? { profile: name, mode, confirmation: token } : { profile: name, mode }, { cancel: writeCancel() })) ?? {}) as Rec;
      } catch (error) {
        if (error instanceof WriteCancelledError) return;
        if (error instanceof LinkNotLiveError) {
          say(`"${name}"${t('profiles.say.not_applied_mid')} ${unreachable}`, 'bad');
        } else if (writeOutcome(error) === 'unknown') {
          say(t('native.profiles.apply_unknown', { name, error: errorText(error) }), 'bad');
          setStale(['profiles', 'pins']);
          await rereadStale();
          await readBinding();
        } else {
          say(`"${name}"${t('profiles.say.not_applied_mid')} ${errorText(error)}`, 'bad');
        }
        return;
      }
      if (result.profile !== name || result.mode !== mode) {
        say(t('native.profiles.apply_mismatch', { name }), 'bad');
        await rereadApplied();
        return;
      }
      if (result.status === 'confirmation_required') {
        const c = (result.confirmation ?? {}) as Rec;
        if (typeof c.token !== 'string' || !c.token) return say(`"${name}"${t('profiles.say.not_applied_mid')} ${t('native.profiles.no_token')}`, 'bad');
        setStatus(null);
        setSheet({ kind: 'apply', name, mode, title: String(c.title ?? ''), message: String(c.message ?? ''), token: c.token });
      } else if (result.status === 'applied') {
        say(NOTE_TEXT(result.notes) || `${t('profiles.say.applied_prefix')}${name}${t('profiles.say.named_suffix')}`, 'good');
        if (mode === 'default') {
          await read('profiles').catch(() => undefined);
          await read('pins').catch(() => undefined);
        }
        await readBinding();
      } else if (result.status === 'not_applied') {
        const failedNote = (Array.isArray(result.notes) ? (result.notes as Rec[]) : []).some((n) => n.level !== 'info');
        say(NOTE_TEXT(result.notes) || `${t('profiles.say.shell_did_not_apply_prefix')}${name}${t('profiles.say.named_suffix')}`, failedNote ? 'bad' : 'info');
      } else {
        say(`"${name}"${t('profiles.say.not_applied_mid')} ${t('native.profiles.unknown_status', { status: String(result.status) })}`, 'bad');
      }
    }
  };

  const pinWrite = async (source: 'local' | 'repo', name: string, set: boolean, revision: string | null, saved: boolean) => {
    if (!folder) return;
    if (pinsProblem) return say(pinsProblem, 'bad');
    const pinsNow = storesRef.current.pins;
    const now = pinStatus(pinsNow);
    if (!now || !pinsNow) return say(source === 'local' ? t('profiles.pin.not_a_worktree') : t('native.profiles.not_a_worktree_publish'), 'bad');
    const setNow = !pinsName(source === 'local' ? now.local : now.repo, name);
    if (writeRevisionOf(pinsNow, source) !== revision || setNow !== set) {
      const prefix = saved ? `${t('profiles.say.saved_prefix')}${name}${t('profiles.say.named_suffix')} ` : '';
      if (source === 'repo') {
        say(`${prefix}${t('native.profiles.pins_changed_asked')}`, 'warn');
        setSheet({ kind: 'publish', name, declare: setNow, folder, revision: writeRevisionOf(pinsNow, 'repo'), saveFirst: 0 });
      } else {
        say(`${prefix}${t('native.profiles.pins_changed_pressed')}`, 'warn');
      }
      return;
    }
    const sent = await write('pins', { source, profile: set ? name : null }, { target: source, kind: 'field' });
    if (!sent.ok) return;
    if (source === 'local') {
      say(!set ? t('profiles.pin.removed_clone_rpc') : `${t('profiles.pin.pinned_rpc_prefix')}${name}${t('profiles.pin.pinned_rpc_mid')}`, 'good');
    } else if (!sent.changed) {
      say(`${t('profiles.publish.already_prefix')}${REPO_PIN_LABEL}${t('profiles.publish.already_suffix')}`, 'good');
    } else {
      say(
        !set
          ? `${t('profiles.publish.removed_prefix')}${REPO_PIN_LABEL}${t('profiles.publish.removed_suffix')}`
          : `${t('profiles.publish.declared_prefix')}${name}${t('profiles.publish.declared_mid')}${REPO_PIN_LABEL}${t('profiles.publish.declared_suffix')}`,
        'good',
      );
    }
  };

  const clearBinding = async () => {
    setSheet(null);
    if (writer.locked) return;
    setBusy(true);
    say(t('native.profiles.clearing'), 'info');
    await writer.exclusive(clearLocked);
    setBusy(writer.locked);
    await readBinding();
  };

  const clearLocked = async () => {
    try {
      const d = ((await link.write('clear_profile_binding', {}, { cancel: writeCancel() })) ?? {}) as Rec;
      const after = (d.binding ?? {}) as Rec;
      if (d.status === 'cleared') {
        say(typeof after.profile === 'string' ? `${t('profiles.session.cleared_prefix')}${after.profile}${t('profiles.say.named_suffix')}` : t('profiles.session.cleared_none'), 'good');
      } else if (d.status === 'unchanged') {
        say(t('profiles.session.nothing_to_clear'), 'info');
      } else if (d.status === 'not_cleared') {
        say(t('profiles.session.not_cleared'), 'bad');
      } else {
        say(t('profiles.session.clear_mismatch'), 'bad');
      }
    } catch (error) {
      say(
        error instanceof LinkNotLiveError
          ? `${t('profiles.session.clear_failed_prefix')} ${unreachable}`
          : writeOutcome(error) === 'unknown'
            ? t('native.profiles.clear_unknown', { error: errorText(error) })
            : `${t('profiles.session.clear_failed_prefix')} ${errorText(error)}`,
        'bad',
      );
    }
  };

  const remove = async (name: string) => {
    const current = storesRef.current.profiles?.value;
    if (!current) return;
    let next: Rec;
    try {
      next = deleteProfile(current, name);
    } catch (error) {
      return say(`${t('profiles.delete.not_deleted_prefix')} ${errorText(error)}`, 'bad');
    }
    const sent = await write('profiles', next, { select: profileNames(next)[0] ?? null, kind: 'replace' });
    if (!sent.ok) return;
    const deleted = `${t('profiles.delete.deleted_prefix')}${name}${t('profiles.say.named_suffix')}`;
    const fb = storesRef.current.profile_fallbacks;
    if (!fb) {
      return say(`${deleted} ${t('native.profiles.deleted_fallbacks_unread', { name, machine })}`, 'warn');
    }
    const followed = fb.status === 'ok' && fb.value ? followedFallbacks(fb.value, name) : null;
    if (!followed) return say(deleted, 'good');
    const second = await send('profile_fallbacks', followed, { kind: 'replace' });
    if (second.ok) return say(deleted, 'good');
    if (second.kind === 'unknown') {
      return say(`${deleted} ${t('native.profiles.deleted_fallbacks_unknown', { name, machine, why: second.why })}`, 'bad');
    }
    const why = second.kind === 'conflict' ? t('native.profiles.fallbacks_changed') : second.why;
    say(t('native.profiles.deleted_fallbacks_failed', { name, machine, why }), 'bad');
  };

  const askDelete = () => {
    if (!selected) return;
    if (selected === active) return say(`${t('profiles.delete.active_prefix')} ${selected}${t('profiles.delete.active_suffix')}`, 'bad');
    if (!pinsKnown) return say(t('native.profiles.delete_waits_pins', { name: selected }), 'bad');
    const layers = [pin && pinsName(pin.local, selected) ? t('native.profiles.local_pin') : null, pin && pinsName(pin.repo, selected) ? t('native.profiles.repo_pin') : null].filter(Boolean);
    if (layers.length) {
      return say(`${t('profiles.delete.pinned_prefix')}${selected}${t('profiles.delete.pinned_mid')}${layers.join(t('profiles.delete.layers_join'))}${t('profiles.delete.pinned_suffix')}`, 'bad');
    }
    if (!fallbacks && !failures.profile_fallbacks) return say(t('native.profiles.delete_waits_fallbacks'), 'info');
    if (fallbacks?.status === 'ok' && fallbacks.value && followedFallbacks(fallbacks.value, selected)) {
      const problem = carryProblem(fallbacks, t);
      if (problem) {
        return say(t('native.profiles.fallbacks_read_only', { name: selected, problem }), 'bad');
      }
    }
    setSheet({ kind: 'delete', name: selected });
  };

  const deleteBody = (name: string) => {
    const base = `${t('profiles.confirm.delete_why_prefix')}${name}${t('profiles.confirm.delete_why_mid')}${t('native.profiles.machine_models', { machine })}${t('profiles.confirm.delete_why_suffix')}`;
    if (!fallbacks) return `${base} ${t('native.profiles.delete_leaves_fallbacks')}`;
    if (fallbacks.status === 'ok' && fallbacks.value && followedFallbacks(fallbacks.value, name)) return `${base} ${t('native.profiles.delete_removes_fallbacks')}`;
    return base;
  };

  const rename = async (from: string, answer: string) => {
    const current = storesRef.current.profiles?.value;
    if (!current) return;
    let next: Rec;
    try {
      next = renameProfile(current, from, answer);
    } catch (error) {
      return say(errorText(error), 'bad');
    }
    const to = answer.trim();
    // The clone pin follows a rename: without the pins read, Profiles can't tell whether it names this one.
    if (failures.pins || !storesRef.current.pins) return say(t('native.profiles.rename_waits_pins', { name: from }), 'bad');
    const fbBefore = storesRef.current.profile_fallbacks;
    if (!fbBefore && !failures.profile_fallbacks) return say(t('native.profiles.rename_waits_fallbacks'), 'info');
    if (fbBefore?.status === 'ok' && fbBefore.value && followedFallbacks(fbBefore.value, from, to)) {
      const problem = carryProblem(fbBefore, t);
      if (problem) return say(t('native.profiles.rename_fallbacks_read_only', { name: from, problem }), 'bad');
    }
    // The pins as read before the rename (`self.pin`): read again after it, a pin naming the old name names no profile.
    const pinBefore = pinStatus(storesRef.current.pins);
    const sent = await write('profiles', next, { select: to, keepDraft: true, kind: 'replace' });
    if (!sent.ok) return;
    setNotice(null);
    let message = `${t('profiles.name.renamed_prefix')}${from}${t('profiles.name.renamed_mid')}${to}${t('profiles.say.named_suffix')}`;
    let tone: Tone = 'good';
    if (pinBefore && pinsName(pinBefore.repo, from)) {
      message += `${t('profiles.name.declaration_still_names_prefix')}${REPO_PIN_LABEL}${t('profiles.name.declaration_still_names_mid')}${from}${t('profiles.name.declaration_still_names_suffix')}`;
    }
    const fb = storesRef.current.profile_fallbacks;
    if (!fb) {
      message += t('native.profiles.renamed_fallbacks_unread', { from, machine });
      tone = 'warn';
    } else {
      const followed = fb.status === 'ok' && fb.value ? followedFallbacks(fb.value, from, to) : null;
      const second = followed ? await send('profile_fallbacks', followed, { kind: 'replace' }) : null;
      if (second && !second.ok) {
        tone = 'bad';
        message +=
          second.kind === 'unknown'
            ? t('native.profiles.renamed_fallbacks_unknown', { why: second.why, from, to, machine })
            : ` ${t('profiles.import.fallbacks_failed_prefix')} ${second.kind === 'conflict' ? t('native.profiles.fallbacks_changed') : second.why}.${t('native.profiles.renamed_fallbacks_tail', { from, to, machine })}`;
      }
    }
    if (pinBefore && pinsName(pinBefore.local, from)) {
      const third = await send('pins', { source: 'local', profile: to }, { target: 'local', kind: 'field' });
      if (third.ok) {
        message += t('profiles.name.clone_pin_followed');
      } else {
        tone = 'bad';
        message +=
          third.kind === 'unknown'
            ? t('native.profiles.renamed_pin_unknown', { why: third.why, from, to })
            : // A guard's reason is a sentence of its own; the message adds the period.
              t('native.profiles.renamed_pin_failed', { why: third.kind === 'conflict' ? t('native.profiles.pins_store_changed') : third.why.replace(/\.$/, ''), from, to });
      }
    }
    say(message, tone);
  };

  const startExport = () => {
    if (!selectedRef.current) return;
    void saveThen(() => {
      const name = selectedRef.current;
      const state = storesRef.current.profiles;
      if (!name || !state?.value) return;
      const problem = carryProblem(state, t);
      if (problem) return say(`${t('profiles.export.not_exported_prefix')} ${t('native.profiles.export_unsafe', { problem })}`, 'bad');
      try {
        setSheet({ kind: 'export', name, text: exportText(state.value, name) });
      } catch (error) {
        say(`${t('profiles.export.not_exported_prefix')} ${errorText(error)}`, 'bad');
      }
    });
  };

  const startImport = () => {
    if (!selectedRef.current) return setSheet({ kind: 'import' });
    void saveThen(() => setSheet({ kind: 'import' }));
  };

  const importProblem = (imported: ProfileImport): string | null => {
    const current = storesRef.current.profiles?.value;
    if (!current) return null;
    try {
      importProfile(current, imported);
      return null;
    } catch (error) {
      return `${t('profiles.import.not_imported_prefix')} ${errorText(error)}`;
    }
  };

  const importBody = (imported: ProfileImport, replace: boolean) => {
    const routes = Object.entries(imported.config);
    return [
      replace ? `${t('profiles.confirm.replace_why_prefix')}${imported.name}${t('profiles.confirm.replace_why_suffix')}` : t('native.profiles.import_add_body', { name: imported.name }),
      t.n('native.profiles.import_routes', routes.length),
      ...routes.map(([agent, entry]) => `${agent}: ${formatSelection(routeOf(entry))}`),
      ...(imported.dropped.length ? [`${t('profiles.import.dropped_prefix').trim()} ${imported.dropped.join(', ')}.`] : []),
    ].join('\n');
  };

  const addImport = async (imported: ProfileImport) => {
    setSheet(null);
    const current = storesRef.current.profiles?.value;
    if (!current) return;
    let next: Rec;
    try {
      next = importProfile(current, imported);
    } catch (error) {
      return say(`${t('profiles.import.not_imported_prefix')} ${errorText(error)}`, 'bad');
    }
    const sent = await write('profiles', next, { select: imported.name, kind: 'replace' });
    if (!sent.ok) return;
    setNotice(null);
    const routes = Object.keys(imported.config).length;
    let message = `${t('profiles.import.imported_prefix')}${imported.name}${t('profiles.import.imported_mid')}${routes} ${t(routes === 1 ? 'profiles.say.route' : 'profiles.say.routes')}).`;
    if (imported.dropped.length) message += `${t('profiles.import.dropped_prefix')}${imported.dropped.join(', ')}.`;
    say(message, 'good');
  };

  const inSession = binding?.kind === 'explicit' ? binding.profile : null;
  const active = typeof doc.active === 'string' ? doc.active : null;
  const winner = pinWinner(pin, names);
  const workflow = selected ? workflowOf(doc, selected) : { mode: 'organic' as OrchestratorMode, controlled: false };
  const mode = draft.mode ?? workflow.mode;
  const controlled = draft.controlled ?? workflow.controlled;
  const locked = busy || !!stale;
  // A machine that dropped keeps the draft; nothing is written until it is back.
  const disabled = locked || !selected || offline;
  const editOff = locked || !!readOnly || offline;
  const makeDefaultOff = readOnly ? makeDefaultOffText(t) : null;
  const pinOff = disabled || !pin || !folder || !!pinsProblem;
  /** With edits, the actions that save them first can't run on a store the guard won't write (the guard refuses them anyway). */
  const saveBlock = unsaved > 0 ? writeProblem(profilesState, 'profiles', 'global', 'replace') : null;
  const saveBlockText = saveBlock ? t('native.profiles.save_block', { why: saveBlock.replace(/^(Nothing was written|No se escribió nada): /, '') }) : null;

  const cell = (key: string) => {
    if (!selected) return { model: '', effort: '', tier: null as string | null, fast: false };
    if (key === ALL_ROW) {
      const values = rowAgents.map((k) => draftRoute(doc, selected, draft, k));
      const one = (f: 'model' | 'thinking') => {
        const set = new Set(values.map((v) => v[f] ?? ''));
        return set.size > 1 ? t('profiles.cell.mixed') : [...set][0] || t('profiles.cell.inherit');
      };
      return { model: one('model'), effort: one('thinking'), tier: null, fast: false };
    }
    const r = draftRoute(doc, selected, draft, key);
    return { model: r.model ?? t('profiles.cell.inherit'), effort: r.thinking ?? t('profiles.cell.inherit'), tier: r.tier ?? 'standard', fast: supportsFast(r.model) };
  };
  const label = (key: string) => (key === ALL_ROW ? t('profiles.row.every_agent') : key);
  const rowId = (key: string) => (key === ALL_ROW ? 'every agent' : key);

  return (
    <View style={styles.fill}>
      {header}
      <FormScrollView style={styles.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {readOnly ? <Note tone="warning">{readOnly}</Note> : null}
        {pinsProblem ? <Note tone="warning">{pinsProblem}</Note> : null}
        {failures.profile_fallbacks ? <Note tone="warning">{t('native.profiles.fallbacks_unread', { error: failures.profile_fallbacks })}</Note> : null}
        {notice ? <Note tone="warning">{notice}</Note> : null}
        <View style={styles.list}>
          {names.map((name) => (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={name === active ? `${name}, ${t('profiles.chip.default')}` : name}
              accessibilityState={{ selected: name === selected }}
              onPress={() => leave({ kind: 'switch', name })}
              style={[styles.profile, name === selected && styles.profileOn]}
            >
              <Text style={[styles.profileText, name === selected && styles.profileTextOn]}>{name}</Text>
              {name === active ? <Tag text={t('profiles.chip.default')} color={colors.accent} /> : null}
            </Pressable>
          ))}
        </View>
        <View style={styles.actions}>
          <Button small icon="plus" label={t('profiles.list.new')} disabled={editOff} onPress={() => leave({ kind: 'new' })} />
          <Button small label={t('profiles.list.duplicate')} disabled={editOff || !selected} onPress={() => leave({ kind: 'duplicate' })} />
          <Button small label={t('profiles.list.rename')} disabled={editOff || !selected} onPress={() => setSheet({ kind: 'name', mode: 'rename' })} />
          <Button small kind="ghost" label={t('profiles.list.delete')} disabled={editOff || !selected} onPress={askDelete} />
        </View>
        <View style={styles.actions}>
          <Button small kind="ghost" label={t('profiles.list.import')} disabled={editOff || !!saveBlock} onPress={startImport} />
          <Button small kind="ghost" label={t('profiles.list.export')} disabled={locked || !selected || !!saveBlock} onPress={startExport} />
        </View>
        {!selected ? <Text style={styles.muted}>{names.length ? t('native.profiles.pick') : t('profiles.empty.none')}</Text> : null}
        {selected ? (
          <View style={styles.card}>
            <View style={styles.scopeHead}>
              <Text style={styles.name}>{selected}</Text>
              {inSession === selected ? <Tag text={t('profiles.scope.used_in_session')} color={colors.success} /> : null}
              {active === selected ? <Tag text={t('profiles.scope.default_new_sessions')} color={colors.accent} /> : null}
              {winner === selected ? <Tag text={t('profiles.scope.used_in_repo')} color={colors.warning} /> : null}
              {inSession !== selected && active !== selected && winner !== selected ? <Text style={styles.faint}>{t('profiles.scope.no_parts')}</Text> : null}
            </View>
            <Text style={styles.muted}>{active ? `${t('profiles.scope.global_default_prefix')} ${active}` : t('profiles.scope.no_global_default')}</Text>
            <Text style={styles.muted}>{pinLine(pin)}</Text>
            {pin?.shadowed ? <Note tone="warning">{t('native.profiles.shadowed', { file: REPO_PIN_LABEL })}</Note> : null}
            <View style={styles.setting}>
              <Text style={styles.settingLabel}>{t('profiles.mode.label')}</Text>
              <Choice<OrchestratorMode>
                label={t('profiles.mode.label')}
                options={[
                  { value: 'organic', label: t('profiles.mode.organic') },
                  { value: 'full-delegation', label: t('profiles.mode.full_delegation') },
                ]}
                value={mode}
                disabled={editOff}
                onChange={(m) => setDraft((d) => ({ ...d, mode: m }))}
              />
            </View>
            <View style={styles.setting}>
              <Text style={styles.settingLabel}>{t('profiles.controlled.label')}</Text>
              <Choice<'off' | 'on'>
                label={t('profiles.controlled.label')}
                options={[
                  { value: 'off', label: t('profiles.controlled.off') },
                  { value: 'on', label: t('profiles.controlled.on') },
                ]}
                value={controlled ? 'on' : 'off'}
                disabled={editOff}
                onChange={(v) => setDraft((d) => ({ ...d, controlled: v === 'on' }))}
              />
            </View>
          </View>
        ) : null}
        {selected ? (
          <>
            <View style={styles.routesHead}>
              <Text style={common.eyebrow}>{t('profiles.table.routes')}</Text>
              <Button
                small
                kind="ghost"
                label={t('profiles.table.all_fast')}
                disabled={editOff}
                onPress={() => {
                  const next = allFast(doc, selected, draft, rowKeys);
                  if (!next) return say(t('profiles.say.no_compatible'), 'info');
                  setDraft(next);
                  say(t('native.profiles.all_fast_done'), 'info');
                }}
              />
            </View>
            <View style={styles.card}>
              {[ORCHESTRATOR, ALL_ROW, ...rowAgents].map((key) => {
                const c = cell(key);
                return (
                  <View key={key} testID={`route-${rowId(key)}`} style={styles.route}>
                    <Text style={[styles.routeName, key === ALL_ROW && styles.mutedName]}>{label(key)}</Text>
                    {key === ORCHESTRATOR ? <Text style={styles.faint}>{SETTINGS_FILE}</Text> : key === ALL_ROW ? <Text style={styles.faint}>{t('profiles.row.sets_all')}</Text> : null}
                    <View style={styles.cells}>
                      <Button small label={c.model} accessibilityLabel={t('native.profiles.model_for_value', { agent: label(key), value: c.model })} disabled={editOff} onPress={() => setSheet({ kind: 'model', key })} />
                      <Button small label={c.effort} accessibilityLabel={t('native.profiles.effort_for_value', { agent: label(key), value: c.effort })} disabled={editOff} onPress={() => setSheet({ kind: 'effort', key })} />
                      {c.fast ? (
                        <Choice
                          label={t('native.profiles.tier_for', { agent: label(key) })}
                          options={[
                            { value: 'standard', label: t('profiles.cell.standard') },
                            { value: 'fast', label: t('profiles.cell.fast') },
                          ]}
                          value={c.tier === 'fast' ? 'fast' : 'standard'}
                          disabled={editOff}
                          onChange={(tier) => edit(key, { tier })}
                        />
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          </>
        ) : null}
      </FormScrollView>
      <View style={styles.footer}>
        {status ? <Text style={[styles.status, { color: TONE[status.tone] }]}>{status.text}</Text> : null}
        {staleError ? (
          <View style={styles.actions}>
            <Text style={[styles.status, styles.grow, { color: colors.danger }]}>{staleError}</Text>
            <Button small label={t('native.common.read_again')} onPress={() => void rereadStale()} />
          </View>
        ) : null}
        {saveBlockText ? <Text style={[styles.status, { color: colors.warning }]}>{saveBlockText}</Text> : null}
        {makeDefaultOff && selected && !saveBlockText ? <Text style={[styles.status, { color: colors.warning }]}>{makeDefaultOff}</Text> : null}
        <View style={styles.actions}>
          {unsaved > 0 ? <Tag text={`${unsaved} ${t('profiles.footer.unsaved_suffix')}`} color={colors.warning} /> : null}
          <Button small icon="check" label={t('profiles.footer.save')} disabled={disabled || !!readOnly || !!saveBlock || unsaved === 0} onPress={() => void saveThen()} />
          {unsaved > 0 ? (
            <Button
              small
              kind="ghost"
              label={t('profiles.confirm.discard')}
              disabled={locked}
              onPress={() => {
                setDraft(EMPTY_DRAFT);
                say(t('native.profiles.discarded'), 'info');
              }}
            />
          ) : null}
          <Button
            small
            label={t('profiles.footer.make_default')}
            disabled={disabled || !!saveBlock || !!makeDefaultOff}
            onPress={() => {
              if (!selected) return;
              if (makeDefaultOff) return say(makeDefaultOff, 'bad');
              void saveThen(() => apply(selected, 'default'));
            }}
          />
          {session ? <Button small kind="primary" label={t('profiles.footer.use_session')} disabled={disabled || !!saveBlock} onPress={() => selected && void saveThen(() => apply(selected, 'session'))} /> : null}
        </View>
        <View style={styles.actions}>
          <Button
            small
            icon="git-branch"
            label={selected && pin && pinsName(pin.local, selected) ? t('profiles.footer.unpin_repo') : t('profiles.footer.pin_repo')}
            disabled={pinOff || !!saveBlock}
            onPress={() => {
              if (!selected || !pin || !stores.pins || pinOff) return;
              const set = !pinsName(pin.local, selected);
              const revision = writeRevisionOf(stores.pins, 'local');
              void saveThen((saved) => pinWrite('local', selected, set, revision, saved));
            }}
          />
          <Button
            small
            label={selected && pin && pinsName(pin.repo, selected) ? t('profiles.footer.unpublish') : t('profiles.footer.publish')}
            disabled={pinOff || !!saveBlock}
            onPress={() =>
              selected &&
              pin &&
              stores.pins &&
              folder &&
              !pinOff &&
              setSheet({ kind: 'publish', name: selected, declare: !pinsName(pin.repo, selected), folder, revision: writeRevisionOf(stores.pins, 'repo'), saveFirst: unsaved })
            }
          />
          {session ? <Button small kind="ghost" icon="unlink" label={t('profiles.footer.clear_session')} disabled={locked || offline} onPress={() => setSheet({ kind: 'clear' })} /> : null}
        </View>
        <Text style={styles.faint}>
          {folder ? t('native.profiles.pins_for', { folder }) : t('native.profiles.pins_off')}
        </Text>
      </View>

      {sheet?.kind === 'model' && selected ? (
        <ModelSheet
          title={t('native.profiles.model_for', { agent: label(sheet.key) })}
          models={models}
          onPick={(model) => edit(sheet.key, { model })}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === 'effort' ? (
        <BottomSheet title={t('native.profiles.effort_for', { agent: label(sheet.key) })} onClose={() => setSheet(null)}>
          <OptionRow icon="chevron-right" label={t('profiles.cell.inherit')} detail={t('profiles.cell.inherit_effort')} onPress={() => edit(sheet.key, { thinking: null })} />
          {THINKING_LEVELS.map((level) => (
            <OptionRow key={level} icon="chevron-right" label={level} onPress={() => edit(sheet.key, { thinking: level })} />
          ))}
        </BottomSheet>
      ) : null}
      {sheet?.kind === 'name' ? (
        <NameSheet
          mode={sheet.mode}
          from={selected ?? ''}
          onCancel={() => setSheet(null)}
          onName={(name) => {
            setSheet(null);
            if (sheet.mode === 'rename') {
              if (selectedRef.current) void rename(selectedRef.current, name);
              return;
            }
            const current = storesRef.current.profiles?.value;
            if (!current) return;
            const from = selectedRef.current;
            let next: Rec;
            let shown: string;
            try {
              shown = sheet.mode === 'new' ? name.trim() : name.trim() || `${from}-copy`;
              next = sheet.mode === 'new' ? newProfile(current, name.trim()) : duplicateProfile(current, from ?? '', name);
            } catch (error) {
              return say(errorText(error), 'bad');
            }
            void write('profiles', next, { select: shown, kind: 'replace' }).then((sent) => {
              if (!sent.ok) return;
              setNotice(null);
              say(
                sheet.mode === 'new'
                  ? `${t('profiles.name.renamed_prefix')}${shown}${t('profiles.name.created_mid')}`
                  : `${t('profiles.name.renamed_prefix')}${shown}${t('profiles.name.duplicated_mid')}${from}${t('profiles.say.named_suffix')}`,
                'good',
              );
            });
          }}
        />
      ) : null}
      {sheet?.kind === 'export' ? (
        <ExportSheet
          name={sheet.name}
          text={sheet.text}
          onClose={() => setSheet(null)}
          onDone={(message, tone, close) => {
            if (close) setSheet(null);
            say(message, tone);
          }}
        />
      ) : null}
      {sheet?.kind === 'import' ? (
        <ImportSheet
          check={importProblem}
          onClose={() => setSheet(null)}
          onParsed={(imported) => setSheet({ kind: 'importConfirm', imported, replace: profileNames(storesRef.current.profiles?.value ?? {}).includes(imported.name) })}
        />
      ) : null}
      {sheet?.kind === 'importConfirm' ? (
        <ConfirmSheet
          title={sheet.replace ? t('profiles.confirm.replace_title') : t('native.profiles.import_add_title')}
          body={importBody(sheet.imported, sheet.replace)}
          confirm={sheet.replace ? t('profiles.confirm.replace_ok') : t('profiles.import.prompt')}
          kind={sheet.replace ? 'danger' : 'primary'}
          onCancel={() => setSheet(null)}
          onConfirm={() => void addImport(sheet.imported)}
        />
      ) : null}
      {sheet?.kind === 'delete' ? (
        <ConfirmSheet
          title={t('profiles.confirm.delete_title')}
          body={deleteBody(sheet.name)}
          confirm={t('profiles.confirm.delete_ok')}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            const name = sheet.name;
            setSheet(null);
            void remove(name);
          }}
        />
      ) : null}
      {sheet?.kind === 'publish' ? (
        <ConfirmSheet
          title={sheet.declare ? t('native.profiles.publish_title', { name: sheet.name }) : t('native.profiles.unpublish_title', { name: sheet.name })}
          body={
            (sheet.declare
              ? t('native.profiles.publish_body', { name: sheet.name, file: REPO_PIN_LABEL, folder: sheet.folder })
              : t('native.profiles.unpublish_body', { name: sheet.name, file: REPO_PIN_LABEL, folder: sheet.folder })) +
            (sheet.saveFirst > 0 ? t('native.profiles.saved_first', { n: sheet.saveFirst, name: sheet.name }) : '')
          }
          confirm={sheet.declare ? t('profiles.footer.publish') : t('profiles.footer.unpublish')}
          kind="primary"
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            const { name, declare, revision } = sheet;
            setSheet(null);
            void saveThen((saved) => pinWrite('repo', name, declare, revision, saved));
          }}
        />
      ) : null}
      {sheet?.kind === 'clear' ? (
        <ConfirmSheet
          title={t('native.profiles.clear_title')}
          body={inSession ? t('native.profiles.clear_body', { name: inSession }) : t('native.profiles.clear_body_none')}
          confirm={t('profiles.footer.clear_session')}
          onCancel={() => setSheet(null)}
          onConfirm={() => void clearBinding()}
        />
      ) : null}
      {sheet?.kind === 'unsaved' ? (
        <BottomSheet title={`"${selected}"${t('profiles.confirm.unsaved_mid')}${unsaved} ${t('profiles.confirm.unsaved_edit')}`} onClose={() => setSheet(null)}>
          <Text style={styles.muted}>
            {sheet.leave.kind !== 'away'
              ? t('profiles.confirm.unsaved_why')
              : sheet.leave.what === 'screen'
                ? t('native.profiles.unsaved_why_screen')
                : t('native.profiles.unsaved_why_machine')}
          </Text>
          <View style={styles.actions}>
            <Button small label={t('profiles.confirm.cancel')} onPress={() => setSheet(null)} />
            <Button
              small
              kind="danger"
              label={t('profiles.confirm.discard')}
              onPress={() => {
                const next = sheet.leave;
                setSheet(null);
                setDraft(EMPTY_DRAFT);
                proceed(next, false);
              }}
            />
            <Button
              small
              kind="primary"
              label={t('profiles.confirm.save_and_continue')}
              disabled={locked || !!readOnly || !!writeProblem(profilesState, 'profiles', 'global', 'replace')}
              onPress={() => {
                const next = sheet.leave;
                setSheet(null);
                void saveThen((saved) => proceed(next, saved));
              }}
            />
          </View>
        </BottomSheet>
      ) : null}
      {sheet?.kind === 'apply' ? (
        <BottomSheet title={sheet.title} onClose={() => setSheet(null)}>
          {sheet.message.split('\n').map((line, i) => (
            <Text key={i} style={styles.muted}>
              {line}
            </Text>
          ))}
          <View style={styles.actions}>
            <Button small label={t('profiles.confirm.cancel')} onPress={() => setSheet(null)} />
            <Button small kind="primary" label={t('profiles.confirm.apply')} onPress={() => void apply(sheet.name, sheet.mode, sheet.token)} />
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

const TONE: Record<Tone, string> = themed(() => ({ info: colors.muted, good: colors.success, warn: colors.warning, bad: colors.danger }));

function Tag({ text, color }: { text: string; color: string }) {
  useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: alpha(color, 0.14) }]}>
      <Text style={[styles.tagText, { color }]}>{text}</Text>
    </View>
  );
}

function ModelSheet({ title, models, onPick, onClose }: { title: string; models: readonly ModelOption[]; onPick(model: string | null): void; onClose(): void }) {
  useTheme();
  const t = useT();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = models.filter((m) => words.every((w) => `${m.name} ${m.id} ${m.provider}`.toLowerCase().includes(w)));
  return (
    <BottomSheet title={title} onClose={onClose}>
      <TextInput
        accessibilityLabel={t('profiles.search_models')}
        placeholder={t('profiles.search_models')}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        autoCapitalize="none"
        style={[field(), styles.search]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      <OptionRow icon="chevron-right" label={t('profiles.cell.inherit')} detail={t('profiles.cell.pi_persisted_model')} onPress={() => onPick(null)} />
      {shown.map((m) => (
        <OptionRow key={`${m.provider}/${m.id}`} icon="cpu" label={`${m.provider}/${m.id}`} detail={m.name} onPress={() => onPick(`${m.provider}/${m.id}`)} />
      ))}
      {!shown.length ? <Text style={styles.muted}>{t('native.profiles.no_model')}</Text> : null}
    </BottomSheet>
  );
}

function NameSheet({ mode, from, onName, onCancel }: { mode: 'new' | 'duplicate' | 'rename'; from: string; onName(name: string): void; onCancel(): void }) {
  useTheme();
  const t = useT();
  const [name, setName] = useState('');
  const prompt =
    mode === 'new'
      ? t('profiles.name.new')
      : mode === 'rename'
        ? `${t('profiles.name.rename_prefix')}${from}${t('profiles.name.rename_suffix')}`
        : `${t('profiles.name.duplicate_prefix')}${from}${t('profiles.name.duplicate_suffix')}`;
  const title = mode === 'new' ? t('profiles.list.new') : mode === 'rename' ? t('profiles.list.rename') : t('profiles.list.duplicate');
  return (
    <BottomSheet title={title} onClose={onCancel}>
      <TextInput
        accessibilityLabel={prompt}
        placeholder={prompt}
        value={name}
        onChangeText={setName}
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={64}
        onSubmitEditing={() => onName(name)}
        style={[field(), styles.search]}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
      />
      <View style={styles.actions}>
        <Button small label={t('profiles.cancel')} onPress={onCancel} />
        <Button small kind="primary" label={t('profiles.name.ok')} onPress={() => onName(name)} />
      </View>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  pad: { padding: space.section },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.gap, padding: space.section },
  header: { paddingHorizontal: space.section, paddingTop: space.section, gap: 2 },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  faint: { color: colors.faint, fontSize: 11 },
  body: { padding: space.section, gap: space.inset },
  list: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  profile: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: space.inset, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  profileOn: { backgroundColor: colors.raised, borderColor: colors.borderStrong },
  profileText: { color: colors.muted, fontSize: 12.5, fontFamily: type.monoFamily },
  profileTextOn: { color: colors.fg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: space.inset, gap: 6 },
  scopeHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  name: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  tag: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  tagText: { fontSize: 11, fontWeight: '600' },
  setting: { gap: 4, paddingTop: 6 },
  settingLabel: { color: colors.muted, fontSize: 12 },
  routesHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  route: { gap: 4, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  routeName: { color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  mutedName: { color: colors.muted },
  cells: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  footer: { gap: space.gap, paddingHorizontal: space.section, paddingVertical: space.inset, borderTopWidth: 1, borderTopColor: colors.border },
  status: { fontSize: 12, lineHeight: 17 },
  grow: { flex: 1 },
  gap: { gap: space.inset },
  search: { minHeight: 40, color: colors.fg, fontSize: type.body },
}));
