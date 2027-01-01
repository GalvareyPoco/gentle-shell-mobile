import { useMemo, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useT } from '../i18n';
import { useCenter } from '../center/context';
import { useDestination } from '../center/destination';
import { places } from '../center/rules';
import { chatKey, NEW_CHAT } from '../conversation/chatWork';
import { appChats } from '../conversation/ui/appChats';
import { DraftOffer } from '../conversation/ui/DraftOffer';
import { FolderPicker } from '../conversation/ui/FolderPicker';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { colors, radius, space, touch, type } from '../theme';
import { Button, EmptyState, SectionLabel } from '../ui/common';
import { useBarRoom } from '../ui/AboveBar';
import { FormScrollView } from '../ui/FormScrollView';
import { useKeyboardLift } from '../ui/keyboard';
import { surface } from './sessionSurface';
import { Ico } from '../ui/Lucide';
import { CONNECTION_WORDS, folderName, normalizeFolder } from '../shell/sidebar';
import { useWorkspaceNamesHere } from '../shell/workspaceNames';
import { useRememberedHere } from '../state/workspaces';
import { themed, useTheme } from '../theme/store';

export interface NewSessionScreenProps {
  onOpened(machineId: string, sessionId: string, cwd: string, text: string): void;
  onAddMachine?: () => void;
  onHome?: () => void;
}

export function NewSessionScreen({ onOpened, onAddMachine, onHome }: NewSessionScreenProps) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const { destination } = useCenter();
  const names = useWorkspaceNamesHere();
  const remembered = useRememberedHere();
  const known = useMemo(() => places(machines, names, remembered), [machines, names, remembered]);
  const place = useDestination(destination, known, machines);
  const [work] = useState(() => appChats().chat(NEW_CHAT));
  const text = useSyncExternalStore(work.subscribe, () => work.draft?.text ?? '');
  const chosen = place === undefined ? undefined : machines.find((m) => m.state === 'connected' && (!place || m.machine.id === place.machineId));
  const goTo = (machineId: string, root: string) => destination.choose({ machineId, root, name: root === HOME ? HOME : folderName(root) });
  const client = chosen ? fleet.client(chosen.machine.id) : undefined;

  const bottom = useBarRoom();
  const { style: lift, ref: frame, onLayout } = useKeyboardLift({ animate: { padding: bottom } });

  return (
    <View ref={frame} onLayout={onLayout} style={surface.session}>
      <Animated.View style={[styles.page, lift]}>
      <FormScrollView style={chosen && client ? styles.form : null} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {onHome ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('command_center.name')} onPress={onHome} hitSlop={8} style={({ pressed }) => [styles.home, pressed && styles.pressed]}>
            <Ico name="arrow-left" color={colors.muted} size={14} />
            <Text style={styles.homeText}>{t('command_center.name')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.head}>
          <View testID="new-session-title" style={styles.title}>
            <Ico name="square-terminal" color={colors.petal} size={18} strokeWidth={1.75} />
            <Text accessibilityRole="header" style={styles.heading}>
              {t('sessions.new')}
            </Text>
          </View>
          <Text style={styles.line}>{t('native.new_session.line')}</Text>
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
                    onPress={() => {
                      if (!checked) goTo(m.machine.id, HOME);
                    }}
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

        {chosen && client ? <DraftOffer chats={appChats()} to={place ?? null} machines={machines} /> : null}
        {chosen && client ? (
          <View style={styles.composer}>
            <TextInput
              value={text}
              onChangeText={(next) => work.write(next)}
              placeholder={t('session.tab.placeholder')}
              accessibilityLabel={t('native.new_session.first_message')}
              multiline
              placeholderTextColor={colors.faint}
              selectionColor={colors.accent}
              style={styles.input}
            />
            <Text style={styles.composerHint}>{t('native.new_session.composer_hint')}</Text>
          </View>
        ) : null}
      </FormScrollView>
      {chosen && client ? (
        <View style={styles.picker}>
          <FolderPicker
            key={chosen.machine.id}
            relay={client}
            machineName={chosen.machine.name}
            start={place?.root}
            onBrowsed={(path, asked) => {
              destination.told({ machineId: chosen.machine.id, root: asked }, null);
              if (asked !== HOME || place) goTo(chosen.machine.id, normalizeFolder(path));
            }}
            onUnread={(asked, why) => {
              if (asked === place?.root) destination.told(place, why);
            }}
            onOpened={(sessionId, cwd) => {
              work.passAttached(chatKey(client, sessionId));
              work.clear();
              onOpened(chosen.machine.id, sessionId, cwd, text.trim());
            }}
          />
        </View>
      ) : null}
      </Animated.View>
    </View>
  );
}

const HOME = '~';
const FORM_MAX = 560;
const PICKER_LEAST = 200;

const styles = themed(() => StyleSheet.create({
  content: { paddingHorizontal: space.section, paddingBottom: space.section, gap: space.gap, maxWidth: FORM_MAX, width: '100%', alignSelf: 'center' },
  home: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 32, paddingHorizontal: space.gap, marginTop: space.gap, borderRadius: radius.row },
  homeText: { color: colors.muted, fontSize: type.tab },
  head: { gap: 4, paddingHorizontal: space.gutter, paddingTop: space.inset },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  heading: { flexShrink: 1, color: colors.fg, fontSize: 17, fontWeight: '600' },
  line: { color: colors.muted, fontSize: type.tab, lineHeight: 18 },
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
  picker: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: PICKER_LEAST, width: '100%', maxWidth: FORM_MAX, alignSelf: 'center', paddingHorizontal: space.section },
  page: { flex: 1 },
  form: { flexGrow: 0 },
}));
