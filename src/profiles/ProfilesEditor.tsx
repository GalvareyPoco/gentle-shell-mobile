import { NavigationContext } from '@react-navigation/native';
import { useContext, useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import type { DesktopLink } from '../controls/desktopLink';
import { useModelList } from '../controls/useModelList';
import { useWriteCancel } from '../controls/useWriteCancel';
import { t as tNow, useT } from '../i18n';
import { errorText, readConfig, storeProblem, writeProblem } from '../settings/desktopConfig';
import { Note } from '../settings/parts';
import { colors, space, type } from '../theme';
import { BottomSheet } from '../ui/BottomSheet';
import { Button } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Spinner } from '../ui/motion';
import { useBackClose } from '../ui/useBackClose';
import {
  draftRouting,
  draftWith,
  EMPTY_DRAFT,
  followedFallbacks,
  formatSelection,
  ORCHESTRATOR,
  profileNames,
  profileOf,
  routeOf,
  seedDocument,
  supportsFast,
  validateDocument,
  workflowOf,
  type OrchestratorMode,
} from './document';
import { EffortSheet, ModelSheet, NameSheet } from './EditSheets';
import { isOrchestrator, JobModels, type RouteTarget } from './JobModels';
import { LeaveHostContext } from './leaveHost';
import { canReview, inUse, isReview, libraryListWidth, revealFolds, rowLevels, setFast, setModel, setThinking, type Folds, type NamedRouting, type Routing } from './library';
import { Tag } from './listParts';
import { ProfileList } from './ProfileList';
import { ScopeCard } from './ScopeCard';
import { ExportSheet, ImportSheet } from './TransferSheets';
import { importProfile, type ProfileImport } from './transfer';
import { pinsName, pinStatus, pinWinner, REPO_PIN_LABEL } from './pins';
import { carryProblem, NOTHING_READ, pinsProblem as problemOfPins, ProfilesWork, type Leave, type Question, type Tone } from './profilesWork';
import { themed, useTheme } from '../theme/store';

type Rec = Record<string, unknown>;
const NO_FOLDS: Folds = new Map();

export type LeaveGuard = (go: () => void) => boolean;

type Sheet = Question | { kind: 'model' | 'effort'; target: RouteTarget } | { kind: 'name'; mode: 'rename' } | { kind: 'clear' | 'seed' };

export interface ProfilesEditorProps {
  link: DesktopLink;
  machine: string;
  session: boolean;
  folder: string | null;
  onLeaveGuard?(guard: LeaveGuard | null, unsaved?: () => number): void;
  offline?: boolean;
  onSignIn?(provider: string): void;
}

