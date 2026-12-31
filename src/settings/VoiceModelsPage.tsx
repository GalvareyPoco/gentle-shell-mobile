import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useLanguage, useT, type TextKey } from '../i18n';
import { Fact, Section } from '../screens/SettingsParts';
import { colors, radius, space, touch, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { themed, useTheme } from '../theme/store';
import { Button, styles as common } from '../ui/common';
import { formatSize } from '../ui/size';
import { dictationLanguage } from '../voice/language';
import { appLocalVoice, type LocalVoice } from '../voice/local/app';
import { useModels } from '../voice/local/useModels';
import { installedFile, sourceOf, type SpeechEngine, type SpeechModel } from '../voice/models/catalog';
import { ENGINE_AUTHOR, ENGINE_ORIGINAL } from '../voice/models/credits';
import { recommendModel, type ModelFit, type RecommendationReason } from '../voice/models/recommend';
import { isUnderWay, type FailureReason, type ModelsSnapshot, type ModelStatus } from '../voice/models/store';
import { appVoiceSettings, useVoicePrefs } from '../voice/settings';
import { Chip, Note } from './parts';

const REASON: Record<RecommendationReason, TextKey> = {
  light: 'native.settings.voice_models.reason.light',
  'low-memory': 'native.settings.voice_models.reason.low_memory',
  'modest-memory': 'native.settings.voice_models.reason.modest_memory',
  'medium-memory': 'native.settings.voice_models.reason.medium_memory',
  'fast-phone': 'native.settings.voice_models.reason.fast_phone',
  'few-cores': 'native.settings.voice_models.reason.few_cores',
  language: 'native.settings.voice_models.reason.language',
  'unknown-memory': 'native.settings.voice_models.reason.unknown_memory',
  'not-arm64': 'native.settings.voice_models.reason.not_arm64',
  'limited-space': 'native.settings.voice_models.reason.limited_space',
  'no-space': 'native.settings.voice_models.reason.no_space',
};

const FIT: Record<Exclude<ModelFit, 'good'>, TextKey> = {
  heavy: 'native.settings.voice_models.heavy',
  'no-space': 'native.settings.voice_models.no_space',
  unsupported: 'native.settings.voice_models.unsupported',
};

const FAILURE: Record<FailureReason, TextKey> = {
  network: 'native.settings.voice_models.failed.network',
  space: 'native.settings.voice_models.failed.space',
  checksum: 'native.settings.voice_models.failed.checksum',
  storage: 'native.settings.voice_models.failed.storage',
};

interface EngineWords {
  about?: TextKey;
  languages: TextKey;
  origin: TextKey;
}

const WORDS: Record<SpeechEngine, EngineWords> = {
  whisper: { languages: 'native.settings.voice_models.multilingual', origin: 'native.settings.voice_models.origin.intro' },
  parakeet: { languages: 'native.settings.voice_models.european', origin: 'native.settings.voice_models.origin.intro' },
  tinyasr: {
    about: 'native.settings.voice_models.tinyasr.about',
    languages: 'native.settings.voice_models.tinyasr.languages',
    origin: 'native.settings.voice_models.tinyasr.origin',
  },
};

function formatMemory(bytes: number): string {
  return `${Number((bytes / 1024 ** 3).toFixed(1))} GB`;
}

export function VoiceModelsPage() {
  useTheme();
  const t = useT();
  const [voice] = useState(appLocalVoice);
  const snapshot = useModels(voice);
  return (
    <ScrollView style={common.screen} contentContainerStyle={styles.page}>
      {voice && snapshot ? (
        <Models voice={voice} snapshot={snapshot} />
      ) : (
        <>
          <Note tone="warning">{t('native.settings.voice_models.unavailable')}</Note>
          <Note tone="info">{t('native.settings.voice_models.keyboard')}</Note>
        </>
      )}
    </ScrollView>
  );
}

function Models({ voice, snapshot }: { voice: LocalVoice; snapshot: ModelsSnapshot }) {
  const t = useT();
  const ui = useLanguage();
  const prefs = useVoicePrefs(appVoiceSettings());
  const [hardware] = useState(() => voice.hardware());
  const [problem, setProblem] = useState<TextKey | null>(null);
  const { store } = voice;
  const installed = store.catalog.filter((model) => snapshot.models[model.id]?.state === 'installed').map((model) => model.id);
  const { model: recommended, reason, fits } = recommendModel(hardware, dictationLanguage(prefs.language, ui), voice.freeBytes(), installed, store.catalog);
  const ordered = recommended ? [recommended, ...store.catalog.filter((model) => model !== recommended)] : store.catalog;
  const busy = store.catalog.some((model) => isUnderWay(snapshot.models[model.id]));
  const unknown = t('native.settings.voice_models.unknown');

  const attempt = (work: Promise<unknown>, failure: TextKey) => {
    setProblem(null);
    work.catch(() => setProblem(failure));
  };
  const use = (id: string) => attempt(store.select(id), 'native.settings.voice_models.change_failed');
  const remove = (model: SpeechModel) =>
    Alert.alert(
      t('native.settings.voice_models.delete_title', { name: model.name }),
      t(snapshot.selected === model.id ? 'native.settings.voice_models.delete_confirm_in_use' : 'native.settings.voice_models.delete_confirm', { size: formatSize(installedFile(model).bytes) }),
      [
        { text: t('native.settings.voice_models.keep'), style: 'cancel' },
        { text: t('native.settings.voice_models.delete'), style: 'destructive', onPress: () => attempt(voice.removeModel(model.id), 'native.settings.voice_models.delete_failed') },
      ],
    );

  return (
    <>
      {snapshot.loaded && !installed.length ? <Text style={styles.start}>{t('native.settings.voice_models.start')}</Text> : null}
      <Section icon="cpu" title={t('native.settings.voice_models.phone')}>
        <Fact label={t('native.settings.voice_models.memory')} value={hardware.totalMemory ? formatMemory(hardware.totalMemory) : unknown} />
        <Fact label={t('native.settings.voice_models.cores')} value={hardware.cores ? String(hardware.cores) : unknown} />
        <Note tone="info">{t('native.settings.voice_models.after_speaking')}</Note>
        <Note tone="info">{t('native.settings.voice_models.keyboard')}</Note>
      </Section>
      <Section icon="sparkles" title={t('native.settings.voice_models.models')} description={t('native.settings.voice_models.source')}>
        {snapshot.missing ? <Note tone="warning">{t('native.settings.voice_models.missing')}</Note> : null}
        {problem ? <Note tone="danger">{t(problem)}</Note> : null}
        {recommended ? null : <Note tone="warning">{t(REASON[reason])}</Note>}
        {ordered.map((model) => (
          <ModelCard
            key={model.id}
            model={model}
            status={snapshot.models[model.id] ?? { state: 'absent' }}
            fit={fits[model.id] ?? 'good'}
            reason={model === recommended ? t(REASON[reason]) : null}
            chosen={snapshot.selected === model.id}
            busy={busy || !snapshot.loaded}
            onDownload={() => void store.download(model.id)}
            onCancel={() => void store.cancel(model.id)}
            onUse={() => use(model.id)}
            onDelete={() => remove(model)}
          />
        ))}
      </Section>
    </>
  );
}

interface ModelCardProps {
  model: SpeechModel;
  status: ModelStatus;
  fit: ModelFit;
  reason: string | null;
  chosen: boolean;
  busy: boolean;
  onDownload(): void;
  onCancel(): void;
  onUse(): void;
  onDelete(): void;
}

function ModelCard({ model, status, fit, reason, chosen, busy, onDownload, onCancel, onUse, onDelete }: ModelCardProps) {
  useTheme();
  const t = useT();
  const [showsSource, setShowsSource] = useState(false);
  const { name } = model;
  const size = formatSize(model.bytes);
  const installed = status.state === 'installed';
  const { about, languages } = WORDS[model.engine];
  return (
    <View testID={`voice-model-${model.id}`} style={styles.card}>
      <View style={styles.top}>
        <View style={styles.heading}>
          <Text style={styles.name}>{name}</Text>
          {reason ? <Chip tone="success" label={t('native.settings.voice_models.recommended')} /> : null}
          {chosen ? <Chip tone="info" label={t('native.settings.voice_models.in_use_chip')} /> : null}
          {fit === 'good' ? null : <Chip tone="warning" label={t(FIT[fit])} />}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('native.settings.voice_models.origin.show', { name })}
          accessibilityState={{ expanded: showsSource }}
          onPress={() => setShowsSource((shown) => !shown)}
          style={({ pressed }) => [styles.info, (showsSource || pressed) && styles.infoOn]}
        >
          <Glyph name="info" color={showsSource ? colors.accent : colors.muted} size={18} />
        </Pressable>
      </View>
      {reason ? <Text style={styles.reason}>{reason}</Text> : null}
      {about ? <Text style={styles.reason}>{t(about)}</Text> : null}
      <Text style={styles.detail}>
        {installed ? t('native.settings.voice_models.size_installed', { size: formatSize(installedFile(model).bytes) }) : t('native.settings.voice_models.size', { size })}
      </Text>
      <Text style={styles.detail}>{t('native.settings.voice_models.languages', { languages: t(languages, { count: model.languages.length }) })}</Text>
      <Text style={styles.detail}>{t('native.settings.voice_models.license', { author: ENGINE_AUTHOR[model.engine], license: model.license })}</Text>
      {showsSource ? <Origin model={model} /> : null}
      {status.state === 'failed' ? <Note tone="danger">{t(FAILURE[status.reason])}</Note> : null}
      {status.state === 'downloading' ? <Progress received={status.received} total={status.total} /> : null}
      {status.state === 'verifying' ? <Text style={styles.reason}>{t('native.settings.voice_models.verifying')}</Text> : null}
      {status.state === 'unpacking' ? <Text style={styles.reason}>{t('native.settings.voice_models.unpacking')}</Text> : null}
      <View style={styles.actions}>
        {status.state === 'absent' ? (
          <Button
            style={styles.action}
            label={t('native.settings.voice_models.download')}
            accessibilityLabel={t('native.settings.voice_models.download_named', { name, size })}
            disabled={busy}
            onPress={onDownload}
          />
        ) : null}
        {status.state === 'failed' ? (
          <Button
            style={styles.action}
            label={t('native.settings.voice_models.retry')}
            accessibilityLabel={t('native.settings.voice_models.retry_named', { name })}
            disabled={busy}
            onPress={onDownload}
          />
        ) : null}
        {isUnderWay(status) ? (
          <Button
            style={styles.action}
            label={t('native.settings.voice_models.cancel')}
            accessibilityLabel={t('native.settings.voice_models.cancel_named', { name })}
            onPress={onCancel}
          />
        ) : null}
        {installed && !chosen ? (
          <Button
            style={styles.action}
            kind="primary"
            label={t('native.settings.voice_models.use')}
            accessibilityLabel={t('native.settings.voice_models.use_named', { name })}
            onPress={onUse}
          />
        ) : null}
        {installed ? (
          <Button
            style={styles.action}
            label={t('native.settings.voice_models.delete')}
            accessibilityLabel={t('native.settings.voice_models.delete_named', { name })}
            onPress={onDelete}
          />
        ) : null}
      </View>
    </View>
  );
}

