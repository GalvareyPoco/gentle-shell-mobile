import * as Clipboard from 'expo-clipboard';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type Translate } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { RelayClient } from '../relay/client';
import type { Clock } from '../relay/clock';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { DemoContext } from '../state/TabsContext';
import { checkLink } from '../terminal/ui/LinkSheet';
import { alpha, colors, field, radius, space, type } from '../theme';
import { Button, styles as common } from '../ui/common';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Spinner } from '../ui/motion';
import { OptionRow } from '../ui/OptionRow';
import { Segmented } from '../ui/Segmented';
import { Note } from '../settings/parts';
import { AnswerField } from './AnswerField';
import { defaultOption, groupProviders, programOf, providerDetail, providerInitial, shownName, type ProviderInfo } from './model';
import { LoginSession, type Flow, type LoginPort } from './session';
import { themed, useTheme } from '../theme/store';

const CAPTURE_KEY = 'provider-sign-in';

export const SIGN_IN_LINK_MAX_LENGTH = 8192;

const GROUP_TITLES = { signed_in: 'providers.group.signed_in', subscriptions: 'providers.group.subscriptions', api_keys: 'providers.group.api_keys' } as const;

export function ProvidersScreen({ machineId, signIn }: { machineId?: string; signIn?: string }) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const demo = useContext(DemoContext);
  const wantedRef = useRef(signIn ?? null);
  const { machines } = useFleetSnapshot();
  const connected = machines.filter((m) => m.state === 'connected' && fleet.client(m.machine.id));
  const [chosen, setChosen] = useState<string | null>(null);
  const [dropped, setDropped] = useState<string | null>(null);
  const firstId = connected[0]?.machine.id ?? null;
  const chosenGone = !machineId && chosen !== null && !connected.some((m) => m.machine.id === chosen);
  if (!machineId) {
    if (chosenGone) {
      setDropped(machines.find((m) => m.machine.id === chosen)?.machine.name ?? t('native.providers.the_machine'));
      setChosen(null);
    } else if (chosen === null && dropped === null && firstId) {
      setChosen(firstId);
    }
  }
  if (machineId) {
    const asked = connected.find((m) => m.machine.id === machineId);
    if (!asked) {
      const name = machines.find((m) => m.machine.id === machineId)?.machine.name ?? t('native.providers.that_machine');
      return (
        <View style={[common.screen, styles.pad]}>
          <Text style={styles.quiet}>{t('native.providers.not_connected', { name })}</Text>
        </View>
      );
    }
    return (
      <View style={common.screen}>
        <ProvidersPanel key={asked.machine.id} client={fleet.client(asked.machine.id)!} machineId={asked.machine.id} machine={asked.machine.name} demo={demo} wantedRef={wantedRef} />
      </View>
    );
  }
  const pick = (id: string) => {
    setDropped(null);
    setChosen(id);
  };
  const droppedName = chosenGone ? (machines.find((m) => m.machine.id === chosen)?.machine.name ?? t('native.providers.the_machine')) : dropped;
  if (droppedName && connected.length > 0) {
    return (
      <View style={common.screen}>
        <View style={styles.picker}>
          <Note tone="danger">{t('native.providers.dropped_pick', { name: droppedName ?? '' })}</Note>
          <Segmented label={t('phone.ui.details_machine')} segments={connected.map((m) => ({ value: m.machine.id, label: m.machine.name, icon: 'server' as const }))} value={null} onChange={pick} />
        </View>
      </View>
    );
  }
  const shown: MachineView | undefined = connected.find((m) => m.machine.id === chosen) ?? (chosen === null && !droppedName ? connected[0] : undefined);
  if (!shown) {
    return (
      <View style={[common.screen, styles.pad]}>
        <Text style={styles.quiet}>{machines.length ? t('native.providers.none_connected') : t('native.providers.add_machine')}</Text>
      </View>
    );
  }
  return (
    <View style={common.screen}>
      {connected.length > 1 ? (
        <View style={styles.picker}>
          <Segmented label={t('phone.ui.details_machine')} segments={connected.map((m) => ({ value: m.machine.id, label: m.machine.name, icon: 'server' as const }))} value={shown.machine.id} onChange={pick} />
        </View>
      ) : null}
      <ProvidersPanel key={shown.machine.id} client={fleet.client(shown.machine.id)!} machineId={shown.machine.id} machine={shown.machine.name} demo={demo} />
    </View>
  );
}

