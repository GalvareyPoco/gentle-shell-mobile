import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type KeyDownEvent } from 'react-native';

import { useT } from '../i18n';
import { sharedConversation } from '../conversation/follow';
import type { ConversationRelay } from '../conversation/relayPort';
import { parseCommands, type SlashCommand } from '../controls/slash';
import { useDesktopLink } from '../controls/useDesktopLink';
import { keyOf } from '../state/tabs';
import { useRememberedHere } from '../state/workspaces';
import { useFleet, useFleetSnapshot } from '../state/FleetContext';
import { useTabsSnapshot } from '../state/TabsContext';
import { alpha, colors, growthIn, lineText, space, touch, type } from '../theme';
import { useKeyboardLift } from '../ui/keyboard';
import { PopIn } from '../theme/live';
import { Ico, type IcoName } from '../ui/Lucide';
import { Scrim } from '../ui/Scrim';
import { baseKey, noteHardwareKey, useHardwareKeyboard, useNativeKeys } from './keys';
import { MEDIUM_MIN } from './layout';
import { PALETTE_CATEGORIES, paletteLines, paletteRows, type PaletteAction, type PaletteCategory, type PaletteFolder, type PaletteIcon, type PaletteRow } from './palette';
import { useWorkspaceNamesHere } from './workspaceNames';
import { themed, useTheme } from '../theme/store';

const ICONS: Record<PaletteIcon, IcoName> = {
  'message-square': 'message-square',
  server: 'server',
  plus: 'plus',
  'folder-clock': 'folder-clock',
  settings: 'settings',
  gauge: 'gauge',
  globe: 'globe',
  info: 'info',
  brain: 'brain',
  bot: 'bot',
  'server-plus': 'server',
  sparkles: 'sparkles',
  'shield-check': 'shield-check',
  file: 'file',
  files: 'files',
  'git-branch': 'git-branch',
  check: 'check',
  layers: 'layers',
  users: 'users',
  history: 'history',
  'scan-qr-code': 'scan-qr-code',
  'key-round': 'key-round',
  zap: 'zap',
  'square-terminal': 'square-terminal',
  radar: 'radar',
};

function SlashSource({ relay, session, onCommands }: { relay: ConversationRelay; session: string; onCommands(commands: SlashCommand[]): void }) {
  const link = useDesktopLink(relay, session);
  useEffect(() => {
    let gone = false;
    link.command({ type: 'get_commands' }).then(
      (record) => gone || onCommands(parseCommands(record)),
      () => gone || onCommands([]),
    );
    return () => {
      gone = true;
    };
  }, [link, onCommands]);
  return null;
}

const KEYS = { up: '↑', down: '↓', enter: '↵', left: '←', right: '→', esc: 'esc' } as const;

