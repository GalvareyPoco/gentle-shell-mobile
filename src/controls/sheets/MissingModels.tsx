import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { providerName } from '../../providers/names';
import { colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { Copyable, HeldText } from '../../ui/Copyable';
import type { MissingProvider } from '../controls';
import { Loading, SmallButton } from './parts';

export function MissingModels({ missing, loading, onSignIn }: { missing: readonly MissingProvider[]; loading: boolean; onSignIn?(provider: string): void }) {
  useTheme();
  const t = useT();
  return (
    <>
      {missing.map(({ provider, why, signIn, command }) => {
        const name = providerName(provider);
        return (
          <View key={provider} testID={`missing-${provider}`} style={styles.missing}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.why}>{why}</Text>
            {command ? (
              <Copyable text={command} mono>
                <HeldText style={styles.command}>{command}</HeldText>
              </Copyable>
            ) : null}
            {signIn && onSignIn ? (
              <View style={styles.actions}>
                <SmallButton label={t('providers.sign_in')} accessibilityLabel={t('native.models.sign_in_to', { name })} onPress={() => onSignIn(provider)} />
              </View>
            ) : null}
          </View>
        );
      })}
      {loading ? <Loading>{t('session.picker.loading_more')}</Loading> : null}
    </>
  );
}

const styles = themed(() => StyleSheet.create({
  missing: { gap: space.gutter, paddingHorizontal: 12, paddingVertical: 8 },
  name: { color: colors.fg, fontSize: 13, fontWeight: '600' },
  why: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  command: { color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  actions: { flexDirection: 'row' },
}));