interface PanelProps {
  client: LoginPort | RelayClient;
  machineId?: string;
  machine: string;
  demo?: boolean;
  clock?: Clock;
  wantedRef?: RefObject<string | null>;
}

export function ProvidersPanel({ wantedRef, ...props }: PanelProps) {
  useTheme();
  const [generation, setGeneration] = useState(0);
  const nobody = useRef(null);
  const back = useCallback(() => setGeneration((g) => g + 1), []);
  return <HelperPanel key={generation} {...props} wantedRef={wantedRef ?? nobody} onBack={back} />;
}

function HelperPanel({ client, machineId, machine, demo = false, clock, wantedRef, onBack }: PanelProps & { wantedRef: RefObject<string | null>; onBack(): void }) {
  useTheme();
  const t = useT();
  const [session] = useState(() => new LoginSession(client, clock, { machineId }));
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  const [query, setQuery] = useState('');
  const [logout, setLogout] = useState<ProviderInfo | null>(null);
  const [installing, setInstalling] = useState<ProviderInfo | null>(null);

  useEffect(() => {
    session.open();
    return () => session.close();
  }, [session]);

  useEffect(() => {
    if (!state.dropped || !client.onState) return;
    return client.onState((s) => {
      if (s === 'connected') onBack();
    });
  }, [client, state.dropped, onBack]);

  useEffect(() => {
    if (state.flow) wantedRef.current = null;
    const row = state.phase === 'open' ? state.providers.find((p) => p.id === wantedRef.current) : undefined;
    if (!row || row.checking) return;
    wantedRef.current = null;
    if (row.oauth && !row.configured) session.begin(row, true);
  }, [session, state, wantedRef]);

  const groups = useMemo(() => groupProviders(state.providers, query), [state.providers, query]);

  if (state.phase === 'unoffered') {
    return (
      <View style={styles.pad}>
        <Note tone="info">{t('native.providers.unoffered', { machine })}</Note>
      </View>
    );
  }

  let body;
  if (state.dropped) {
    body = <Note tone="danger">{t('native.providers.dropped', { machine })}</Note>;
  } else if (state.error && state.phase === 'closed') {
    body = state.retryable ? (
      <View style={styles.gap}>
        <Note tone="danger">{state.error}</Note>
        <View style={styles.actions}>
          <Button small kind="primary" label={t('session.view.try_again')} onPress={() => session.retry()} />
        </View>
      </View>
    ) : (
      <Note tone="danger">{state.error}</Note>
    );
  } else if (logout) {
    body = (
      <View style={styles.gap}>
        <Note tone="danger">{`${t('providers.logout.title_prefix')} ${shownName(logout)}?${t('providers.logout.why_machine', machine)}`}</Note>
        <View style={styles.actions}>
          <Button small label={t('providers.cancel')} onPress={() => setLogout(null)} />
          <Button
            small
            kind="danger"
            label={t('providers.sign_out')}
            onPress={() => {
              session.logout(logout);
              setLogout(null);
            }}
          />
        </View>
      </View>
    );
  } else if (state.stopping) {
    body = (
      <View style={styles.loading}>
        <Spinner color={colors.accent} size={14} />
        <Text style={styles.quiet}>
          {state.startsIn
            ? t('native.providers.stopping_wait', { seconds: Math.ceil(state.startsIn / 1000) })
            : t('native.providers.stopping')}
        </Text>
      </View>
    );
  } else if (state.flow) {
    body = <FlowView flow={state.flow} machine={machine} onAnswer={(prompt, value) => session.answer(state.flow!.seq, prompt, value)} />;
  } else if (state.providers.length === 0 || state.phase === 'opening') {
    body = (
      <View style={styles.loading}>
        <Spinner color={colors.accent} size={14} />
        <Text style={styles.quiet}>{t('providers.loading')}</Text>
      </View>
    );
  } else if (groups.length === 0) {
    body = (
      <View style={styles.empty}>
        <Text style={styles.quiet}>{t('providers.empty.no_match')}</Text>
        <Text style={styles.faint}>{t('providers.empty.try_other')}</Text>
      </View>
    );
  } else {
    body = (
      <View style={styles.groups}>
        {groups.map((g) => (
          <View key={g.id} style={styles.gapSmall}>
            <View style={styles.groupHead}>
              <Text style={common.eyebrow}>{t(GROUP_TITLES[g.id]).toUpperCase()}</Text>
              <Text style={styles.count}>{String(g.providers.length)}</Text>
            </View>
            <View style={styles.card}>
              {g.providers.map((p) => (
                <ProviderRow key={p.id} provider={p} onSignIn={(oauth) => session.begin(p, oauth)} onInstall={() => setInstalling(p)} onSignOut={() => setLogout(p)} />
              ))}
            </View>
          </View>
        ))}
      </View>
    );
  }

  const listing = !state.flow && !state.stopping && !logout && !(state.error && state.phase === 'closed');
  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {t('providers.title')}
        </Text>
        <Text style={styles.hint}>{demo ? t('native.providers.demo') : t('native.providers.machine_hint', { machine })}</Text>
      </View>
      {listing && state.providers.length > 0 && state.phase === 'open' ? (
        <View style={styles.search}>
          <TextInput
            accessibilityLabel={t('providers.search.placeholder')}
            placeholder={t('providers.search.placeholder')}
            value={query}
            onChangeText={setQuery}
            autoCorrect={false}
            autoCapitalize="none"
            style={[field(), styles.searchInput]}
            placeholderTextColor={colors.faint}
            selectionColor={colors.accent}
          />
        </View>
      ) : null}
      <ScrollView style={styles.fill} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {body}
      </ScrollView>
      {state.flow ? (
        <View style={styles.footer}>
          <Button small label={state.flow.finished ? t('providers.back') : t('providers.cancel')} onPress={() => session.cancel()} />
        </View>
      ) : null}
      {installing ? (
        <ConfirmSheet
          title={t('native.providers.install_title', { program: programOf(installing), machine })}
          body={t('native.providers.install_body', { program: programOf(installing), machine })}
          confirm={t('providers.install')}
          kind="primary"
          onCancel={() => setInstalling(null)}
          onConfirm={() => {
            setInstalling(null);
            session.install(installing);
          }}
        />
      ) : null}
    </View>
  );
}

