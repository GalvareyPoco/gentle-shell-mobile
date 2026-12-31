import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { providerTone } from '../../conversation/display';
import { subscriptionName } from '../../providers/names';
import { alpha, colors } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { IslandSheet } from '../IslandSheet';
import { useWriteCancel } from '../useWriteCancel';
import { orderModels, type ControlsState, type ModelOption, type SessionControls } from '../controls';
import { formatTokens } from './ContextSheet';
import { MissingModels } from './MissingModels';
import { ErrorText, Loading } from './parts';
import { themed, useTheme } from '../../theme/store';

const PROVIDER = themed(() => ([colors.petal, colors.info, colors.success, colors.champagne, colors.warning]));

function Chip({ text, color }: { text: string; color: string }) {
  useTheme();
  return <Text style={[styles.chip, { color, backgroundColor: alpha(color, 0.12), borderColor: alpha(color, 0.22) }]}>{text}</Text>;
}

export interface ModelSheetProps {
  controls: SessionControls;
  state: Pick<ControlsState, 'models' | 'modelRefused' | 'modelsLoading' | 'missing' | 'changingModel' | 'modelError' | 'modelsError'>;
  current: { id: string; provider: string } | null;
  change: string | null;
  onSignIn?(provider: string): void;
  onClose(): void;
}

const NO_MODELS: readonly ModelOption[] = [];

export function ModelSheet({ controls, state, current, change, onSignIn, onClose }: ModelSheetProps) {
  useTheme();
  const t = useT();
  const { missing, modelsLoading, changingModel, modelError, modelsError } = state;
  const models = state.models ?? (state.modelRefused ? NO_MODELS : null);
  const cancel = useWriteCancel();
  const [query, setQuery] = useState('');
  const open = useRef(false);

  useEffect(() => {
    open.current = true;
    controls.listModels().catch(() => undefined);
    return () => {
      open.current = false;
    };
  }, [controls]);

  const close = () => {
    controls.dismissModelError();
    onClose();
  };
  const pick = async (model: ModelOption) => {
    if (changingModel?.provider === model.provider && changingModel.id === model.id) return;
    const taken = await controls.setModel(model, cancel()).catch(() => false);
    if (taken && open.current) onClose();
  };

  const shown = orderModels(models ?? NO_MODELS, current, query);
  const header = (
    <View testID="model-search-row" style={styles.search}>
      <Glyph name="search" color={colors.faint} size={12} />
      <TextInput
        accessibilityLabel={t('session.tab.search_models')}
        placeholder={t('session.tab.search_models')}
        placeholderTextColor={colors.dim}
        value={query}
        onChangeText={setQuery}
        selectionColor={colors.accent}
        style={styles.field}
      />
    </View>
  );
  const pinned =
    change || modelError ? (
      <>
        {change ? <Loading>{change}</Loading> : null}
        {modelError ? <ErrorText>{modelError}</ErrorText> : null}
      </>
    ) : null;
  let provider = '';
  const rows: ReactNode[] = [];
  for (const m of shown) {
    if (m.provider !== provider) {
      provider = m.provider;
      rows.push(
        <View key={`h-${provider}`} style={styles.group}>
          <View testID={`provider-dot-${provider}`} style={[styles.dot, { backgroundColor: PROVIDER[providerTone(provider)] }]} />
          <Text style={styles.section}>{subscriptionName(provider) ?? provider.toUpperCase()}</Text>
        </View>,
      );
    }
    const on = current?.id === m.id && current?.provider === m.provider;
    rows.push(
      <Pressable
        key={`${m.provider}/${m.id}`}
        accessibilityRole="button"
        accessibilityLabel={on ? `${m.name}, ${t('sessions.row.current')}` : m.name}
        accessibilityState={{ selected: on }}
        onPress={() => void pick(m)}
        style={({ pressed }) => [styles.row, (pressed || on) && styles.rowOn]}
      >
        <Text numberOfLines={1} style={[styles.name, { color: on ? colors.accent : colors.fg }]}>
          {m.name}
        </Text>
        {m.contextWindow ? <Chip text={formatTokens(m.contextWindow)} color={colors.muted} /> : null}
        {m.reasoning ? <Chip text={t('session.picker.reasoning')} color={colors.petal} /> : null}
        {on ? <Glyph name="check" color={colors.accent} size={12} /> : null}
      </Pressable>,
    );
  }
  return (
    <IslandSheet title={t('session.details.model')} header={header} pinned={pinned} onClose={close}>
      {!models && !modelsError ? <Loading>{t('session.picker.loading')}</Loading> : null}
      {models && !shown.length && !(modelsLoading || missing.length) ? <Text style={styles.empty}>{models.length ? t('session.picker.no_models_match') : t('session.picker.no_models_yet')}</Text> : null}
      <View>{rows}</View>
      <MissingModels
        missing={missing}
        loading={modelsLoading}
        onSignIn={
          onSignIn &&
          ((id) => {
            close();
            onSignIn(id);
          })
        }
      />
      {modelsError ? <ErrorText>{modelsError}</ErrorText> : null}
    </IslandSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.well },
  field: { flex: 1, minWidth: 0, padding: 0, color: colors.fg, fontSize: 13 },
  group: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingTop: 8, paddingBottom: 4 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  section: { color: colors.faint, fontSize: 10, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  rowOn: { backgroundColor: colors.surfaceHover },
  name: { flex: 1, minWidth: 0, fontSize: 13 },
  chip: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, borderWidth: 1, fontSize: 10.5 },
  empty: { color: colors.faint, fontSize: 12, paddingHorizontal: 12, paddingVertical: 16 },
}));