export function ProfilesEditor({ link, machine, session, folder, onLeaveGuard, offline = false, onSignIn }: ProfilesEditorProps) {
  useTheme();
  const t = useT();
  const [agents, setAgents] = useState<string[]>([]);
  const { controls: modelList, state: listed } = useModelList(link);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [query, setQuery] = useState('');
  const [folds, setFolds] = useState<Folds>(NO_FOLDS);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [measured, setMeasured] = useState<number | null>(null);
  const [listOffset, setListOffset] = useState(0);
  const [seedSource, setSeedSource] = useState<{ routing: Rec | null; error: string | null } | null>(null);

  const writeCancel = useWriteCancel();
  const [state, draw] = useState(NOTHING_READ);
  const [work] = useState(() => new ProfilesWork(link, { draw, ask: setSheet, show: setEditing }, writeCancel));
  const { stores, failures, loadError, selected, draft, unsaved, status, notice, busy, stale, staleError } = state;

  useEffect(() => {
    let live = true;
    const opening = work.open({ machine, session });
    void opening.ready.then(async (ready) => {
      if (!ready) return;
      await link.request('list_agent_definitions').then(
        (data) => {
          const raw = (data as Rec | null)?.agents;
          const list = Array.isArray(raw) ? raw.filter((a): a is Rec => !!a && typeof a === 'object') : [];
          if (live) setAgents(list.map((a) => a.name).filter((n): n is string => typeof n === 'string' && n !== ORCHESTRATOR));
        },
        () => undefined,
      );
      await modelList.listModels().catch(() => undefined);
    });
    return () => {
      live = false;
      opening.stop();
    };
  }, [work, link, modelList, machine, session]);

  const profilesStatus = stores.profiles?.status ?? null;
  useEffect(() => {
    if (profilesStatus !== 'missing') return;
    let live = true;
    void readConfig(link, 'models').then(
      (state) => live && setSeedSource({ routing: state.status === 'ok' ? state.value : null, error: storeProblem(state) ? tNow('native.profiles.reported_invalid') : null }),
      (error: unknown) => live && setSeedSource({ routing: null, error: errorText(error) }),
    );
    return () => {
      live = false;
      setSeedSource(null);
    };
  }, [profilesStatus, link]);

  const navigation = useContext(NavigationContext);
  const leaveHost = useContext(LeaveHostContext);
  useEffect(() => {
    if (leaveHost) {
      leaveHost((go) => work.leave({ kind: 'away', what: 'screen', go }));
      return () => leaveHost(null);
    }
    if (!navigation) return;
    return navigation.addListener('beforeRemove', (e) => {
      const action = e.data.action;
      if (work.leave({ kind: 'away', what: 'screen', go: () => navigation.dispatch(action) })) e.preventDefault();
    });
  }, [work, navigation, leaveHost]);
  useEffect(() => {
    if (!onLeaveGuard) return;
    onLeaveGuard((go) => work.leave({ kind: 'away', what: 'machine', go }), () => work.state.unsaved);
    return () => onLeaveGuard(null);
  }, [work, onLeaveGuard]);

  const window = useWindowDimensions();
  const listWidth = libraryListWidth(measured ?? window.width);
  const editorShown = listWidth !== null || (editing && selected !== null);
  const profilesState = stores.profiles;
  useBackClose(() => setEditing(false), listWidth === null && editorShown && unsaved === 0);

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

  const invalid = profilesState.status === 'invalid' || storeProblem(profilesState) === 'invalid' || (profilesState.status === 'ok' && (!profilesState.value || validateDocument(profilesState.value) !== null));
  if (invalid) {
    return (
      <View style={styles.fill}>
        {header}
        <View style={styles.pad}>
          <Note tone="danger">{t('native.profiles.invalid_store')}</Note>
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
              void work.run({ kind: 'seed', document: seed });
            }}
          />
        ) : null}
      </View>
    );
  }

  const doc = profilesState.value!;
  const names = profileNames(doc);
  const carry = carryProblem(profilesState);
  const readOnly = carry ? t('native.profiles.read_only', { problem: carry }) : null;
  const pin = pinStatus(stores.pins);
  const pinsProblem = problemOfPins(state);
  const fallbacks = stores.profile_fallbacks;

  const profile = selected ? profileOf(doc, selected) : {};
  const rowAgents = [...agents, ...Object.keys(profile).filter((k) => k !== ORCHESTRATOR && !agents.includes(k))];

  const levels = (model: string | null) => (model === null ? null : (listed.efforts.get(model) ?? null));
  const edit = (target: RouteTarget, change: (routing: Routing) => Routing) => {
    setSheet(null);
    if (!selected) return;
    work.edit((d) => {
      const now = draftRouting(doc, selected, d);
      return draftWith(d, now, change(now), target.agents);
    });
  };
  const pickModel = (target: RouteTarget, model: string | null) => {
    const takes = target.agents.filter((agent) => model === null || canReview(model) || !isReview(agent));
    edit(target, (now) => setModel(now, takes, model, levels));
    if (takes.length < target.agents.length) work.say(t('profiles.say.reviews_keep_note').trim(), 'warn');
  };
  const offered = (target: RouteTarget) => {
    const takes = (provider: string) => canReview(`${provider}/`) || !target.agents.every(isReview);
    return { models: (listed.models ?? []).filter((m) => takes(m.provider)), missing: listed.missing.filter((m) => takes(m.provider)) };
  };
  const fast = (target: RouteTarget, on: boolean) => {
    edit(target, (now) => setFast(now, draftRouting(doc, selected!, EMPTY_DRAFT), target.agents, on, supportsFast));
    work.say(`${target.label}: ${t(on ? 'profiles.cell.fast' : 'profiles.cell.standard')}${t('profiles.say.kept_suffix')}${selected}.${on ? t('profiles.say.fast_note') : ''}`, 'info');
  };

  const deleteBody = (name: string) => {
    const base = `${t('profiles.confirm.delete_why_prefix')}${name}${t('profiles.confirm.delete_why_mid')}${t('native.profiles.machine_models', { machine })}${t('profiles.confirm.delete_why_suffix')}`;
    if (!fallbacks) return `${base} ${t('native.profiles.delete_leaves_fallbacks')}`;
    if (fallbacks.status === 'ok' && fallbacks.value && followedFallbacks(fallbacks.value, name)) return `${base} ${t('native.profiles.delete_removes_fallbacks')}`;
    return base;
  };

  const importProblem = (imported: ProfileImport): string | null => {
    const current = work.state.stores.profiles?.value;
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

  const confirm = (question: Extract<Sheet, { kind: 'importConfirm' | 'delete' | 'publish' | 'apply' }>) => {
    setSheet(null);
    void work.run(question);
  };
  const leaveBy = (to: Leave, unsaved: 'drop' | 'save') => {
    setSheet(null);
    work.leave(to, unsaved);
  };

  const inSession = state.binding?.kind === 'explicit' ? state.binding.profile : null;
  const active = typeof doc.active === 'string' ? doc.active : null;
  const winner = pinWinner(pin, names);
  const workflow = selected ? workflowOf(doc, selected) : { mode: 'organic' as OrchestratorMode, controlled: false };
  const mode = draft.mode ?? workflow.mode;
  const controlled = draft.controlled ?? workflow.controlled;
  const locked = busy || stale;
  const disabled = locked || !selected || offline;
  const editOff = locked || !!readOnly || offline;
  const makeDefaultOff = readOnly ? t('native.profiles.make_default_off') : null;
  const pinOff = disabled || !pin || !folder || !!pinsProblem;
  const saveBlock = unsaved > 0 ? writeProblem(profilesState, 'profiles', 'global', 'replace') : null;
  const saveBlockText = saveBlock ? t('native.profiles.save_block', { why: saveBlock.replace(/^(Nothing was written|No se escribió nada): /, '') }) : null;

  const profiles: NamedRouting[] = names.map((name) => [name, draftRouting(doc, name, EMPTY_DRAFT)]);
  const used = inUse(names, inSession, active, winner);
  if (selected !== revealed) {
    setRevealed(selected);
    if (selected) setFolds(revealFolds(names, used, folds, selected));
  }
  const marks = (name: string) =>
    [
      { on: inSession === name, text: t('profiles.chip.this_session'), color: colors.success },
      { on: active === name, text: t('profiles.chip.default'), color: colors.accent },
      { on: winner === name, text: t('profiles.chip.this_repo'), color: colors.warning },
    ].filter((mark) => mark.on);

  const notes = (
    <>
      {readOnly ? <Note tone="warning">{readOnly}</Note> : null}
      {pinsProblem ? <Note tone="warning">{pinsProblem}</Note> : null}
      {failures.profile_fallbacks ? <Note tone="warning">{t('native.profiles.fallbacks_unread', { error: failures.profile_fallbacks })}</Note> : null}
      {notice ? <Note tone="warning">{notice}</Note> : null}
    </>
  );
  const outcome = (
    <>
      {status ? <Text style={[styles.status, { color: TONE[status.tone] }]}>{status.text}</Text> : null}
      {staleError ? (
        <View style={styles.actions}>
          <Text style={[styles.status, styles.grow, { color: colors.danger }]}>{staleError}</Text>
          <Button small label={t('native.common.read_again')} onPress={() => void work.run({ kind: 'reread' })} />
        </View>
      ) : null}
    </>
  );
  const unsavedTag = unsaved > 0 ? <Tag text={`${unsaved} ${t('profiles.footer.unsaved_suffix')}`} color={colors.warning} /> : null;
  const list = (
    <ProfileList
      profiles={profiles}
      used={used}
      marks={marks}
      selected={selected}
      query={query}
      onQuery={setQuery}
      folds={folds}
      onFold={(word, folded) => setFolds(new Map(folds).set(word, folded))}
      onPick={(name) => work.leave({ kind: 'switch', name })}
      startAt={listOffset}
      onScrolled={setListOffset}
      notes={editorShown ? null : notes}
      actions={
        <>
          <Button small icon="plus" label={t('profiles.header.new')} disabled={editOff} onPress={() => work.leave({ kind: 'new' })} />
          <Button small kind="ghost" label={t('profiles.list.import')} disabled={editOff || !!saveBlock} onPress={() => void work.run({ kind: 'askImport' })} />
        </>
      }
    />
  );
  const editor = (
    <View style={styles.fill}>
      <FormScrollView key={selected ?? ''} style={styles.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {notes}
        {selected ? (
          <ScopeCard
            name={selected}
            inSession={inSession === selected}
            active={active}
            inRepo={winner === selected}
            pin={pin}
            mode={mode}
            controlled={controlled}
            disabled={editOff}
            onMode={(m) => work.edit((d) => ({ ...d, mode: m }))}
            onControlled={(on) => work.edit((d) => ({ ...d, controlled: on }))}
          />
        ) : (
          <Text style={styles.muted}>{names.length ? t('native.profiles.pick') : t('profiles.empty.none')}</Text>
        )}
        {selected ? (
          <>
            <View style={styles.actions}>
              <Button small label={t('profiles.list.duplicate')} disabled={editOff} onPress={() => work.leave({ kind: 'duplicate' })} />
              <Button small label={t('profiles.list.rename')} disabled={editOff} onPress={() => setSheet({ kind: 'name', mode: 'rename' })} />
              <Button small kind="ghost" label={t('profiles.list.export')} disabled={locked || !!saveBlock} onPress={() => void work.run({ kind: 'export' })} />
              <Button small kind="ghost" label={t('profiles.list.delete')} disabled={editOff} onPress={() => void work.run({ kind: 'askDelete' })} />
            </View>
            <JobModels
              agents={rowAgents}
              draft={draftRouting(doc, selected, draft)}
              levels={levels}
              disabled={editOff}
              onModel={(target) => setSheet({ kind: 'model', target })}
              onEffort={(target) => setSheet({ kind: 'effort', target })}
              onFast={fast}
            />
          </>
        ) : null}
      </FormScrollView>
      <View style={styles.footer}>
        {outcome}
        {saveBlockText ? <Text style={[styles.status, { color: colors.warning }]}>{saveBlockText}</Text> : null}
        {makeDefaultOff && selected && !saveBlockText ? <Text style={[styles.status, { color: colors.warning }]}>{makeDefaultOff}</Text> : null}
        <View style={styles.actions}>
          {unsavedTag}
          <Button small icon="check" label={t('profiles.footer.save')} disabled={disabled || !!readOnly || !!saveBlock || unsaved === 0} onPress={() => void work.run({ kind: 'save' })} />
          {unsaved > 0 ? (
            <Button small kind="ghost" label={t('profiles.confirm.discard')} disabled={locked} onPress={() => void work.run({ kind: 'discard' })} />
          ) : null}
          <Button
            small
            label={t('profiles.footer.make_default')}
            disabled={disabled || !!saveBlock || !!makeDefaultOff}
            onPress={() => void work.run({ kind: 'use', mode: 'default' })}
          />
          {session ? <Button small kind="primary" label={t('profiles.footer.use_session')} disabled={disabled || !!saveBlock} onPress={() => void work.run({ kind: 'use', mode: 'session' })} /> : null}
        </View>
        <View style={styles.actions}>
          <Button
            small
            icon="git-branch"
            label={selected && pin && pinsName(pin.local, selected) ? t('profiles.footer.unpin_repo') : t('profiles.footer.pin_repo')}
            disabled={pinOff || !!saveBlock}
            onPress={() => {
              if (!pinOff) void work.run({ kind: 'pin' });
            }}
          />
          <Button
            small
            label={selected && pin && pinsName(pin.repo, selected) ? t('profiles.footer.unpublish') : t('profiles.footer.publish')}
            disabled={pinOff || !!saveBlock}
            onPress={() => {
              if (!pinOff && folder) void work.run({ kind: 'askPublish', folder });
            }}
          />
          {session ? <Button small kind="ghost" icon="unlink" label={t('profiles.footer.clear_session')} disabled={locked || offline} onPress={() => setSheet({ kind: 'clear' })} /> : null}
        </View>
        <Text style={styles.faint}>
          {folder ? t('native.profiles.pins_for', { folder }) : t('native.profiles.pins_off')}
        </Text>
      </View>
    </View>
  );

  return (
    <View style={styles.fill} onLayout={(event) => setMeasured(event.nativeEvent.layout.width)}>
      {listWidth !== null ? (
        <>
          {header}
          <View style={styles.panes}>
            <View style={{ width: listWidth }}>{list}</View>
            {editor}
          </View>
        </>
      ) : editorShown ? (
        <>
          <View style={styles.back}>
            <Button small kind="ghost" icon="arrow-left" label={t('profiles.list.all')} onPress={() => setEditing(false)} />
            <Text style={[styles.faint, styles.place]}>{t('native.profiles.shell_on', { machine })}</Text>
          </View>
          {editor}
        </>
      ) : (
        <>
          {header}
          {list}
          {!names.length ? <Text style={[styles.muted, styles.pad]}>{t('profiles.empty.none')}</Text> : null}
          {status || staleError || unsavedTag ? (
            <View style={styles.footer}>
              {outcome}
              {unsavedTag ? <View style={styles.actions}>{unsavedTag}</View> : null}
            </View>
          ) : null}
        </>
      )}

      {sheet?.kind === 'model' && selected ? (
        <ModelSheet
          title={t('native.profiles.model_for', { agent: sheet.target.label })}
          inherit={t(isOrchestrator(sheet.target) ? 'profiles.cell.leave_untouched' : 'profiles.cell.inherit')}
          inheritDetail={isOrchestrator(sheet.target) ? undefined : t('profiles.cell.pi_persisted_model')}
          {...offered(sheet.target)}
          loading={listed.modelsLoading}
          onSignIn={
            onSignIn &&
            ((provider) => {
              setSheet(null);
              onSignIn(provider);
            })
          }
          onPick={(model) => pickModel(sheet.target, model)}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === 'effort' && selected ? (
        <EffortSheet
          title={t('native.profiles.effort_for', { agent: sheet.target.label })}
          levels={rowLevels(draftRouting(doc, selected, draft), sheet.target.agents, levels)}
          onPick={(level) => edit(sheet.target, (now) => setThinking(now, sheet.target.agents, level, levels))}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet?.kind === 'name' ? (
        <NameSheet
          mode={sheet.mode}
          from={selected ?? ''}
          onCancel={() => setSheet(null)}
          onName={(name) => {
            setSheet(null);
            void work.run({ kind: sheet.mode, name });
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
            work.say(message, tone);
          }}
        />
      ) : null}
      {sheet?.kind === 'import' ? (
        <ImportSheet check={importProblem} onClose={() => setSheet(null)} onParsed={(imported) => void work.run({ kind: 'askImportOf', imported })} />
      ) : null}
      {sheet?.kind === 'importConfirm' ? (
        <ConfirmSheet
          title={sheet.replace ? t('profiles.confirm.replace_title') : t('native.profiles.import_add_title')}
          body={importBody(sheet.imported, sheet.replace)}
          confirm={sheet.replace ? t('profiles.confirm.replace_ok') : t('profiles.import.prompt')}
          kind={sheet.replace ? 'danger' : 'primary'}
          onCancel={() => setSheet(null)}
          onConfirm={() => confirm(sheet)}
        />
      ) : null}
      {sheet?.kind === 'delete' ? (
        <ConfirmSheet
          title={t('profiles.confirm.delete_title')}
          body={deleteBody(sheet.name)}
          confirm={t('profiles.confirm.delete_ok')}
          onCancel={() => setSheet(null)}
          onConfirm={() => confirm(sheet)}
        />
      ) : null}
      {sheet?.kind === 'publish' ? (
        <ConfirmSheet
          title={sheet.declare ? t('native.profiles.publish_title', { name: sheet.name }) : t('native.profiles.unpublish_title', { name: sheet.name })}
          body={
            (sheet.declare
              ? t('native.profiles.publish_body', { name: sheet.name, file: REPO_PIN_LABEL, folder: sheet.folder ?? '' })
              : t('native.profiles.unpublish_body', { name: sheet.name, file: REPO_PIN_LABEL, folder: sheet.folder ?? '' })) +
            (sheet.saveFirst > 0 ? t('native.profiles.saved_first', { n: sheet.saveFirst, name: sheet.name }) : '')
          }
          confirm={sheet.declare ? t('profiles.footer.publish') : t('profiles.footer.unpublish')}
          kind="primary"
          onCancel={() => setSheet(null)}
          onConfirm={() => confirm({ ...sheet, folder })}
        />
      ) : null}
      {sheet?.kind === 'clear' ? (
        <ConfirmSheet
          title={t('native.profiles.clear_title')}
          body={inSession ? t('native.profiles.clear_body', { name: inSession }) : t('native.profiles.clear_body_none')}
          confirm={t('profiles.footer.clear_session')}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            setSheet(null);
            void work.run({ kind: 'clear' });
          }}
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
              onPress={() => leaveBy(sheet.leave, 'drop')}
            />
            <Button
              small
              kind="primary"
              label={t('profiles.confirm.save_and_continue')}
              disabled={locked || !!readOnly || !!writeProblem(profilesState, 'profiles', 'global', 'replace')}
              onPress={() => leaveBy(sheet.leave, 'save')}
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
            <Button small kind="primary" label={t('profiles.confirm.apply')} onPress={() => confirm(sheet)} />
          </View>
        </BottomSheet>
      ) : null}
    </View>
  );
}

const TONE: Record<Tone, string> = themed(() => ({ info: colors.muted, good: colors.success, warn: colors.warning, bad: colors.danger }));

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  pad: { padding: space.section },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.gap, padding: space.section },
  header: { paddingHorizontal: space.section, paddingTop: space.section, gap: 2 },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  faint: { color: colors.faint, fontSize: 11 },
  body: { padding: space.section, gap: space.inset },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  footer: { gap: space.gap, paddingHorizontal: space.section, paddingVertical: space.inset, borderTopWidth: 1, borderTopColor: colors.border },
  status: { fontSize: 12, lineHeight: 17 },
  grow: { flex: 1 },
  gap: { gap: space.inset },
  panes: { flex: 1, flexDirection: 'row' },
  back: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.gap, paddingHorizontal: space.gap, paddingVertical: space.gutter },
  place: { flexShrink: 1, textAlign: 'right' },
}));
