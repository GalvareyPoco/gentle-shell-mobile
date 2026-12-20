import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useLanguage } from '../i18n';
import type { DesktopLink } from '../controls/desktopLink';
import { useWriteCancel } from '../controls/useWriteCancel';
import { colors, radius, space, type } from '../theme';
import { Chip } from '../ui/Chip';
import { Button, SectionLabel } from '../ui/common';
import { Ico } from '../ui/Lucide';
import { Spinner } from '../ui/motion';
import { OverlayScreen } from '../ui/OverlayScreen';
import { Segmented } from '../ui/Segmented';
import { SessionsBrowser } from './browser';
import { MAX_ROWS, rowText, TEXT, type SavedSession, type SessionsScope } from './sessions';
import { themed, useTheme } from '../theme/store';

export interface SessionsSheetProps {
  link: DesktopLink;
  cwd: string;
  machine: string;
  top: number;
  bottom: number;
  onClose(): void;
}

const SCOPES = [
  {
    value: 'project' as SessionsScope,
    get label() {
      return TEXT.project;
    },
    icon: 'folder' as const,
  },
  {
    value: 'all' as SessionsScope,
    get label() {
      return TEXT.all;
    },
    icon: 'globe' as const,
  },
];

export function SessionsSheet({ link, cwd, machine, top, bottom, onClose }: SessionsSheetProps) {
  useTheme();
  useLanguage();
  const writeCancel = useWriteCancel();
  const [browser] = useState(() => new SessionsBrowser({ link, cwd, machine, onClose, cancel: writeCancel }));
  const state = useSyncExternalStore(browser.subscribe, browser.snapshot);
  useEffect(() => {
    void browser.load();
  }, [browser]);
  const all = state.scope === 'all';
  const count = state.entries.length;
  const visible = browser.visible();
  const now = state.readAt;
  return (
    <OverlayScreen
      icon="folder-open"
      title={TEXT.title}
      subtitle={all ? TEXT.subtitleAll : `${cwd} · ${machine}`}
      count={count > 0 ? `${count}${state.nextCursor ? '+' : ''}` : undefined}
      top={top}
      bottom={bottom}
      onClose={onClose}
      toolbar={
        <>
          <View style={styles.toolbar}>
            <View style={styles.field}>
              <Ico name="search" color={colors.faint} size={14} />
              <TextInput
                value={state.query}
                onChangeText={(q) => browser.setQuery(q)}
                placeholder={TEXT.placeholder}
                accessibilityLabel={TEXT.placeholder}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => browser.openFirst()}
                placeholderTextColor={colors.faint}
                selectionColor={colors.accent}
                style={styles.input}
              />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={TEXT.reload} onPress={() => void browser.load()} hitSlop={8} style={styles.reload}>
              {state.loading && count > 0 ? <Spinner color={colors.accent} size={12} /> : <Ico name="refresh-cw" color={colors.muted} size={14} />}
            </Pressable>
          </View>
          <Segmented label={TEXT.scope} segments={SCOPES} value={state.scope} onChange={(s) => browser.setScope(s)} />
          {state.error ? (
            <View style={styles.error} accessibilityRole="alert">
              <Ico name="circle-alert" color={colors.danger} size={12} />
              <Text style={styles.errorText}>{state.error}</Text>
            </View>
          ) : null}
        </>
      }
      footer={
        <>
          <View style={styles.spacer} />
          <Button kind="primary" small icon="plus" label={TEXT.newSession} onPress={() => void browser.newSession()} />
        </>
      }
    >
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {count === 0 ? (
          state.loading ? (
            <View style={styles.loading}>
              <Spinner color={colors.accent} />
              <Text style={styles.muted}>{TEXT.loading}</Text>
            </View>
          ) : state.error ? null : (
            <Empty text={all ? TEXT.emptyAll : TEXT.emptyProject} />
          )
        ) : visible.length === 0 ? (
          <Empty text={state.nextCursor ? TEXT.emptyFilteredMore : TEXT.emptyFiltered} />
        ) : (
          <>
            <SectionLabel style={styles.section}>{all ? TEXT.sectionAll : TEXT.project}</SectionLabel>
            {visible.slice(0, MAX_ROWS).map((entry) => (
              <Row key={entry.id} entry={entry} scope={state.scope} cwd={cwd} now={now} opening={state.opening === entry.id} onPress={() => browser.open(entry)} />
            ))}
            {visible.length > MAX_ROWS ? <Text style={styles.hidden}>{`${visible.length - MAX_ROWS} ${TEXT.hidden}`}</Text> : null}
          </>
        )}
        {state.nextCursor ? (
          <View style={styles.more}>
            <Button small icon="chevron-down" label={TEXT.more} disabled={state.loading} onPress={() => void browser.load(true)} />
          </View>
        ) : null}
      </ScrollView>
    </OverlayScreen>
  );
}

function Empty({ text }: { text: string }) {
  useTheme();
  useLanguage();
  return (
    <View style={styles.empty}>
      <Ico name="inbox" color={colors.faint} size={16} />
      <Text style={styles.muted}>{text}</Text>
    </View>
  );
}

function Row({ entry, scope, cwd, now, opening, onPress }: { entry: SavedSession; scope: SessionsScope; cwd: string; now: number; opening: boolean; onPress(): void }) {
  useTheme();
  useLanguage();
  const text = rowText(entry, { scope, cwd, now });
  const current = entry.current;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={text.title}
      accessibilityState={{ selected: current, busy: opening }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, current && styles.current, pressed && !current && styles.pressed]}
    >
      {current ? <View style={styles.bar} /> : null}
      <View style={styles.iconBox}>{opening ? <Spinner color={colors.accent} size={12} /> : <Ico name={current ? 'check' : 'file-text'} color={current ? colors.accent : colors.muted} size={14} />}</View>
      <View style={styles.texts}>
        <View style={styles.titleLine}>
          <Text style={[styles.title, !text.titled && styles.untitled]} numberOfLines={1}>
            {text.title}
          </Text>
          {current ? <Chip label={TEXT.current} color={colors.accent} /> : null}
        </View>
        {text.subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {text.subtitle}
          </Text>
        ) : null}
        <Text style={styles.meta} numberOfLines={1}>
          {text.meta}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.input },
  input: { flex: 1, color: colors.fg, fontSize: 14, paddingVertical: 0 },
  reload: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  error: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  errorText: { flex: 1, color: colors.danger, fontSize: 12 },
  spacer: { flex: 1 },
  body: { paddingHorizontal: space.gap, paddingBottom: space.section, gap: 2 },
  section: { paddingHorizontal: 12, paddingBottom: 4 },
  loading: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingVertical: 32 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 32 },
  muted: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  hidden: { paddingHorizontal: 12, paddingVertical: 8, color: colors.faint, fontSize: 12 },
  more: { paddingHorizontal: 12, paddingTop: 4, alignItems: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8, minHeight: 56, borderRadius: radius.row },
  current: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  bar: { position: 'absolute', left: 0, top: 10, bottom: 10, width: 2, borderRadius: 1, backgroundColor: colors.accent },
  iconBox: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.well, borderWidth: 1, borderColor: colors.borderStrong },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  title: { flexShrink: 1, color: colors.fg, fontSize: type.body },
  untitled: { color: colors.faint },
  subtitle: { color: colors.muted, fontSize: 12 },
  meta: { color: colors.faint, fontSize: 12 },
}));