function rowStatus(provider: ProviderInfo, t: Translate): { label: string; color: string } | null {
  if (provider.configured) return provider.source === 'environment' ? { label: t('providers.row.env'), color: colors.info } : { label: t('providers.row.signed_in'), color: colors.success };
  if (provider.checking) return { label: t('providers.row.checking'), color: colors.muted };
  return provider.install ? { label: t('providers.row.not_installed'), color: colors.muted } : null;
}

function ProviderRow({ provider, onSignIn, onInstall, onSignOut }: { provider: ProviderInfo; onSignIn(oauth: boolean): void; onInstall(): void; onSignOut(): void }) {
  useTheme();
  const t = useT();
  const name = shownName(provider);
  const status = rowStatus(provider, t);
  const detail = providerDetail(provider);
  const tint = provider.configured ? colors.success : colors.petal;
  return (
    <View testID={`provider-${provider.id}`} style={styles.row}>
      <View style={[styles.badge, { backgroundColor: alpha(tint, 0.12), borderColor: alpha(tint, 0.25) }]}>
        <Text style={[styles.badgeText, { color: tint }]}>{providerInitial(name)}</Text>
      </View>
      <View style={styles.rowText}>
        <View style={styles.nameLine}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {status ? (
            <View style={[styles.chip, { backgroundColor: alpha(status.color, 0.14) }]}>
              <Text style={[styles.chipText, { color: status.color }]}>{status.label}</Text>
            </View>
          ) : null}
        </View>
        {detail ? (
          <Text style={styles.detail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
        <View style={styles.rowActions}>
          {provider.oauth ? <Button small icon="key-round" label={t('providers.sign_in')} onPress={() => onSignIn(true)} /> : null}
          {provider.install ? <Button small label={t('providers.install')} accessibilityLabel={t('native.providers.install_named', { program: programOf(provider) })} onPress={onInstall} /> : null}
          {provider.apiKey?.interactive ? <Button small icon="key-round" label={t('providers.row.api_key')} onPress={() => onSignIn(false)} /> : null}
          {provider.configured && provider.source === 'stored' ? <Button small kind="ghost" label={t('providers.sign_out')} accessibilityLabel={t('native.providers.sign_out_of', { name })} onPress={onSignOut} /> : null}
        </View>
      </View>
    </View>
  );
}

function LinkCard({ url, note, open }: { url: string; note: string; open: string }) {
  useTheme();
  const t = useT();
  const link = checkLink(url, { maxLength: SIGN_IN_LINK_MAX_LENGTH });
  return (
    <View style={styles.card}>
      <View style={styles.cardBody}>
        <Text style={styles.quiet}>{note}</Text>
        {link.ok ? (
          <>
            <Text accessibilityLabel={t('native.providers.goes_to', { host: link.host })} style={styles.host}>
              {link.host}
            </Text>
            <ScrollView accessibilityLabel={t('native.providers.full_address')} style={styles.urlBox} nestedScrollEnabled>
              <Text selectable style={styles.url}>
                {link.url}
              </Text>
            </ScrollView>
            <View style={styles.actions}>
              <Button small icon="globe" label={open} onPress={() => void Linking.openURL(link.url).catch(() => undefined)} />
            </View>
          </>
        ) : (
          <Note tone="danger">{link.reason}</Note>
        )}
      </View>
    </View>
  );
}

function useNoCapture(): boolean {
  const [protectedScreen, setProtected] = useState(true);
  useEffect(() => {
    let live = true;
    void ScreenCapture.preventScreenCaptureAsync(CAPTURE_KEY).catch(() => live && setProtected(false));
    return () => {
      live = false;
      void ScreenCapture.allowScreenCaptureAsync(CAPTURE_KEY).catch(() => undefined);
    };
  }, []);
  return protectedScreen;
}

function FlowView({ flow, machine, onAnswer }: { flow: Flow; machine: string; onAnswer(prompt: number, value: string): void }) {
  useTheme();
  const t = useT();
  const protectedScreen = useNoCapture();
  const name = flow.install ? programOf({ id: flow.providerId, name: flow.provider }) : shownName({ id: flow.providerId, name: flow.provider });
  const log = flow.log.slice(-3);
  const prompt = flow.prompt?.prompt;
  const defaultIndex = prompt?.type === 'select' ? defaultOption(prompt.options.map((o) => o.label)) : null;
  return (
    <View style={styles.gap}>
      {!protectedScreen ? <Note tone="warning">{t('native.providers.capturable')}</Note> : null}
      <View style={styles.flowHead}>
        <View style={[styles.badge, { backgroundColor: alpha(colors.petal, 0.12), borderColor: alpha(colors.petal, 0.25) }]}>
          <Text style={[styles.badgeText, { color: colors.petal }]}>{providerInitial(name)}</Text>
        </View>
        <View>
          <Text style={styles.faint}>{flow.install ? t('native.providers.install_on', { machine }) : t('providers.header.sign_in_to')}</Text>
          <Text style={styles.flowName}>{name}</Text>
        </View>
      </View>
      {flow.authUrl ? <LinkCard url={flow.authUrl.url} note={flow.authUrl.instructions ?? t('native.providers.open_page_note')} open={t('native.providers.open_page')} /> : null}
      {flow.device ? (
        <View style={styles.gap}>
          <View style={styles.card}>
            <View style={styles.cardBody}>
              <Text style={styles.quiet}>{t('native.providers.device_note')}</Text>
              <View style={styles.codeWell}>
                <Text style={styles.code}>{flow.device.code}</Text>
              </View>
              <View style={styles.actions}>
                <Button small label={t('phone.ui.copy_code')} onPress={() => void Clipboard.setStringAsync(flow.device!.code).catch(() => undefined)} />
              </View>
            </View>
          </View>
          <LinkCard url={flow.device.uri} note={t('native.providers.verification_page')} open={t('providers.flow.open_verification')} />
        </View>
      ) : null}
      {log.length ? (
        <View style={styles.log}>
          {log.map((line, i) => (
            <Text key={i} style={styles.quiet}>
              {line}
            </Text>
          ))}
        </View>
      ) : null}
      {prompt && flow.prompt ? (
        prompt.type === 'select' ? (
          <View style={styles.gapSmall}>
            <Text style={styles.message}>{prompt.message}</Text>
            {prompt.options.map((o, i) => (
              <OptionRow key={o.id} icon="chevron-right" label={i === defaultIndex ? `${o.label} (${t('providers.flow.default_option')})` : o.label} detail={o.description ?? undefined} onPress={() => onAnswer(flow.prompt!.id, o.id)} />
            ))}
          </View>
        ) : (
          <AnswerField
            key={`${flow.seq}:${flow.prompt.id}:${prompt.type}:${prompt.message}`}
            message={prompt.message}
            placeholder={prompt.placeholder}
            masked={prompt.type !== 'text'}
            onSubmit={(value) => onAnswer(flow.prompt!.id, value)}
          />
        )
      ) : null}
      {!flow.finished && !flow.prompt ? (
        <View style={styles.loading}>
          <Spinner color={colors.accent} size={14} />
          <Text style={styles.quiet}>{t(flow.install ? 'providers.agent.installing' : 'providers.flow.waiting')}</Text>
        </View>
      ) : null}
      {flow.finished?.ok ? <Note tone="success">{t(flow.install ? 'native.providers.installed' : 'providers.flow.signed_in')}</Note> : null}
      {flow.finished && !flow.finished.ok ? <Note tone="danger">{flow.finished.error}</Note> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  pad: { padding: space.section },
  picker: { paddingHorizontal: space.section, paddingTop: space.section },
  header: { paddingHorizontal: space.section, paddingTop: space.section, gap: 2 },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 12 },
  search: { paddingHorizontal: space.section, paddingTop: space.inset },
  searchInput: { minHeight: 40, color: colors.fg, fontSize: type.body },
  body: { padding: space.section, gap: space.section },
  groups: { gap: space.section },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingHorizontal: 4 },
  count: { color: colors.faint, fontSize: 10 },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: 4 },
  cardBody: { padding: space.inset, gap: space.gap },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.inset, paddingHorizontal: space.gap, paddingVertical: 8 },
  badge: { width: 30, height: 30, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: type.body, fontWeight: '600' },
  rowText: { flex: 1, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  name: { flexShrink: 1, color: colors.fg, fontSize: type.body },
  chip: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 1 },
  chipText: { fontSize: 11, fontWeight: '600' },
  detail: { color: colors.muted, fontSize: 12 },
  rowActions: { flexDirection: 'row', gap: space.gap, marginTop: 4, flexWrap: 'wrap' },
  gap: { gap: space.inset },
  gapSmall: { gap: space.gap },
  actions: { flexDirection: 'row', gap: space.gap, flexWrap: 'wrap' },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.gap, paddingVertical: space.section },
  empty: { alignItems: 'center', gap: 4, paddingVertical: space.section * 2 },
  quiet: { color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.45 },
  faint: { color: colors.faint, fontSize: 12 },
  flowHead: { flexDirection: 'row', alignItems: 'center', gap: space.inset },
  flowName: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  host: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  url: { color: colors.muted, fontSize: 12, fontFamily: type.monoFamily },
  urlBox: { maxHeight: 120, borderRadius: radius.row, backgroundColor: colors.well, paddingHorizontal: space.gap, paddingVertical: 4 },
  codeWell: { alignItems: 'center', paddingVertical: space.inset, borderRadius: radius.row, backgroundColor: colors.well },
  code: { color: colors.champagne, fontSize: 24, fontFamily: type.monoFamily },
  log: { gap: 2, paddingHorizontal: space.inset, paddingVertical: space.gap, borderRadius: radius.row, backgroundColor: colors.well },
  message: { color: colors.fg, fontSize: type.body },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: space.section, paddingVertical: space.inset, borderTopWidth: 1, borderTopColor: colors.border },
}));
