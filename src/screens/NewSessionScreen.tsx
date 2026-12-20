// The new tab: what the desktop's fresh agent tab shows (the welcome's
// layout, crates/app/src/features/welcome/view.rs: a mark, a heading, a
// line, then the work), without its banner or wordmark: this app's own
// neutral mark and version, then the machine (option rows, ui.rs
// `option_row`), the first message in a composer card
// ("What are we cooking?", composer.rs) and the folder (the
// conversation's folder picker). "Open here" starts the session there and
// shows it as a tab, the first message waiting in its composer. Opened from
// the home (home/Home.tsx), its Home button goes back there.

import Constants from 'expo-constants';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../i18n';
import { FolderPicker } from '../conversation/ui/FolderPicker';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { colors, radius, space, touch, type } from '../theme';
import { Button, EmptyState, SectionLabel } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { sessionSurface } from './sessionSurface';
import { Ico } from '../ui/Lucide';
import { CONNECTION_WORDS } from '../shell/sidebar';
import { themed, useTheme } from '../theme/store';

export interface NewSessionScreenProps {
  machineId?: string;
  onOpened(machineId: string, sessionId: string, cwd: string, text: string): void;
  onAddMachine?: () => void;
  onHome?: () => void;
}

export function NewSessionScreen({ machineId, onOpened, onAddMachine, onHome }: NewSessionScreenProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const [picked, setPicked] = useState<string | null>(machineId ?? null);
  const [text, setText] = useState('');
  const chosen =
    machines.find((m) => m.machine.id === picked && m.state === 'connected') ?? (picked ? undefined : machines.find((m) => m.state === 'connected'));
  const client = chosen ? fleet.client(chosen.machine.id) : undefined;
  const version = Constants.expoConfig?.version ?? '';

  return (
    <View style={sessionSurface}>
      <FormScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" nestedScrollEnabled>
        {onHome ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('native.home.title')} onPress={onHome} hitSlop={8} style={({ pressed }) => [styles.home, pressed && styles.pressed]}>
            <Ico name="arrow-left" color={colors.muted} size={14} />
            <Text style={styles.homeText}>{t('native.home.title')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.hero}>
          <View style={styles.mark} accessibilityElementsHidden importantForAccessibility="no">
            <Ico name="square-terminal" color={colors.petal} size={26} strokeWidth={1.75} />
          </View>
          <Text accessibilityRole="header" style={styles.heading}>
            {t('sessions.new')}
          </Text>
          <Text style={styles.line}>{t('native.new_session.line')}</Text>
          {version ? <Text style={styles.version}>{`v${version}`}</Text> : null}
        </View>

        {machines.length === 0 ? (
          <EmptyState
            icon="server"
            title={t('native.machines.none')}
            body={t('native.new_session.add_first')}
            action={onAddMachine ? <Button kind="primary" label={t('workspace.machines.add')} onPress={onAddMachine} /> : undefined}
          />
        ) : (
          <>
            <SectionLabel style={styles.label}>{t('native.new_session.start_on')}</SectionLabel>
            <View accessibilityRole="radiogroup" style={styles.machines}>
              {machines.map((m) => {
                const checked = m.machine.id === chosen?.machine.id;
                const selectable = m.state === 'connected';
                return (
                  <Pressable
                    key={m.machine.id}
                    accessibilityRole="radio"
                    accessibilityLabel={m.machine.name}
                    accessibilityState={{ checked, disabled: !selectable }}
                    disabled={!selectable}
                    onPress={() => setPicked(m.machine.id)}
                    style={({ pressed }) => [styles.option, checked && styles.optionOn, pressed && styles.pressed, !selectable && styles.off]}
                  >
                    {checked ? <View style={styles.bar} /> : null}
                    <Ico name="server" color={checked ? colors.accent : colors.muted} size={14} />
                    <Text style={styles.name} numberOfLines={1}>
                      {m.machine.name}
                    </Text>
                    <Text style={styles.state}>{CONNECTION_WORDS[m.state]}</Text>
                    {checked ? <Ico name="check" color={colors.accent} size={12} /> : null}
                  </Pressable>
                );
              })}
            </View>
            {!machines.some((m) => m.state === 'connected') ? (
              <Text style={styles.hint}>{t('native.new_session.none_connected')}</Text>
            ) : null}
          </>
        )}

        {chosen && client ? (
          <>
            <View style={styles.composer}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder={t('session.tab.placeholder')}
                accessibilityLabel={t('native.new_session.first_message')}
                multiline
                placeholderTextColor={colors.faint}
                selectionColor={colors.accent}
                style={styles.input}
              />
              <Text style={styles.composerHint}>{t('native.new_session.composer_hint')}</Text>
            </View>
            <View style={styles.picker}>
              <FolderPicker
                key={chosen.machine.id}
                relay={client}
                machineName={chosen.machine.name}
                onOpened={(sessionId, cwd) => onOpened(chosen.machine.id, sessionId, cwd, text.trim())}
              />
            </View>
          </>
        ) : null}
      </FormScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { paddingHorizontal: space.section, paddingBottom: space.section, gap: space.gap, maxWidth: 560, width: '100%', alignSelf: 'center' },
  home: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 32, paddingHorizontal: space.gap, marginTop: space.gap, borderRadius: radius.row },
  homeText: { color: colors.muted, fontSize: type.tab },
  hero: { alignItems: 'center', gap: 6, paddingTop: space.section * 2, paddingBottom: space.section },
  mark: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.well,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.gap,
  },
  heading: { color: colors.fg, fontSize: 20, fontWeight: '600' },
  line: { color: colors.muted, fontSize: type.tab + 0.5, textAlign: 'center', lineHeight: 20, maxWidth: 360 },
  version: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11, marginTop: 2 },
  label: { paddingHorizontal: space.gutter, paddingTop: space.gap },
  machines: { gap: 2 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.inset,
    minHeight: touch,
    paddingHorizontal: space.inset,
    borderRadius: radius.row,
  },
  optionOn: { backgroundColor: colors.surfaceHover },
  bar: { position: 'absolute', left: 0, top: 11, height: 22, width: 3, borderRadius: 2, backgroundColor: colors.accent },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.5 },
  name: { flex: 1, color: colors.fg, fontSize: 13.5 },
  state: { color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  hint: { color: colors.muted, fontSize: type.tab, paddingHorizontal: space.gutter },
  composer: {
    marginTop: space.gap,
    paddingTop: space.section,
    paddingBottom: 10,
    paddingHorizontal: space.section,
    gap: space.gap,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: { minHeight: 44, maxHeight: 140, color: colors.fg, fontSize: type.body, padding: 0, textAlignVertical: 'top' },
  composerHint: { color: colors.faint, fontSize: 11.5 },
  picker: { height: 420 },
}));
