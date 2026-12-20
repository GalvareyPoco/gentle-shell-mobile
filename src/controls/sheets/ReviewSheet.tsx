import { StyleSheet, Text, View } from 'react-native';

import { t, useT, type TextKey } from '../../i18n';
import { colors } from '../../theme';
import type { ReviewMode, ReviewScope, ReviewSetting, SessionControls } from '../controls';
import { IslandSheet } from '../IslandSheet';
import { SmallButton } from './parts';
import { themed, useTheme } from '../../theme/store';

export function reviewSummary(mode: ReviewMode): string {
  if (mode.effective === 'unknown' || mode.source === 'unknown') return t('session.review.summary_unknown');
  if (mode.effective === 'enabled') {
    return mode.source === 'clone' ? t('session.review.summary_on_clone') : mode.source === 'global' ? t('session.review.summary_on_global') : t('session.review.summary_on_default');
  }
  return mode.source === 'global' ? t('session.review.summary_off_global') : mode.source === 'clone' ? t('session.review.summary_off_clone') : t('session.review.summary_off_default');
}

const SETTING: Record<ReviewSetting, TextKey> = { enabled: 'session.review.setting_on', disabled: 'session.review.setting_off', unset: 'session.review.setting_not_set', unknown: 'session.review.setting_unknown' };

export function ReviewSheet({ controls, mode, changing, onClose }: { controls: SessionControls; mode: ReviewMode; changing: boolean; onClose(): void }) {
  useTheme();
  const tr = useT();
  const known = mode.effective !== 'unknown';
  const rows: { scope: ReviewScope; title: string; setting: string; target: boolean }[] = [
    // Clone: flip what applies here. Global: only an explicit off turns back on.
    { scope: 'clone', title: tr('session.review.this_repository'), setting: tr(SETTING[mode.scopes.clone]), target: mode.effective !== 'enabled' },
    { scope: 'global', title: tr('session.review.all_repositories'), setting: tr(SETTING[mode.scopes.global]), target: mode.scopes.global === 'disabled' },
  ];
  const press = (target: boolean, scope: ReviewScope) => {
    onClose();
    void controls.setReview(target, scope).catch(() => undefined);
  };
  return (
    <IslandSheet title={tr('session.review.title')} onClose={onClose}>
      <Text style={styles.summary}>{reviewSummary(mode)}</Text>
      {rows.map((row) => {
        const action = row.target ? tr('session.review.turn_on') : tr('session.review.turn_off');
        return (
          <View key={row.scope} style={styles.row}>
            <View style={styles.text}>
              <Text style={styles.title}>{row.title}</Text>
              <Text style={styles.setting}>{row.setting}</Text>
            </View>
            <SmallButton label={action} accessibilityLabel={`${row.title}: ${action}`} disabled={changing || !known} onPress={() => press(row.target, row.scope)} />
          </View>
        );
      })}
      <Text style={styles.footer}>{changing ? tr('session.review.waiting') : tr('session.review.confirm_hint')}</Text>
    </IslandSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  summary: { color: colors.muted, fontSize: 12, lineHeight: 17, paddingHorizontal: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 12 },
  text: { flex: 1, minWidth: 0 },
  title: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  setting: { color: colors.muted, fontSize: 12 },
  footer: { color: colors.faint, fontSize: 11, paddingHorizontal: 8, paddingTop: 2 },
}));
