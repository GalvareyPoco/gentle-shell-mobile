import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { SectionLabel } from '../ui/common';
import { Ico, type IcoName } from '../ui/Lucide';
import { OptionRow } from '../ui/OptionRow';
import { Some } from './parts';
import type { CenterSession, Place } from './rules';
import { placeOf, stateColor, stateWord } from './words';

export interface RecipientSheetProps {
  sessions: readonly CenterSession[];
  places: readonly Place[];
  several: boolean;
  chosen: string | null;
  place: Place | null;
  onSession(session: CenterSession): void;
  onPlace(place: Place): void;
  onForm(): void;
  onClose(): void;
}

export function RecipientSheet({ sessions, places, several, chosen, place, onSession, onPlace, onForm, onClose }: RecipientSheetProps) {
  useTheme();
  const t = useT();
  const near = sessions.filter((session) => session.state !== 'away');
  return (
    <BottomSheet title={t('command_center.target')} onClose={onClose}>
      {near.length ? <SectionLabel>{t('native.home.sessions')}</SectionLabel> : null}
      <Some items={near}>
        {(session) => (
          <Choice
            key={session.key}
            icon="bot"
            color={stateColor(session.state)}
            name={session.title}
            detail={[placeOf(session, several), stateWord(t, session.state)].filter(Boolean).join(', ')}
            selected={session.key === chosen}
            onPress={() => onSession(session)}
          />
        )}
      </Some>
      <SectionLabel style={styles.label}>{t('command_center.new_session')}</SectionLabel>
      <Some items={places}>
        {(at) => (
          <Choice
            key={`${at.machineId}:${at.root}`}
            icon="folder"
            color={colors.muted}
            name={t('command_center.new_session_in', at.name)}
            detail={several ? at.machineName : ''}
            selected={!chosen && at.machineId === place?.machineId && at.root === place.root}
            onPress={() => onPlace(at)}
          />
        )}
      </Some>
      <OptionRow icon="folder-open" label={t('native.center.choose_folder')} onPress={onForm} />
    </BottomSheet>
  );
}

function Choice({ icon, color, name, detail, selected, onPress }: { icon: IcoName; color: string; name: string; detail: string; selected: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      testID="center-recipient"
      accessibilityRole="button"
      accessibilityLabel={[name, detail].filter(Boolean).join(', ')}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, selected && styles.selected, pressed && styles.pressed]}
    >
      <Ico name={icon} color={color} size={15} />
      <View style={styles.words}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        {detail ? (
          <Text style={styles.detail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {selected ? <Ico name="check" color={colors.accent} size={13} /> : null}
    </Pressable>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    label: { paddingTop: space.gap },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, paddingHorizontal: space.inset, paddingVertical: 6, borderRadius: radius.row },
    selected: { backgroundColor: colors.raised },
    pressed: { backgroundColor: colors.surfaceHover },
    words: { flex: 1, gap: 1 },
    name: { color: colors.fg, fontSize: type.body },
    detail: { color: colors.muted, fontSize: type.tab },
  }),
);
