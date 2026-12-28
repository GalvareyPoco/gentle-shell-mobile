import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { Choice, Note } from '../settings/parts';
import { colors, radius, space, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import type { OrchestratorMode } from './document';
import { Tag } from './listParts';
import { pinLine, REPO_PIN_LABEL, type PinStatus } from './pins';

export interface ScopeCardProps {
  name: string;
  inSession: boolean;
  active: string | null;
  inRepo: boolean;
  pin: PinStatus | null;
  mode: OrchestratorMode;
  controlled: boolean;
  disabled: boolean;
  onMode(mode: OrchestratorMode): void;
  onControlled(on: boolean): void;
}

export function ScopeCard({ name, inSession, active, inRepo, pin, mode, controlled, disabled, onMode, onControlled }: ScopeCardProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.name}>{name}</Text>
        {inSession ? <Tag text={t('profiles.scope.used_in_session')} color={colors.success} /> : null}
        {active === name ? <Tag text={t('profiles.scope.default_new_sessions')} color={colors.accent} /> : null}
        {inRepo ? <Tag text={t('profiles.scope.used_in_repo')} color={colors.warning} /> : null}
        {!inSession && active !== name && !inRepo ? <Text style={styles.faint}>{t('profiles.scope.no_parts')}</Text> : null}
      </View>
      <Text style={styles.muted}>{active ? `${t('profiles.scope.global_default_prefix')} ${active}` : t('profiles.scope.no_global_default')}</Text>
      <Text style={styles.muted}>{pinLine(pin)}</Text>
      {pin?.shadowed ? <Note tone="warning">{t('native.profiles.shadowed', { file: REPO_PIN_LABEL })}</Note> : null}
      <View style={styles.setting}>
        <Text style={styles.label}>{t('profiles.mode.label')}</Text>
        <Choice<OrchestratorMode>
          label={t('profiles.mode.label')}
          options={[
            { value: 'organic', label: t('profiles.mode.organic') },
            { value: 'full-delegation', label: t('profiles.mode.full_delegation') },
          ]}
          value={mode}
          disabled={disabled}
          onChange={onMode}
        />
      </View>
      <View style={styles.setting}>
        <Text style={styles.label}>{t('profiles.controlled.label')}</Text>
        <Choice<'off' | 'on'>
          label={t('profiles.controlled.label')}
          options={[
            { value: 'off', label: t('profiles.controlled.off') },
            { value: 'on', label: t('profiles.controlled.on') },
          ]}
          value={controlled ? 'on' : 'off'}
          disabled={disabled}
          onChange={(value) => onControlled(value === 'on')}
        />
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: space.inset, gap: 6 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  name: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  faint: { color: colors.faint, fontSize: 11 },
  setting: { gap: 4, paddingTop: 6 },
  label: { color: colors.muted, fontSize: 12 },
}));
