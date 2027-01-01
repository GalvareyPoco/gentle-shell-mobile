import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type GestureResponderHandlers } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { useT, type Translate } from '../i18n';
import { MusicButton, type MusicHost } from '../music';
import { alpha, colors, growthIn, touch, type } from '../theme';
import { Ico, type IcoName } from '../ui/Lucide';
import { workColor } from '../ui/states';
import { themed, useTheme } from '../theme/store';
import { CENTER_BUTTON_WIDTH, CenterButton, type CenterButtonProps } from './CenterButton';

export interface TopBarProps {
  top: number;
  center: Omit<CenterButtonProps, 'thin'>;
  musicMachine?: string | null;
  swipeHandlers?: GestureResponderHandlers;
  name: string | null;
  elsewhere: 'needs' | 'working' | null;
  unread: number;
  pages?: number;
  onPages?(): void;
  music?: MusicHost | null;
  files: boolean;
  menuOpen?: boolean;
  filesShown?: boolean;
  onChip(): void;
  onFiles(): void;
  onNotices(): void;
  onPalette(): void;
  onMenu(): void;
  onNew?: (() => void) | null;
  docked?: boolean;
  host?: { tip: string } | null;
  onHost?(): void;
  onLayout?: (() => void) | null;
  terminal?: { open: boolean } | null;
  onTerminal?(): void;
}

const THIN = 36;
const THIN_SLOP = (touch - THIN) / 2;
const CHIP = 28;
const HOST = 20;
const BADGE = 13;
const BADGE_TEXT = 9;
const BUTTON = touch - 4;
const BAR_END = 4;
const CHIP_SLOP = { top: 8, bottom: 8, left: 0, right: 8 };
const CHIP_ICON = 12;
const CHIP_DOT = 6;
const CHIP_PAD = { left: 7, right: 6, gap: 7 };
const NAME_LEAST = 3.9;

const nameGrows = () => growthIn(CHIP - 2, type.tab);

function chipShows(room: number, fontScale: number, dot: boolean) {
  const least = NAME_LEAST * type.tab * Math.min(nameGrows(), Math.max(1, fontScale));
  const icon = CHIP_ICON + CHIP_PAD.gap;
  const beside = room - CHIP_PAD.left - CHIP_PAD.right - 2 - (dot ? CHIP_DOT + CHIP_PAD.gap : 0);
  return { dot: dot && beside >= least, chevron: beside - icon >= least, folder: beside - 2 * icon >= least };
}

function chipLabel(t: Translate, name: string | null, elsewhere: TopBarProps['elsewhere']): string {
  if (!name) return t('workspace.chip.empty');
  if (elsewhere === 'needs') return t('workspace.chip.needs_you');
  if (elsewhere === 'working') return t('workspace.chip.working');
  return t('workspace.chip.switch');
}

