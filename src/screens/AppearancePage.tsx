import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import type { KeyValueStorage } from '../machines/store';
import { alpha, colors, field, space, touch, type } from '../theme';
import {
  biggerSize,
  clampFontSize,
  current,
  DECORATIONS,
  INPUT_STYLES,
  PANEL_BORDERS,
  readColor,
  SCENE_MOTIONS,
  SCENE_SCALES,
  setAppearance,
  SIZE,
  smallerSize,
  TODO_CORNERS,
  TODO_STYLES,
  TYPING_KISSES,
  useStyle,
  type Appearance,
  type PanelBorders,
  type SceneScale,
  type TodoCorner,
} from '../theme/appearance';
import { fontChoices, type FontSlot } from '../theme/fonts';
import { parseBackdrop } from '../theme/backdrop';
import { derivePalette, parseTheme, type Palette } from '../theme/palette';
import { THEMES } from '../theme/themes';
import { Switch } from '../settings/parts';
import { Button, styles as common } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { Ico } from '../ui/Lucide';
import { Slider } from '../ui/Slider';
import { Section } from './SettingsParts';
import { themed, useTheme } from '../theme/store';

const BORDER_WORDS: Record<PanelBorders, { label: TextKey; summary: TextKey }> = {
  off: { label: 'settings.toggle.off', summary: 'settings.appearance.theme.panel_borders_summary_off' },
  theme: { label: 'settings.appearance.theme.panel_borders_theme', summary: 'settings.appearance.theme.panel_borders_summary_theme' },
  neutral: { label: 'settings.appearance.theme.panel_borders_neutral', summary: 'settings.appearance.theme.panel_borders_summary_neutral' },
  custom: { label: 'settings.appearance.theme.panel_borders_custom', summary: 'settings.appearance.theme.panel_borders_summary_custom' },
};

const SCALE_WORDS: Record<SceneScale, { label: TextKey; summary: TextKey }> = {
  middle: { label: 'native.appearance.scene_scale_middle', summary: 'native.appearance.scene_scale_summary_middle' },
  desktop: { label: 'native.appearance.scene_scale_desktop', summary: 'native.appearance.scene_scale_summary_desktop' },
  fixed22: { label: 'native.appearance.scene_scale_fixed22', summary: 'native.appearance.scene_scale_summary_fixed22' },
};

const CORNER_WORDS: Record<TodoCorner, TextKey> = {
  'top-left': 'settings.appearance.theme.background_anchor_top_left',
  'top-right': 'settings.appearance.theme.background_anchor_top_right',
  'bottom-left': 'settings.appearance.theme.background_anchor_bottom_left',
  'bottom-right': 'settings.appearance.theme.background_anchor_bottom_right',
};

type ThemeFilter = 'all' | 'dark' | 'light' | 'animated';
const FILTERS: { id: ThemeFilter; label: TextKey }[] = [
  { id: 'all', label: 'settings.appearance.themes.filter_all' },
  { id: 'dark', label: 'settings.appearance.themes.filter_dark' },
  { id: 'light', label: 'settings.appearance.themes.filter_light' },
  { id: 'animated', label: 'settings.appearance.themes.filter_animated' },
];

const swatches = new Map<string, { palette: Palette; light: boolean; animated: boolean }>();
function swatchOf(name: string) {
  let found = swatches.get(name);
  if (!found) {
    const file = THEMES.find((t) => t.name === name)!;
    const roles = parseTheme(file);
    found = { palette: derivePalette(roles), light: roles.light, animated: parseBackdrop(file) !== null };
    swatches.set(name, found);
  }
  return found;
}

function admits(filter: ThemeFilter, name: string): boolean {
  const kind = swatchOf(name);
  return filter === 'all' || (filter === 'dark' ? !kind.light : filter === 'light' ? kind.light : kind.animated);
}

/** The app's storage, loaded when used: AsyncStorage's native module isn't there under Jest's navigator tests. */
function appStorage(): KeyValueStorage {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('../machines/asyncStorage') as typeof import('../machines/asyncStorage')).appStorage;
}