export function PaletteSheet({
  top,
  bottom,
  folder,
  category: initialCategory = 'all',
  onRun,
  onRename,
  onClose,
}: {
  top: number;
  bottom: number;
  category?: PaletteCategory;
  folder?: PaletteFolder;
  onRun(action: PaletteAction): void;
  onRename?(key: string, name: string): void;
  onClose(): void;
}) {
  useTheme();
  const t = useT();
  const fleet = useFleet();
  const { machines } = useFleetSnapshot();
  const tabs = useTabsSnapshot();
  const names = useWorkspaceNamesHere();
  const keyboard = useHardwareKeyboard();
  const { width } = useWindowDimensions();
  const wide = width >= MEDIUM_MIN;
  const [query, setQueryNow] = useState('');
  const [category, setCategoryNow] = useState<PaletteCategory>(initialCategory);
  const [selected, setSelected] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<{ key: string; text: string } | null>(null);
  const enterAt = useRef(0);
  const [commands, setCommands] = useState<SlashCommand[] | undefined>(undefined);
  const shown = tabs.tabs.find((tab) => keyOf(tab) === tabs.active);
  const shownLive = !!shown && machines.some((m) => m.machine.id === shown.machineId && m.state === 'connected');
  const relay = shown && shownLive ? fleet.client(shown.machineId) : undefined;
  const remembered = useRememberedHere();
  const placeholder = PALETTE_CATEGORIES.find((c) => c.value === category)!.placeholder;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => paletteRows(query, machines, tabs, folder, category, commands, names, remembered), [query, machines, tabs, folder, category, commands, names, remembered, t]);
  const lines = useMemo(() => paletteLines(rows), [rows]);
  const enabled = useMemo(() => rows.filter((row) => !row.disabled), [rows]);
  const start = Math.max(0, enabled.findIndex((row) => !row.key.startsWith('start:')));
  const at = (i: number | null) => Math.min(i ?? start, enabled.length - 1);
  const chosen = enabled[at(selected)]?.key;
  const { lift: overlap, ref: keyboardBox, onLayout: measureBox } = useKeyboardLift();
  const setQuery = (text: string) => {
    setQueryNow(text);
    setSelected(null);
  };
  const setCategory = (next: PaletteCategory) => {
    setCategoryNow(next);
    setSelected(null);
  };
  const run = (action: PaletteAction) => {
    if (action.kind !== 'slash') return onRun(action);
    const client = fleet.client(action.machineId);
    if (client) void sharedConversation(client, action.sessionId).send(action.text).catch(() => undefined);
    onRun({ kind: 'session', machineId: action.machineId, sessionId: action.sessionId, title: action.title, ...(action.cwd ? { cwd: action.cwd } : {}) });
  };
  const move = (delta: number) => {
    const n = enabled.length;
    if (!n) return;
    setSelected((i) => (((at(i) + delta) % n) + n) % n);
  };
  const cycle = (forward: boolean) => {
    const at = PALETTE_CATEGORIES.findIndex((c) => c.value === category);
    const n = PALETTE_CATEGORIES.length;
    setCategory(PALETTE_CATEGORIES[(at + (forward ? 1 : n - 1)) % n].value);
  };
  const finishRename = (commit: boolean) => {
    if (!renaming) return;
    const name = renaming.text.trim();
    setRenaming(null);
    if (commit && name) onRename?.(renaming.key, name);
  };
  const pressEnter = () => {
    if (renaming) return finishRename(true);
    const row = enabled[at(selected)];
    if (row) run(row.action);
  };
  const pressEscape = () => (renaming ? finishRename(false) : onClose());
  const onKeyDown = (e: KeyDownEvent) => {
    const k = e.nativeEvent;
    noteHardwareKey();
    const key = baseKey(k);
    const modified = !!(k.ctrlKey || k.metaKey || k.altKey);
    let handled = true;
    if (key === 'escape') pressEscape();
    else if (key === 'enter') {
      enterAt.current = Date.now();
      pressEnter();
    } else if (renaming) handled = false;
    else if (key === 'arrowup' || (key === 'p' && k.ctrlKey && !k.metaKey && !k.altKey)) move(-1);
    else if (key === 'arrowdown' || (key === 'n' && k.ctrlKey && !k.metaKey && !k.altKey)) move(1);
    else if (key === 'tab' && !modified) cycle(!k.shiftKey);
    else if ((key === 'arrowleft' || key === 'arrowright') && !modified && !k.shiftKey && !query) cycle(key === 'arrowright');
    else handled = false;
    if (handled) e.stopPropagation();
  };
  useNativeKeys(onKeyDown, { paletteKeys: true });
  const submitted = (go: () => void) => () => {
    if (Date.now() - enterAt.current < 400) return;
    go();
  };
  const content = (
    <View
      ref={keyboardBox}
      onLayout={measureBox}
      onKeyDown={onKeyDown}
      testID="palette-body"
      accessibilityLabel={t('workspace.badge.icon.palette')}
      style={[styles.fill, { paddingBottom: wide ? 0 : Math.max(bottom, overlap) }]}
    >
      <View style={styles.searchRow}>
        <Ico name="search" color={colors.muted} size={16} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          autoFocus
          placeholder={placeholder}
          accessibilityLabel={placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={submitted(pressEnter)}
          placeholderTextColor={colors.faint}
          selectionColor={colors.accent}
          style={styles.input}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={t('session.agents.close')} onPress={pressEscape} hitSlop={8} style={styles.close}>
          <Ico name="x" color={colors.muted} size={14} />
        </Pressable>
      </View>
      <Chips value={category} onChange={setCategory} />
      <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
        {lines.map((line) =>
          'header' in line ? (
            <Text key={`h:${line.header}`} accessibilityRole="header" style={styles.header}>
              {line.header}
            </Text>
          ) : (
            <Row
              key={line.row.key}
              row={line.row}
              chosen={line.row.key === chosen}
              onPress={() => (renaming ? undefined : run(line.row.action))}
              renaming={renaming && line.row.workspace?.key === renaming.key ? renaming.text : null}
              onRenameText={(text) => setRenaming((r) => (r ? { ...r, text } : r))}
              onRenameDone={submitted(() => finishRename(true))}
              onRename={line.row.workspace ? () => setRenaming({ key: line.row.workspace!.key, text: line.row.workspace!.name }) : undefined}
              onCloseWorkspace={line.row.workspace?.tabs.length ? () => run({ kind: 'closeWorkspace', tabs: line.row.workspace!.tabs }) : undefined}
            />
          ),
        )}
        {rows.length === 0 ? <Text style={styles.empty}>{t('palette.empty.no_matches')}</Text> : null}
      </ScrollView>
      {keyboard ? (
        <View testID="palette-hints" style={styles.footer}>
          <View style={styles.hints}>
            <Hint keys={[KEYS.up, KEYS.down]} label={t('palette.footer.navigate')} />
            <Hint keys={[KEYS.enter]} label={t(renaming ? 'palette.footer.rename' : 'palette.footer.run')} />
            <Hint keys={[KEYS.left, KEYS.right]} label={t('palette.footer.category')} />
          </View>
          <Hint keys={[KEYS.esc]} label={t(renaming ? 'palette.footer.cancel_rename' : 'palette.footer.close')} />
        </View>
      ) : null}
    </View>
  );
  const slash = relay && shown ? <SlashSource key={keyOf(shown)} relay={relay} session={shown.sessionId} onCommands={setCommands} /> : null;
  if (wide) {
    return (
      <View style={[StyleSheet.absoluteFill, styles.center, { paddingTop: top + 32, paddingBottom: Math.max(bottom, overlap) + 32 }]} pointerEvents="box-none">
        <Scrim testID="palette-scrim" onPress={onClose} />
        {slash}
        <PopIn style={styles.panelPlace}>
          <View testID="palette-panel" style={styles.panel}>
            {content}
          </View>
        </PopIn>
      </View>
    );
  }
  return (
    <PopIn style={[StyleSheet.absoluteFill, styles.sheet, { paddingTop: top }]}>
      {slash}
      <View testID="palette-panel" style={styles.fill}>
        {content}
      </View>
    </PopIn>
  );
}