export function TopBar({
  top,
  center,
  swipeHandlers,
  musicMachine,
  name,
  elsewhere,
  unread,
  pages = 0,
  onPages,
  music,
  files,
  menuOpen,
  filesShown,
  onChip,
  onFiles,
  onNotices,
  onPalette,
  onMenu,
  onNew,
  docked = false,
  host,
  onHost,
  onLayout,
  terminal,
  onTerminal,
}: TopBarProps) {
  useTheme();
  const t = useT();
  const { width, fontScale } = useWindowDimensions();
  const [musicWidth, setMusicWidth] = useState(0);
  const buttons = [files, onPages && pages > 0, onNew, true, true, true].filter(Boolean).length;
  const chipRoom = docked ? Infinity : width - CENTER_BUTTON_WIDTH - BAR_END - (music ? musicWidth : 0) - buttons * BUTTON;
  const chip = chipShows(chipRoom, fontScale, elsewhere !== null);
  const slop = docked ? THIN_SLOP : undefined;
  const button = ({ pressed }: { pressed: boolean }) => [styles.button, docked && styles.thinButton, pressed && styles.buttonPressed];
  const filesButton = files ? <TitleButton icon="panel-right" label={filesShown ? t('workspace.sidebar.files_hide') : t('workspace.sidebar.files_show')} onPress={onFiles} thin={docked} /> : null;
  const pagesButton =
    onPages && (docked || pages > 0) ? (
      <Pressable testID="pages-tray" accessibilityRole="button" accessibilityLabel={t('workspace.browser.pages_opened')} onPress={onPages} hitSlop={slop} style={button}>
        <Ico name="globe" color={colors.fg} size={16} />
        {pages > 0 ? (
          <View style={[styles.badge, docked && styles.thinBadge]}>
            <Text style={styles.badgeText} maxFontSizeMultiplier={growthIn(BADGE, BADGE_TEXT)}>{pages > 99 ? '99+' : String(pages)}</Text>
          </View>
        ) : null}
      </Pressable>
    ) : null;
  const musicButton = music ? (
    <View testID="music-slot" onLayout={(event) => setMusicWidth(event.nativeEvent.layout.width)}>
      <MusicButton client={music} top={top} machine={musicMachine ?? undefined} />
    </View>
  ) : null;
  const hostBadge =
    docked && host && onHost ? (
      <Pressable accessibilityRole="button" accessibilityLabel={t('workspace.remote.host_chip')} accessibilityHint={host.tip} onPress={onHost} hitSlop={THIN_SLOP} style={({ pressed }) => [styles.hostChip, pressed && styles.chipPressed]}>
        <Text style={styles.hostText} maxFontSizeMultiplier={growthIn(HOST - 2, type.meta)}>{t('workspace.remote.host_chip')}</Text>
      </Pressable>
    ) : null;
  const layoutButton =
    docked && onLayout ? (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel={t('native.layout.label')} onPress={onLayout} hitSlop={THIN_SLOP} style={button}>
          <LayoutGlyph color={colors.muted} />
        </Pressable>
        <View style={styles.rule} />
      </>
    ) : null;
  const terminalButton =
    docked && terminal && onTerminal ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workspace.floating_terminal.open')}
        accessibilityState={{ selected: terminal.open }}
        onPress={onTerminal}
        hitSlop={THIN_SLOP}
        style={button}
      >
        <Ico name="square-terminal" color={terminal.open ? colors.accent : colors.muted} size={16} />
      </Pressable>
    ) : null;
  return (
    <View testID="title-bar" {...swipeHandlers} style={[styles.bar, docked && styles.thin, { paddingTop: top }]}>
      <CenterButton {...center} thin={docked} />
      <Pressable
        testID="workspace-chip"
        accessibilityRole="button"
        accessibilityLabel={chipLabel(t, name, elsewhere)}
        accessibilityState={menuOpen === undefined ? undefined : { expanded: menuOpen }}
        onPress={onChip}
        hitSlop={CHIP_SLOP}
        style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
      >
        {chip.folder ? <Ico name="folder" color={colors.muted} size={CHIP_ICON} /> : null}
        <Text style={styles.chipText} numberOfLines={1} maxFontSizeMultiplier={nameGrows()}>
          {name ?? t('workspace.chip.empty')}
        </Text>
        {elsewhere && chip.dot ? <View testID="chip-elsewhere" style={[styles.dot, { backgroundColor: workColor(elsewhere) }]} /> : null}
        {chip.chevron ? <Ico name="chevron-down" color={colors.faint} size={CHIP_ICON} /> : null}
      </Pressable>
      <View style={styles.spacer} />
      {hostBadge}
      {layoutButton}
      {docked ? null : filesButton}
      {docked ? musicButton : pagesButton}
      {docked ? pagesButton : musicButton}
      {onNew ? <TitleButton icon="plus" label={t('workspace.tabs.new')} onPress={onNew} thin={docked} /> : null}
      <Pressable
        testID="notices-bell"
        accessibilityRole="button"
        accessibilityLabel={unread > 0 ? t('native.notices.bell_unread', { n: unread }) : t('notices.title')}
        onPress={onNotices}
        hitSlop={slop}
        style={button}
      >
        <Ico name="bell" color={unread > 0 ? colors.fg : colors.muted} size={16} />
        {unread > 0 ? (
          <View style={[styles.badge, docked && styles.thinBadge]}>
            <Text style={styles.badgeText} maxFontSizeMultiplier={growthIn(BADGE, BADGE_TEXT)}>{unread > 99 ? '99+' : String(unread)}</Text>
          </View>
        ) : null}
      </Pressable>
      {terminalButton}
      <TitleButton icon="search" label={t('native.shell.search')} onPress={onPalette} thin={docked} />
      <TitleButton icon="ellipsis" label={t('native.shell.menu')} onPress={onMenu} thin={docked} />
      {docked ? filesButton : null}
    </View>
  );
}

function LayoutGlyph({ color }: { color: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Rect x={3} y={3} width={7} height={9} rx={1} />
      <Rect x={14} y={3} width={7} height={5} rx={1} />
      <Rect x={14} y={12} width={7} height={9} rx={1} />
      <Rect x={3} y={16} width={7} height={5} rx={1} />
    </Svg>
  );
}

function TitleButton({ icon, label, onPress, thin = false }: { icon: IcoName; label: string; onPress(): void; thin?: boolean }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={thin ? THIN_SLOP : undefined}
      style={({ pressed }) => [styles.button, thin && styles.thinButton, pressed && styles.buttonPressed]}
    >
      <Ico name={icon} color={colors.muted} size={16} />
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingRight: BAR_END, backgroundColor: colors.window, minHeight: touch },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: CHIP_PAD.gap,
    height: CHIP,
    maxWidth: 220,
    flexShrink: 1,
    paddingLeft: CHIP_PAD.left,
    paddingRight: CHIP_PAD.right,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: alpha(colors.popover, 0.8),
  },
  chipPressed: { backgroundColor: colors.surfaceHover },
  chipText: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
  dot: { width: CHIP_DOT, height: CHIP_DOT, borderRadius: CHIP_DOT / 2 },
  spacer: { flex: 1 },
  button: { width: BUTTON, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  thin: { minHeight: THIN, paddingRight: 8 },
  thinButton: { width: THIN, height: THIN },
  thinBadge: { top: 4, right: 3 },
  buttonPressed: { backgroundColor: colors.surfaceHover },
  badge: {
    position: 'absolute',
    top: 8,
    right: 6,
    height: BADGE,
    minWidth: BADGE,
    paddingHorizontal: 3,
    borderRadius: 7,
    backgroundColor: colors.petal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.well, fontSize: BADGE_TEXT, fontWeight: '700', lineHeight: 11 },
  hostChip: { height: HOST, paddingHorizontal: 8, marginRight: 4, borderRadius: 999, justifyContent: 'center', backgroundColor: alpha(colors.info, 0.14), borderWidth: 1, borderColor: alpha(colors.info, 0.35) },
  hostText: { color: colors.info, fontSize: type.meta, fontWeight: '600' },
  rule: { width: 1, height: 14, marginHorizontal: 4, backgroundColor: colors.border },
}));