function Origin({ model }: { model: SpeechModel }) {
  useTheme();
  const t = useT();
  const language = useLanguage();
  const { repository, revision, page } = sourceOf(model);
  const author = ENGINE_AUTHOR[model.engine];
  const open = (url: string) => void Linking.openURL(url).catch(() => undefined);
  const facts: [TextKey, string][] = [
    ['native.settings.voice_models.origin.repository', repository],
    ['native.settings.voice_models.origin.file', model.file],
    ['native.settings.voice_models.origin.revision', revision],
    ['native.settings.voice_models.origin.size', t('native.settings.voice_models.origin.bytes', { bytes: new Intl.NumberFormat(language).format(model.bytes) })],
    ['native.settings.voice_models.origin.sha256', model.sha256],
  ];
  return (
    <View style={styles.origin}>
      <Text style={styles.reason}>{t(WORDS[model.engine].origin, { author })}</Text>
      {facts.map(([label, value]) => (
        <View key={label}>
          <Text style={styles.detail}>{t(label)}</Text>
          <Text selectable style={styles.exact}>
            {value}
          </Text>
        </View>
      ))}
      <Text style={styles.reason}>{t('native.settings.voice_models.origin.check')}</Text>
      {model.unpacked ? <Text style={styles.reason}>{t('native.settings.voice_models.origin.unpack')}</Text> : null}
      <View style={styles.actions}>
        <Button style={styles.action} label={t('native.settings.voice_models.origin.page')} onPress={() => open(page)} />
        <Button style={styles.action} label={t('native.settings.voice_models.origin.original', { author })} onPress={() => open(ENGINE_ORIGINAL[model.engine])} />
      </View>
    </View>
  );
}

