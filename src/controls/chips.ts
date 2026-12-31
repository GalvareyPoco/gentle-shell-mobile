import { t } from '../i18n';
import { contextTone, costText, effortGlyph, type ContextTone } from '../conversation/display';
import type { ModelInfo } from '../conversation/types';
import { isLiveAgent, isLiveJob, percentText, type ControlsState, type ModelOption, type PermissionMode, type ReviewEffective } from './controls';
import type { ControlGlyphName } from './ControlGlyph';

export type ChipKind = 'model' | 'effort' | 'context' | 'usage' | 'profile' | 'agents' | 'jobs' | 'changes' | 'review' | 'permission';

export interface ComposerBar {
  model: { name: string; provider: string; label: string; next?: string } | null;
  effort: { level: string; glyph: ReturnType<typeof effortGlyph>; label: string } | null;
  context: { percent: number; tone: ContextTone; label: string } | null;
  cost: string | null;
}

export interface NextModel {
  route?: string;
  working: boolean;
}

function modelNamed(route: string, models: readonly ModelOption[] | null): string {
  const at = route.indexOf('/');
  const [provider, id] = [route.slice(0, at), route.slice(at + 1)];
  return models?.find((m) => m.provider === provider && m.id === id)?.name ?? id;
}

export function modelChange({ changingModel, models }: Pick<ControlsState, 'changingModel' | 'models'>, { route, working }: NextModel): { model: string; text: string } | null {
  const model = changingModel?.name ?? (route ? modelNamed(route, models) : null);
  if (model === null) return null;
  return { model, text: t(route && working ? 'session.picker.goes_on' : 'native.models.changing', { model }) };
}

export function composerBar(state: ControlsState, agent: { model: ModelInfo | null; thinkingLevel: string | null }, next: NextModel = { working: false }): ComposerBar {
  const model = state.model ?? agent.model;
  const thinking = state.thinking ?? agent.thinkingLevel;
  const stats = state.stats.status === 'ok' ? state.stats.data : null;
  const name = model ? model.name || model.id : '';
  const change = modelChange(state, next);
  return {
    model: model ? { name, provider: model.provider, label: change?.text ?? t('native.controls.model_label', { name }), ...(change ? { next: change.model } : {}) } : null,
    effort: thinking ? { level: thinking, glyph: effortGlyph(thinking), label: t('native.controls.effort_label', { level: thinking }) } : null,
    context: stats
      ? { percent: stats.percent ?? 0, tone: contextTone(stats.percent), label: t('native.controls.context_label', { percent: percentText(stats.percent) }) }
      : null,
    cost: stats ? costText(stats.cost) : null,
  };
}

export type StatusTone = 'faint' | 'muted' | 'warning' | 'accent' | 'info' | 'danger';

const modeWords = (key: 'normal' | 'auto' | 'yolo' | 'super_yolo') => ({
  get name() {
    return t(`session.permissions.mode_${key}`);
  },
  get description() {
    return t(`session.permissions.mode_${key}_description`);
  },
});

export const MODE_WORDS: Record<PermissionMode, { readonly name: string; readonly description: string }> = {
  normal: modeWords('normal'),
  auto: modeWords('auto'),
  yolo: modeWords('yolo'),
  'super-yolo': modeWords('super_yolo'),
};

export const MODE_STYLE: Record<PermissionMode, { glyph: ControlGlyphName; tone: StatusTone }> = {
  normal: { glyph: 'shield', tone: 'muted' },
  auto: { glyph: 'sparkles', tone: 'info' },
  yolo: { glyph: 'zap', tone: 'warning' },
  'super-yolo': { glyph: 'flame', tone: 'danger' },
};

const reviewLook = (glyph: ControlGlyphName, tone: StatusTone, key: 'session.review.chip_on' | 'session.review.chip_off' | 'session.review.chip_unknown') => ({
  glyph,
  tone,
  get label() {
    return t(key);
  },
});

export const REVIEW_LOOK: Record<ReviewEffective, { glyph: ControlGlyphName; tone: StatusTone; readonly label: string }> = {
  enabled: reviewLook('eye', 'muted', 'session.review.chip_on'),
  disabled: reviewLook('eye-off', 'warning', 'session.review.chip_off'),
  unknown: reviewLook('eye', 'faint', 'session.review.chip_unknown'),
};

export function permissionLabel(mode: PermissionMode, next: PermissionMode | null): string {
  const live = MODE_WORDS[mode].name;
  if (next) return `${live} → ${MODE_WORDS[next].name} · ${t('session.permissions.switch_soon')} ${MODE_WORDS[next].name} ${t('session.permissions.switch_when')}`;
  return `${t('session.permissions.tooltip')} ${live}`;
}

export interface StatusIcon {
  kind: Exclude<ChipKind, 'model' | 'effort' | 'context' | 'usage'>;
  glyph: ControlGlyphName;
  text: string;
  tone: StatusTone;
  textTone: StatusTone;
  label: string;
}

export function statusIcons(state: ControlsState): StatusIcon[] {
  const icons: StatusIcon[] = [];
  if (state.changes.status === 'ok' && state.changes.data.files.length) {
    const files = state.changes.data.files.length;
    icons.push({ kind: 'changes', glyph: 'diff', text: String(files), tone: 'faint', textTone: 'warning', label: `${t('session.activity.review_changes.prefix')} ${files} ${t.n('session.activity.files', files)}` });
  }
  if (state.agents.status === 'ok' && state.agents.data.length) {
    const all = state.agents.data;
    const running = all.filter(isLiveAgent).length;
    const tone = running ? 'warning' : 'muted';
    icons.push({ kind: 'agents', glyph: 'users', text: `${running}/${all.length}`, tone, textTone: tone, label: t('native.controls.helpers_label', { running, total: all.length }) });
  }
  if (state.jobs.status === 'ok' && state.jobs.data.length) {
    const all = state.jobs.data;
    const running = all.filter(isLiveJob).length;
    const tone = running ? 'accent' : 'muted';
    icons.push({ kind: 'jobs', glyph: 'activity', text: String(running), tone, textTone: tone, label: t('native.controls.jobs_label', { running, total: all.length }) });
  }
  if (state.profiles.status === 'ok') {
    const name = state.profile ?? state.profiles.data.active;
    icons.push({ kind: 'profile', glyph: 'sliders-horizontal', text: name ?? '', tone: 'faint', textTone: 'muted', label: name ? t('native.controls.profile_label', { name }) : t('settings.models.profiles') });
  }
  if (state.review.status === 'ok') {
    const look = REVIEW_LOOK[state.review.data.effective];
    const tone = state.review.data.effective === 'enabled' ? 'faint' : look.tone;
    icons.push({ kind: 'review', glyph: look.glyph, text: '', tone, textTone: tone, label: `${look.label} (${t('session.review.receipt_driven')})` });
  }
  if (state.permission.status === 'ok') {
    const { mode, defaultMode } = state.permission.data;
    const style = MODE_STYLE[mode];
    const tone = mode === 'normal' ? 'faint' : style.tone;
    icons.push({ kind: 'permission', glyph: style.glyph, text: '', tone, textTone: tone, label: permissionLabel(mode, defaultMode !== mode ? defaultMode : null) });
  }
  return icons;
}
