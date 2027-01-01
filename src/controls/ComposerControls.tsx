import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useT } from '../i18n';
import { providerTone } from '../conversation/display';
import { colors, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { Spinner } from '../ui/motion';
import type { ChipKind, ComposerBar } from './chips';
import { themed, useTheme } from '../theme/store';

const PROVIDER = themed(() => ([colors.petal, colors.info, colors.success, colors.champagne, colors.warning]));
const CONTEXT = themed(() => ({ success: colors.success, warning: colors.warning, danger: colors.danger } as const));

const HIT = { top: 10, bottom: 10, left: 4, right: 4 };

export function ModelChip({ model, onPress }: { model: NonNullable<ComposerBar['model']>; onPress(): void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={model.label} onPress={onPress} hitSlop={HIT} style={({ pressed }) => [styles.chip, styles.shrink, pressed && styles.pressed]}>
      {model.next ? <Spinner color={colors.info} size={10} /> : <View testID="model-dot" style={[styles.dot, { backgroundColor: PROVIDER[providerTone(model.provider)] }]} />}
      <Text numberOfLines={1} style={[styles.model, model.next ? styles.changing : null]}>
        {model.next ? `${model.name} → ${model.next}` : model.name}
      </Text>
      <Glyph name="chevron-down" color={colors.info} size={10} />
    </Pressable>
  );
}

export function EffortChip({ effort, onPress }: { effort: NonNullable<ComposerBar['effort']>; onPress(): void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={effort.label} onPress={onPress} hitSlop={HIT} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
      <Glyph name={effort.glyph} color={colors.muted} size={12} />
      <Text numberOfLines={1} style={styles.effort}>
        {effort.level}
      </Text>
    </Pressable>
  );
}

export function ContextRing({ context, onPress }: { context: NonNullable<ComposerBar['context']>; onPress(): void }) {
  useTheme();
  const size = 25;
  const r = (size * 17) / 25 / 2 - 1.5;
  const c = size / 2;
  const fraction = Math.min(1, Math.max(0, context.percent / 100));
  const color = CONTEXT[context.tone];
  const end = -Math.PI / 2 + 2 * Math.PI * fraction;
  const large = fraction > 0.5 ? 1 : 0;
  const arc =
    fraction >= 1
      ? null
      : `M ${c} ${c - r} A ${r} ${r} 0 ${large} 1 ${c + r * Math.cos(end)} ${c + r * Math.sin(end)}`;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={context.label} onPress={onPress} hitSlop={HIT} style={styles.ring}>
      <Svg width={size} height={size} testID="context-ring">
        <Circle cx={c} cy={c} r={r + 1} stroke={colors.borderStrong} strokeWidth={2} fill="none" />
        {fraction >= 1 ? <Circle testID="context-arc" cx={c} cy={c} r={r} stroke={color} strokeWidth={2} fill="none" /> : fraction > 0 && arc ? <Path testID="context-arc" d={arc} stroke={color} strokeWidth={2} fill="none" /> : null}
      </Svg>
      <View testID={`context-${context.tone}`} />
    </Pressable>
  );
}

export function CostChip({ cost, onPress }: { cost: string; onPress(): void }) {
  useTheme();
  const t = useT();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('session.usage.session_cost')}: ${cost}`} onPress={onPress} hitSlop={HIT} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}>
      <Text style={styles.cost}>{cost}</Text>
    </Pressable>
  );
}

export function composerControls(bar: ComposerBar, onOpen: (kind: ChipKind) => void) {
  return {
    model: bar.model ? <ModelChip model={bar.model} onPress={() => onOpen('model')} /> : null,
    effort: bar.effort ? <EffortChip effort={bar.effort} onPress={() => onOpen('effort')} /> : null,
    context: bar.context ? <ContextRing context={bar.context} onPress={() => onOpen('context')} /> : null,
    cost: bar.cost ? <CostChip cost={bar.cost} onPress={() => onOpen('usage')} /> : null,
  };
}

const styles = themed(() => StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 6, borderRadius: 6, flexShrink: 0 },
  shrink: { flexShrink: 1, minWidth: 0 },
  pressed: { backgroundColor: colors.surfaceHover },
  dot: { width: 7, height: 7, borderRadius: 4 },
  model: { flexShrink: 1, maxWidth: 120, color: colors.info, fontSize: 12 },
  changing: { maxWidth: 200, color: colors.muted },
  effort: { color: colors.muted, fontSize: 12 },
  ring: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 13, flexShrink: 0 },
  cost: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11.5 },
}));