function colorSwatches(): string[] {
  const picks = [colors.accent, colors.info, colors.success, colors.warning, colors.danger, colors.teal, colors.purple, colors.champagne, colors.borderStrong, colors.muted, colors.fg];
  return [...new Set(picks.map((c) => readColor(c)).filter((c): c is string => !!c))];
}

export function AppearancePage() {
  useTheme();
  const t = useT();
  const live = useStyle();
  const applied = current.appearance;
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<ThemeFilter>('all');
  const [hex, setHex] = useState(applied.panelBorderColor ?? '');
  const hexBad = applied.panelBorders === 'custom' && hex !== '' && !readColor(hex);
  const kind = (name: string) => (swatchOf(name).light ? 'light' : 'dark');
  const kindLine = (name: string) => {
    const tone = kind(name) === 'light' ? t('native.appearance.light') : t('native.appearance.dark');
    return swatchOf(name).animated ? `${tone} · ${t('settings.appearance.themes.filter_animated')}` : tone;
  };
  const kindWords = (name: string) => {
    const tone = kind(name) === 'light' ? t('native.appearance.light_word') : t('native.appearance.dark_word');
    return swatchOf(name).animated ? `${tone}, ${t('native.appearance.animated_word')}` : tone;
  };
  const shown = useMemo(() => THEMES.filter((theme) => admits(filter, theme.name)), [filter]);
  const percent = (v: number) => Math.round(v * 100);

  const set = (patch: Partial<Appearance>) => {
    setError('');
    setAppearance(appStorage(), patch).catch((e: unknown) => setError(t('native.appearance.save_failed', { error: e instanceof Error ? e.message : String(e) })));
  };

  const font = (slot: FontSlot) => {
    const key = slot === 'interface' ? 'interfaceFont' : slot === 'code' ? 'codeFont' : 'terminalFont';
    const name = t(slot === 'interface' ? 'settings.appearance.fonts.interface' : slot === 'code' ? 'settings.appearance.fonts.code' : 'settings.appearance.fonts.terminal');
    const sizeKey = slot === 'code' ? 'codeFontSize' : slot === 'terminal' ? 'terminalFontSize' : null;
    const size = sizeKey ? applied[sizeKey] : null;
    return (
      <Stacked key={slot} label={name}>
        <Options
          label={name}
          options={[{ value: '', label: t(slot === 'terminal' ? 'settings.appearance.fonts.same_as_code' : 'settings.appearance.fonts.default') }, ...fontChoices(slot).map((f) => ({ value: f, label: f }))]}
          value={applied[key] ?? ''}
          onChange={(v) => set({ [key]: v || null })}
        />
        {sizeKey && size !== null ? (
          <View style={styles.sizeRow}>
            <Text accessibilityLabel={t('native.appearance.font_size', { font: name, size })} style={styles.muted}>
              {t('native.appearance.size_px', { size })}
            </Text>
            <Stepper
              smaller={t('native.appearance.font_smaller', { font: name })}
              bigger={t('native.appearance.font_bigger', { font: name })}
              onSmaller={() => set({ [sizeKey]: clampFontSize(Math.ceil(size) - 1) })}
              onBigger={() => set({ [sizeKey]: clampFontSize(Math.floor(size) + 1) })}
            />
          </View>
        ) : null}
      </Stacked>
    );
  };

  return (
    <View style={common.screen}>
      <FormScrollView contentContainerStyle={styles.page}>
        <Group title={t('settings.nav.appearance.workspace')} />
        <Section icon="message-square" title={t('settings.appearance.composer.section')}>
          <Stacked label={t('settings.appearance.composer.input_style')} hint={t(`settings.appearance.composer.summary_${live.inputStyle}`)}>
            <Options
              label={t('settings.appearance.composer.input_style')}
              options={INPUT_STYLES.map((s) => ({ value: s, label: t(`settings.appearance.composer.choice_${s}`) }))}
              value={live.inputStyle}
              onChange={(inputStyle) => set({ inputStyle })}
            />
          </Stacked>
          <Stacked label={t('session.picker.effort.thinking.label')} hint={t('session.picker.effort.thinking.hint')}>
            <Options
              label={t('session.picker.effort.thinking.label')}
              options={[
                { value: 'hide', label: t('session.picker.effort.thinking.hide') },
                { value: 'show', label: t('session.picker.effort.thinking.show') },
              ]}
              value={live.hideThinking ? 'hide' : 'show'}
              onChange={(v) => set({ hideThinking: v === 'hide' })}
            />
          </Stacked>
        </Section>
        <Section icon="list-todo" title={t('settings.appearance.task_list.section')}>
          <Stacked label={t('settings.appearance.task_list.show_as')} hint={t(`settings.appearance.task_list.summary_${live.todoStyle}`)}>
            <Options
              label={t('settings.appearance.task_list.show_as')}
              options={TODO_STYLES.map((s) => ({ value: s, label: t(`settings.appearance.task_list.choice_${s}`) }))}
              value={live.todoStyle}
              onChange={(todoStyle) => set({ todoStyle })}
            />
          </Stacked>
          {live.todoStyle === 'corner' ? (
            <Stacked label={t('native.appearance.task_corner')}>
              <Options
                label={t('native.appearance.task_corner')}
                options={TODO_CORNERS.map((c) => ({ value: c, label: t(CORNER_WORDS[c]) }))}
                value={live.todoCorner}
                onChange={(todoCorner) => set({ todoCorner })}
              />
            </Stacked>
          ) : null}
          <SwitchRow label={t('settings.appearance.task_list.progress')} hint={t('native.appearance.progress_hint')} value={live.todoTabProgress} onChange={(todoTabProgress) => set({ todoTabProgress })} />
          <SwitchRow label={t('settings.appearance.task_list.notices')} hint={t('settings.appearance.task_list.notices_hint')} value={live.todoToasts} onChange={(todoToasts) => set({ todoToasts })} />
        </Section>

        <Group title={t('settings.nav.appearance.typography')} />
        <Section icon="a-large-small" title={t('settings.appearance.theme.fonts')} description={t('native.appearance.fonts_description')}>
          <View style={styles.setting}>
            <View style={styles.settingText}>
              <Text style={styles.settingLabel}>{t('settings.appearance.theme.interface_size')}</Text>
              <Text accessibilityLabel={`${t('settings.appearance.theme.interface_size')}: ${applied.interfaceSize}%`} style={styles.muted}>{`${applied.interfaceSize}%`}</Text>
            </View>
            {applied.interfaceSize !== SIZE.default ? (
              <Button small label={t('settings.appearance.theme.size_reset')} onPress={() => set({ interfaceSize: SIZE.default })} />
            ) : null}
            <Stepper
              smaller={t('settings.appearance.theme.size_smaller')}
              bigger={t('settings.appearance.theme.size_bigger')}
              onSmaller={() => set({ interfaceSize: smallerSize(applied.interfaceSize) })}
              onBigger={() => set({ interfaceSize: biggerSize(applied.interfaceSize) })}
            />
          </View>
          <Text style={[styles.muted, styles.note]}>{t('native.appearance.fonts_system')}</Text>
          {font('interface')}
          {font('code')}
          {font('terminal')}
        </Section>

        <Group title={t('settings.nav.appearance.themes')} />
        <Section icon="sparkles" title={t('settings.appearance.theme.library')} description={t('native.appearance.library_description')}>
          <View style={styles.active}>
            <Text style={common.eyebrow}>{t('settings.appearance.themes.active')}</Text>
            <Text style={styles.activeName}>{applied.theme}</Text>
            <Text style={styles.muted}>{kindLine(applied.theme)}</Text>
          </View>
          <SwitchRow label={t('native.appearance.match_icon')} hint={t('native.appearance.match_icon_hint')} value={live.matchAppIcon} onChange={(matchAppIcon) => set({ matchAppIcon })} />
          <Options<ThemeFilter> label={t('settings.appearance.theme.filter')} options={FILTERS.map((f) => ({ value: f.id, label: t(f.label) }))} value={filter} onChange={setFilter} />
          <View style={styles.gap} />
          {shown.map((theme) => {
            const { palette: p } = swatchOf(theme.name);
            const on = theme.name === applied.theme;
            return (
              <Pressable
                key={theme.name}
                testID="theme-row"
                accessibilityRole="button"
                accessibilityLabel={`${theme.name}, ${kindWords(theme.name)}`}
                accessibilityState={{ selected: on }}
                onPress={() => (on ? undefined : set({ theme: theme.name }))}
                style={({ pressed }) => [styles.theme, on && styles.themeOn, pressed && !on && styles.pressed]}
              >
                <View testID="theme-preview" style={[styles.preview, { backgroundColor: p.window, borderColor: p.borderStrong }]}>
                  <View style={[styles.previewPanel, { backgroundColor: p.panel }]} />
                  <View style={[styles.previewBubble, { backgroundColor: p.raised }]} />
                  <View style={[styles.previewAccent, { backgroundColor: p.accent }]} />
                  <Text style={[styles.previewText, { color: p.fg }]}>Aa</Text>
                </View>
                <View style={styles.themeText}>
                  <Text style={styles.themeName}>{theme.name}</Text>
                  <Text style={styles.muted}>{kindLine(theme.name)}</Text>
                </View>
                {on ? <Ico name="check" color={colors.accent} size={16} /> : null}
              </Pressable>
            );
          })}
          {shown.length === 0 ? <Text style={[styles.muted, styles.empty]}>{t('settings.appearance.themes.no_match')}</Text> : null}
        </Section>

        <Group title={t('settings.nav.appearance.effects')} />
        <Section icon="sliders-horizontal" title={t('settings.appearance.theme.window_interface')}>
          <SliderRow
            label={t('settings.appearance.theme.transparency')}
            hint={t('settings.appearance.theme.transparency_hint')}
            value={percent(applied.transparency)}
            onChange={(v) => set({ transparency: v / 100 })}
          />
          <SliderRow label={t('settings.appearance.theme.opacity')} hint={t('settings.appearance.theme.opacity_hint')} value={percent(applied.opacity)} onChange={(v) => set({ opacity: v / 100 })} />
          <Stacked label={t('settings.appearance.theme.decorations')} hint={t(`settings.appearance.theme.decorations_summary_${live.decorations}`)}>
            <Options
              label={t('settings.appearance.theme.decorations')}
              options={DECORATIONS.map((d) => ({ value: d, label: t(d === 'shown' ? 'settings.toggle.show' : 'settings.toggle.hide') }))}
              value={live.decorations}
              onChange={(decorations) => set({ decorations })}
            />
          </Stacked>
          <Stacked label={t('settings.appearance.theme.scene_motion')} hint={t(`settings.appearance.theme.motion_summary_${live.sceneMotion}`)}>
            <Options
              label={t('settings.appearance.theme.scene_motion')}
              options={SCENE_MOTIONS.map((m) => ({ value: m, label: t(`settings.appearance.theme.motion_${m}`) }))}
              value={live.sceneMotion}
              onChange={(sceneMotion) => set({ sceneMotion })}
            />
          </Stacked>
          <Stacked label={t('native.appearance.scene_scale')} hint={t(SCALE_WORDS[live.sceneScale].summary)}>
            <Options
              label={t('native.appearance.scene_scale')}
              options={SCENE_SCALES.map((s) => ({ value: s, label: t(SCALE_WORDS[s].label) }))}
              value={live.sceneScale}
              onChange={(sceneScale) => set({ sceneScale })}
            />
          </Stacked>
          <SwitchRow label={t('settings.appearance.theme.animate_working')} hint={t('settings.appearance.theme.animate_working_hint')} value={live.animateWhileWorking} onChange={(animateWhileWorking) => set({ animateWhileWorking })} />
          <Stacked label={t('settings.appearance.theme.typing_kisses')} hint={t(`settings.appearance.theme.typing_kisses_summary_${live.typingKisses}`)}>
            <Options
              label={t('settings.appearance.theme.typing_kisses')}
              options={TYPING_KISSES.map((k) => ({ value: k, label: t(k === 'auto' ? 'settings.appearance.theme.typing_kisses_auto' : 'settings.toggle.off') }))}
              value={live.typingKisses}
              onChange={(typingKisses) => set({ typingKisses })}
            />
          </Stacked>
          <Stacked label={t('settings.appearance.theme.panel_borders')} hint={t(BORDER_WORDS[applied.panelBorders].summary)}>
            <Options
              label={t('settings.appearance.theme.panel_borders')}
              options={PANEL_BORDERS.map((b) => ({ value: b, label: t(BORDER_WORDS[b].label) }))}
              value={applied.panelBorders}
              onChange={(panelBorders) => set({ panelBorders })}
            />
            {applied.panelBorders === 'custom' ? (
              <ColorPicker
                label={t('settings.appearance.theme.panel_border_color')}
                value={applied.panelBorderColor}
                hex={hex}
                bad={hexBad}
                onPick={(color) => {
                  setHex(color);
                  set({ panelBorderColor: color });
                }}
                onHex={(text) => {
                  setHex(text);
                  const color = readColor(text);
                  if (color) set({ panelBorderColor: color });
                }}
              />
            ) : null}
          </Stacked>
        </Section>
        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}
      </FormScrollView>
    </View>
  );
}