function Progress({ received, total }: { received: number; total: number }) {
  useTheme();
  const t = useT();
  const percent = Math.floor((100 * received) / total);
  const text = t('native.settings.voice_models.downloading', { percent });
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={text} accessibilityValue={{ min: 0, max: 100, now: percent }} style={styles.progress}>
      <Text style={styles.reason}>{text}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    page: { padding: space.section, gap: space.section },
    start: { color: colors.fg, fontSize: type.body },
    card: { gap: 4, paddingVertical: space.inset, borderTopWidth: 1, borderTopColor: colors.border },
    top: { flexDirection: 'row', alignItems: 'flex-start', gap: space.gap },
    info: { width: touch, height: touch, marginTop: -space.gap, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row },
    infoOn: { backgroundColor: colors.surfaceHover },
    origin: { gap: space.gap, marginTop: 4, padding: space.inset, borderRadius: radius.row, backgroundColor: colors.well },
    exact: { color: colors.fg, fontSize: 12, lineHeight: 17, fontFamily: type.monoFamily },
    heading: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
    name: { flexShrink: 1, color: colors.fg, fontSize: type.body, fontWeight: '500' },
    reason: { color: colors.fg, fontSize: 12, lineHeight: 17 },
    detail: { color: colors.muted, fontSize: 12, lineHeight: 17 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap, marginTop: space.gap },
    action: { height: touch },
    progress: { gap: 6, marginTop: 4 },
    track: { height: 4, borderRadius: radius.pill, overflow: 'hidden', backgroundColor: colors.well },
    fill: { height: 4, backgroundColor: colors.accent },
  }),
);