function Chips({ value, onChange }: { value: PaletteCategory; onChange(value: PaletteCategory): void }) {
  useTheme();
  const t = useT();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.chipsRow} contentContainerStyle={styles.chips}>
      <View accessibilityRole="tablist" accessibilityLabel={t('palette.categories')} style={styles.chipList}>
        {PALETTE_CATEGORIES.map((c) => {
          const active = c.value === value;
          return (
            <Pressable key={c.value} accessibilityRole="tab" accessibilityLabel={c.label} accessibilityState={{ selected: active }} onPress={() => onChange(c.value)} style={[styles.chip, active && styles.chipActive]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1} maxFontSizeMultiplier={growthIn(CHIP - 2, CHIP_TEXT)}>
                {c.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

function Hint({ keys, label }: { keys: readonly string[]; label: string }) {
  useTheme();
  return (
    <View style={styles.hint}>
      {keys.map((k) => (
        <Text key={k} style={styles.kbd}>
          {k}
        </Text>
      ))}
      <Text style={styles.hintText}>{label}</Text>
    </View>
  );
}

interface RowProps {
  row: PaletteRow;
  chosen: boolean;
  onPress(): void;
  renaming: string | null;
  onRenameText(text: string): void;
  onRenameDone(): void;
  onRename?(): void;
  onCloseWorkspace?(): void;
}

function Row({ row, chosen, onPress, renaming, onRenameText, onRenameDone, onRename, onCloseWorkspace }: RowProps) {
  useTheme();
  const t = useT();
  return (
    <Pressable
      testID="palette-row"
      accessibilityRole="button"
      accessibilityLabel={row.title}
      accessibilityHint={[row.meta, row.detail].filter(Boolean).join(' · ') || undefined}
      accessibilityState={{ selected: chosen, ...(row.disabled ? { disabled: true } : {}) }}
      disabled={row.disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, chosen && styles.chosen, pressed && !chosen && styles.pressed, row.disabled && styles.off]}
    >
      {chosen ? <View style={styles.bar} /> : null}
      <View style={styles.iconBox}>
        <Ico name={ICONS[row.icon]} color={chosen || row.current ? colors.accent : colors.muted} size={14} />
      </View>
      {renaming !== null ? (
        <View style={styles.renameField}>
          <TextInput
            value={renaming}
            onChangeText={onRenameText}
            onSubmitEditing={onRenameDone}
            autoFocus
            selectTextOnFocus
            accessibilityLabel={t('native.palette.workspace_name')}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            selectionColor={colors.accent}
            maxFontSizeMultiplier={growthIn(RENAME - 2, type.body)}
            style={styles.renameInput}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={t('palette.row.rename')} onPress={onRenameDone} hitSlop={8} style={styles.enter}>
            <Text style={styles.kbd}>{KEYS.enter}</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={growthIn(ROW, type.body)}>
            {row.title}
          </Text>
          {row.meta ? (
            <Text style={styles.meta} numberOfLines={1}>
              {row.meta}
            </Text>
          ) : null}
          <Text style={styles.detail} numberOfLines={1}>
            {row.detail}
          </Text>
        </>
      )}
      {onRename && renaming === null ? (
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('palette.row.rename')} onPress={onRename} hitSlop={6} style={styles.action}>
            <Ico name="pencil" color={colors.muted} size={13} />
          </Pressable>
          {onCloseWorkspace ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('native.palette.close_workspace')} onPress={onCloseWorkspace} hitSlop={6} style={styles.action}>
              <Ico name="x" color={colors.muted} size={13} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}

const CHIP = 28;
const CHIP_TEXT = 13;
const RENAME = 30;
const ROW = 44;

const styles = themed(() => StyleSheet.create({
  sheet: { backgroundColor: colors.screen },
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  panelPlace: { maxWidth: '100%', maxHeight: '100%' },
  panel: { width: 680, height: 560, maxWidth: '100%', maxHeight: '100%', borderRadius: 16, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.screen, overflow: 'hidden' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: space.section, borderBottomWidth: 1, borderBottomColor: colors.border },
  input: { ...lineText(16), flex: 1 },
  close: { width: touch - 12, height: touch - 12, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  chipsRow: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  chips: { paddingHorizontal: space.section, paddingVertical: 8 },
  chipList: { flexDirection: 'row', gap: 4 },
  chip: { height: CHIP, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999, borderWidth: 1, borderColor: 'transparent' },
  chipActive: { backgroundColor: alpha(colors.accent, 0.14), borderColor: alpha(colors.accent, 0.45) },
  chipText: { color: colors.muted, fontSize: CHIP_TEXT },
  chipTextActive: { color: colors.accent },
  actions: { flexDirection: 'row', gap: 2 },
  action: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  renameField: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: RENAME, maxWidth: 280, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.well },
  renameInput: { ...lineText(type.body), flex: 1 },
  enter: { alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 44, paddingHorizontal: space.section, borderTopWidth: 1, borderTopColor: colors.border },
  hints: { flexDirection: 'row', alignItems: 'center', gap: 16, flexShrink: 1 },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  hintText: { color: colors.muted, fontSize: 12 },
  kbd: { minWidth: 18, paddingHorizontal: 4, paddingVertical: 1, textAlign: 'center', color: colors.muted, fontSize: 11, borderRadius: 4, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.well, overflow: 'hidden' },
  list: { paddingHorizontal: space.gap, paddingBottom: space.gap },
  header: { paddingHorizontal: space.inset, paddingTop: space.inset, paddingBottom: 6, color: colors.muted, fontSize: 12, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, height: ROW, paddingLeft: space.inset, paddingRight: space.gap, borderRadius: 8 },
  chosen: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  off: { opacity: 0.5 },
  bar: { position: 'absolute', left: 0, top: 11, height: 22, width: 3, borderRadius: 2, backgroundColor: colors.accent },
  iconBox: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.well, alignItems: 'center', justifyContent: 'center' },
  title: { flexShrink: 1, maxWidth: '60%', color: colors.fg, fontSize: type.body },
  meta: { flexShrink: 1, maxWidth: 120, color: colors.faint, fontSize: 12 },
  detail: { flex: 1, color: colors.muted, fontSize: 12 },
  empty: { paddingVertical: 32, textAlign: 'center', color: colors.muted, fontSize: 14 },
}));