function Group({ title }: { title: string }) {
  useTheme();
  return (
    <Text accessibilityRole="header" style={[common.eyebrow, styles.group]}>
      {title}
    </Text>
  );
}

export function Stacked({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  useTheme();
  return (
    <View style={styles.stacked}>
      <Text style={styles.settingLabel}>{label}</Text>
      {hint ? <Text style={styles.muted}>{hint}</Text> : null}
      {children}
    </View>
  );
}

function SliderRow({ label, hint, value, onChange }: { label: string; hint: string; value: number; onChange(value: number): void }) {
  useTheme();
  return (
    <View style={styles.stacked}>
      <Text style={styles.settingLabel}>{label}</Text>
      <Text style={styles.muted}>{hint}</Text>
      <View style={styles.sliderRow}>
        <View style={styles.sliderTrack}>
          <Slider label={label} value={value} text={`${value}%`} onChange={onChange} />
        </View>
        <Text style={styles.sliderValue}>{`${value}%`}</Text>
      </View>
    </View>
  );
}

function SwitchRow({ label, hint, value, onChange }: { label: string; hint: string; value: boolean; onChange(value: boolean): void }) {
  useTheme();
  return (
    <View style={[styles.setting, styles.rule]}>
      <View style={styles.settingText}>
        <Text style={styles.settingLabel}>{label}</Text>
        <Text style={styles.muted}>{hint}</Text>
      </View>
      <Switch label={label} value={value} onChange={onChange} />
    </View>
  );
}

export function Options<T extends string>({ label, options, value, disabled, onChange }: { label: string; options: readonly { value: T; label: string }[]; value: T; disabled?: boolean; onChange(value: T): void }) {
  useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[styles.segmented, disabled && styles.dimmed]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ selected: on, checked: on, ...(disabled ? { disabled: true } : {}) }}
            disabled={disabled}
            onPress={() => (on ? undefined : onChange(o.value))}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text style={[styles.segmentText, on && { color: colors.fg }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Stepper({ smaller, bigger, onSmaller, onBigger }: { smaller: string; bigger: string; onSmaller(): void; onBigger(): void }) {
  useTheme();
  return (
    <View style={styles.stepper}>
      <Pressable accessibilityRole="button" accessibilityLabel={smaller} onPress={onSmaller} style={styles.step}>
        <Ico name="minus" color={colors.muted} size={14} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={bigger} onPress={onBigger} style={styles.step}>
        <Ico name="plus" color={colors.muted} size={14} />
      </Pressable>
    </View>
  );
}

function ColorPicker({ label, value, hex, bad, onPick, onHex }: { label: string; value: string | null; hex: string; bad: boolean; onPick(color: string): void; onHex(text: string): void }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.picker}>
      <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.swatches}>
        {colorSwatches().map((color) => {
          const on = color === value;
          return (
            <Pressable
              key={color}
              accessibilityRole="radio"
              accessibilityLabel={t('native.appearance.color_swatch', { color })}
              accessibilityState={{ selected: on, checked: on }}
              onPress={() => onPick(color)}
              hitSlop={4}
              style={[styles.swatch, { backgroundColor: color }, on && styles.swatchOn]}
            />
          );
        })}
      </View>
      <View style={styles.hexRow}>
        <View style={[styles.hexChip, { backgroundColor: value ?? 'transparent' }]} />
        <TextInput
          accessibilityLabel={t('native.appearance.color_hex')}
          value={hex}
          onChangeText={onHex}
          placeholder={t('native.appearance.color_hex')}
          placeholderTextColor={colors.faint}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          style={[field(), styles.hex, bad && { borderColor: colors.danger }]}
        />
      </View>
      {bad ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {t('native.appearance.color_invalid')}
        </Text>
      ) : null}
      {hex === '' && value ? <Text style={styles.muted}>{t('native.appearance.color_kept', { color: value })}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  page: { padding: space.section, gap: space.section },
  group: { marginTop: space.gap, marginBottom: -space.gap },
  active: { gap: 2, padding: space.inset, marginBottom: space.gap, borderRadius: 8, backgroundColor: colors.well },
  activeName: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  note: { paddingVertical: space.gap },
  gap: { height: space.gap },
  empty: { paddingVertical: space.inset },
  theme: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch + 8, paddingHorizontal: space.gap, borderRadius: 8 },
  themeOn: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  preview: { width: 56, height: 38, borderRadius: 6, borderWidth: 1, overflow: 'hidden' },
  previewPanel: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 14 },
  previewBubble: { position: 'absolute', right: 5, top: 6, width: 22, height: 8, borderRadius: 4 },
  previewAccent: { position: 'absolute', right: 5, bottom: 6, width: 10, height: 10, borderRadius: 5 },
  previewText: { position: 'absolute', left: 18, bottom: 3, fontSize: 12, fontWeight: '600' },
  themeText: { flex: 1, gap: 1 },
  themeName: { color: colors.fg, fontSize: type.body },
  setting: { flexDirection: 'row', alignItems: 'center', gap: space.gap, paddingVertical: space.gap },
  rule: { borderTopWidth: 1, borderTopColor: colors.border },
  settingText: { flex: 1, gap: 2 },
  settingLabel: { color: colors.fg, fontSize: type.body },
  stacked: { gap: 4, paddingVertical: space.gap, borderTopWidth: 1, borderTopColor: colors.border },
  sizeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.gap, marginTop: space.gap },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: space.inset, marginTop: space.gap },
  sliderTrack: { flex: 1 },
  sliderValue: { width: 44, textAlign: 'right', color: colors.fg, fontFamily: type.monoFamily, fontSize: 13 },
  stepper: { flexDirection: 'row', gap: 4, padding: 2, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  step: { width: 36, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  segmented: { flexDirection: 'row', flexWrap: 'wrap', gap: 2, padding: 3, marginTop: space.gap, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  segment: { flexGrow: 1, minWidth: 64, height: 34, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: 'transparent' },
  segmentOn: { backgroundColor: colors.raised, borderColor: alpha(colors.accent, 0.4) },
  dimmed: { opacity: 0.5 },
  segmentText: { color: colors.muted, fontSize: 12, fontWeight: '500' },
  picker: { gap: space.gap, marginTop: space.gap },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.gap },
  swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong },
  swatchOn: { borderWidth: 2, borderColor: colors.fg },
  hexRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  hexChip: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong },
  hex: { flex: 1, color: colors.fg, fontFamily: type.monoFamily, fontSize: 13 },
  error: { color: colors.danger, fontSize: type.tab },
}));
