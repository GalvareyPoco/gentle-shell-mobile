import { Pressable, StyleSheet, Text, View, type GestureResponderHandlers } from 'react-native';
import Svg, { Rect } from 'react-native-svg';

import { useT, type Translate } from '../i18n';
import { MusicButton, type MusicHost } from '../music';
import { alpha, colors, touch, type } from '../theme';
import { Ico, type IcoName } from '../ui/Lucide';
import { themed, useTheme } from '../theme/store';

export interface TopBarProps {
  top: number;
  /** The machine the player's music plays on (its name), shown in the player. */
  musicMachine?: string | null;
  /** A sideways swipe on the bar opens a drawer (Shell). */
  swipeHandlers?: GestureResponderHandlers;
  /** The shown session's folder; none on the new tab. */
  name: string | null;
  /** Agents in other folders: amber when one needs you, the accent while one works. */
  elsewhere: 'needs' | 'working' | null;
  unread: number;
  /** The browser's pages (the tray's count); the tray's button shows while there are any. */
  pages?: number;
  onPages?(): void;
  /** The shown machine's connection while it is connected, for the music player; none hides its button. */
  music?: MusicHost | null;
  /** The shown session has a folder the Files sidebar can show. */
  files: boolean;
  /** On a wide window the chip opens the workspace menu: whether it is open (undefined on a phone, where it opens the drawer). */
  menuOpen?: boolean;
  /** On a wide window the right sidebar docks and the Files button shows or hides it: whether it is shown. */
  filesShown?: boolean;
  onChip(): void;
  onFiles(): void;
  onNotices(): void;
  onPalette(): void;
  onMenu(): void;
  /** The wide window's thin title bar, in the desktop's order; a phone's bar otherwise. */
  docked?: boolean;
  /** Docked: the Host badge while the shown machine is the host (its tip: where remote machines reach it); none hides it. */
  host?: { tip: string } | null;
  onHost?(): void;
  /** Docked, with a tab shown: the layout menu's button; none hides it. */
  onLayout?: (() => void) | null;
  /** Docked: the floating terminal's button (open: one is open, shown or minimised); none hides it. */
  terminal?: { open: boolean } | null;
  onTerminal?(): void;
}

const THIN = 36;
const THIN_SLOP = (touch - THIN) / 2;

function chipLabel(t: Translate, name: string | null, elsewhere: TopBarProps['elsewhere']): string {
  if (!name) return t('workspace.chip.empty');
  if (elsewhere === 'needs') return t('workspace.chip.needs_you');
  if (elsewhere === 'working') return t('workspace.chip.working');
  return t('workspace.chip.switch');
}

export function TopBar({
  top,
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
  docked = false,
  host,
  onHost,
  onLayout,
  terminal,
  onTerminal,
}: TopBarProps) {
  useTheme();
  const t = useT();
  const slop = docked ? THIN_SLOP : undefined;
  const button = ({ pressed }: { pressed: boolean }) => [styles.button, docked && styles.thinButton, pressed && styles.buttonPressed];
  const filesButton = files ? <TitleButton icon="panel-right" label={filesShown ? t('workspace.sidebar.files_hide') : t('workspace.sidebar.files_show')} onPress={onFiles} thin={docked} /> : null;
  const pagesButton =
    onPages && (docked || pages > 0) ? (
      <Pressable testID="pages-tray" accessibilityRole="button" accessibilityLabel={t('workspace.browser.pages_opened')} onPress={onPages} hitSlop={slop} style={button}>
        <Ico name="globe" color={colors.fg} size={16} />
        {pages > 0 ? (
          <View style={[styles.badge, docked && styles.thinBadge]}>
            <Text style={styles.badgeText}>{pages > 99 ? '99+' : String(pages)}</Text>
          </View>
        ) : null}
      </Pressable>
    ) : null;
  const musicButton = music ? <MusicButton client={music} top={top} machine={musicMachine ?? undefined} /> : null;
  const hostBadge =
    docked && host && onHost ? (
      <Pressable accessibilityRole="button" accessibilityLabel={t('workspace.remote.host_chip')} accessibilityHint={host.tip} onPress={onHost} hitSlop={THIN_SLOP} style={({ pressed }) => [styles.hostChip, pressed && styles.chipPressed]}>
        <Text style={styles.hostText}>{t('workspace.remote.host_chip')}</Text>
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
      <Pressable
        testID="workspace-chip"
        accessibilityRole="button"
        accessibilityLabel={chipLabel(t, name, elsewhere)}
        accessibilityState={menuOpen === undefined ? undefined : { expanded: menuOpen }}
        onPress={onChip}
        hitSlop={8}
        style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
      >
        <Ico name="folder" color={colors.muted} size={12} />
        <Text style={styles.chipText} numberOfLines={1}>
          {name ?? t('workspace.chip.empty')}
        </Text>
        {elsewhere ? <View style={[styles.dot, { backgroundColor: elsewhere === 'needs' ? colors.warning : colors.accent }]} /> : null}
        <Ico name="chevron-down" color={colors.faint} size={12} />
      </Pressable>
      <View style={styles.spacer} />
      {hostBadge}
      {layoutButton}
      {docked ? null : filesButton}
      {docked ? musicButton : pagesButton}
      {docked ? pagesButton : musicButton}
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
            <Text style={styles.badgeText}>{unread > 99 ? '99+' : String(unread)}</Text>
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
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: 8, paddingRight: 4, backgroundColor: colors.window, minHeight: touch },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 28,
    maxWidth: 220,
    paddingLeft: 7,
    paddingRight: 6,
    borderRadius: 8,
    borderWidth: 1,
    // The hairline at 0.6 over the popover layer.
    borderColor: colors.border,
    backgroundColor: alpha(colors.popover, 0.8),
  },
  chipPressed: { backgroundColor: colors.surfaceHover },
  chipText: { flexShrink: 1, color: colors.fg, fontSize: type.tab, fontWeight: '500' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  spacer: { flex: 1 },
  button: { width: touch - 4, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  thin: { minHeight: THIN, paddingRight: 8 },
  thinButton: { width: THIN, height: THIN },
  thinBadge: { top: 4, right: 3 },
  buttonPressed: { backgroundColor: colors.surfaceHover },
  // 13 px petal pill, 9 px bold, top right.
  badge: {
    position: 'absolute',
    top: 8,
    right: 6,
    height: 13,
    minWidth: 13,
    paddingHorizontal: 3,
    borderRadius: 7,
    backgroundColor: colors.petal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.well, fontSize: 9, fontWeight: '700', lineHeight: 11 },
  // In the info color: a small pill, its text in the color over a tint of it.
  hostChip: { height: 20, paddingHorizontal: 8, marginRight: 4, borderRadius: 999, justifyContent: 'center', backgroundColor: alpha(colors.info, 0.14), borderWidth: 1, borderColor: alpha(colors.info, 0.35) },
  hostText: { color: colors.info, fontSize: type.meta, fontWeight: '600' },
  rule: { width: 1, height: 14, marginHorizontal: 4, backgroundColor: colors.border },
}));
