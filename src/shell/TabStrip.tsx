import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { ProgressRing, tone } from '../conversation/ui/TodoViews';
import { useBriefs } from '../conversation/ui/todoBriefs';
import { planProgress } from '../conversation/plan';
import { useStyle } from '../theme/appearance';
import { colors, touch, type } from '../theme';
import { alpha } from '../theme/colors';
import { Ico } from '../ui/Lucide';
import { Appear } from '../ui/motion';
import type { SessionMark } from './sidebar';
import { TabMark, TabOrbit } from './StateMark';
import { themed, useTheme } from '../theme/store';

export interface StripTab {
  key: string;
  title: string;
  mark: SessionMark;
}

export interface TabStripProps {
  tabs: StripTab[];
  active: string | null;
  onShow(key: string): void;
  onClose(key: string): void;
  onMenu(key: string): void;
  onNew(): void;
}

export function TabStrip({ tabs, active, onShow, onClose, onMenu, onNew }: TabStripProps) {
  useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const t = useT();
  const { todoTabProgress } = useStyle();
  const briefs = useBriefs();
  const count = tabs.length;
  // A new tab comes in at the end: keep it in view.
  useEffect(() => {
    if (count) scroll.current?.scrollToEnd?.({ animated: true });
  }, [count]);
  return (
    <View testID="tab-strip" style={styles.strip}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={t('workspace.tabs.list')}
        contentContainerStyle={styles.tabs}
        style={styles.scroll}
      >
        {tabs.map((tab) => {
          const shown = tab.key === active;
          return (
            <Appear key={tab.key}>
              <View testID={`tab-body-${tab.key}`} style={[styles.tab, shown ? styles.tabShown : styles.tabRest]}>
                <Pressable
                  testID={`session-tab-${tab.key}`}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.title}
                  accessibilityState={{ selected: shown }}
                  onPress={() => onShow(tab.key)}
                  onLongPress={() => onMenu(tab.key)}
                  style={({ pressed }) => [styles.open, pressed && !shown ? styles.openPressed : null]}
                >
                  <TabMark testID={`tab-mark-${tab.key}`} mark={tab.mark} shown={shown} />
                  <Text style={[styles.title, shown ? styles.titleShown : null]} numberOfLines={1} ellipsizeMode="tail">
                    {tab.title}
                  </Text>
                  {tab.mark === 'working' ? <TabOrbit /> : null}
                  {todoTabProgress && briefs.get(tab.key) ? <TabRing brief={briefs.get(tab.key)!} label={t('session.todo.brief.prefix')} /> : null}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('native.tabs.close_named', { title: tab.title })}
                  onPress={() => onClose(tab.key)}
                  hitSlop={CLOSE_SLOP}
                  style={styles.close}
                >
                  {({ pressed }) => (
                    <View style={[styles.closeMark, pressed && styles.closePressed]}>
                      <Ico name="x" color={pressed ? colors.fg : colors.faint} size={12} />
                    </View>
                  )}
                </Pressable>
              </View>
            </Appear>
          );
        })}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('workspace.tabs.new')}
        accessibilityState={{ selected: active === null }}
        onPress={onNew}
        style={({ pressed }) => [styles.plus, active === null && styles.plusOn, pressed && styles.tabPressed]}
      >
        <Ico name="plus" color={active === null ? colors.petal : colors.muted} size={16} />
      </Pressable>
    </View>
  );
}

/** The plan's progress, amber while a task is blocked, green once all are done. */
function TabRing({ brief, label }: { brief: { done: number; total: number; blocked: number }; label: string }) {
  useTheme();
  const progress = { ...planProgress([]), ...brief };
  return (
    <View accessible accessibilityLabel={`${label} ${brief.done}/${brief.total}`} style={styles.ring}>
      <ProgressRing fraction={brief.total ? brief.done / brief.total : 0} color={tone(progress)} size={14} />
    </View>
  );
}

/** The tab's height and its X's hit: the body's inner height plus this slop above and below reaches the 44 pt touch target. */
const TAB_HEIGHT = 34;
const CLOSE_INNER = TAB_HEIGHT - 2;
const CLOSE_SLOP = { top: (touch - CLOSE_INNER) / 2, bottom: (touch - CLOSE_INNER) / 2, left: 0, right: 0 };

const styles = themed(() => StyleSheet.create({
  ring: { width: 14, height: 14 },
  strip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: touch,
    paddingHorizontal: 6,
    gap: 2,
    backgroundColor: colors.window,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  tabs: { alignItems: 'center', gap: 2 },
  tab: {
    flexDirection: 'row',
    alignItems: 'stretch',
    height: TAB_HEIGHT,
    maxWidth: 200,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
  },
  // The hover fill, worn at rest (the phone has no hover), with a faint hairline over glass.
  tabRest: { backgroundColor: alpha(colors.surfaceHover, 0.6), borderColor: alpha(colors.border, 0.6) },
  // The tab's open action: pl 10, gap 7; it gives way so the title ends in … before the X.
  open: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 9, flexShrink: 1, minWidth: 0 },
  openPressed: { backgroundColor: colors.surfaceHover },
  // The popover layer at 0.92, the hairline, a small shadow.
  tabShown: {
    backgroundColor: colors.popover,
    borderColor: colors.border,
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 1 },
    shadowRadius: 2,
    elevation: 2,
  },
  tabPressed: { backgroundColor: colors.surfaceHover },
  title: { flexShrink: 1, maxWidth: 180, color: colors.muted, fontSize: type.tab },
  titleShown: { color: colors.fg, fontWeight: '500' },
  // The X (18 px box, radius 5) at the body's right edge (pr 4); its hit spans 44 wide.
  close: { width: touch, height: CLOSE_INNER, flexShrink: 0, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 3 },
  closeMark: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 5 },
  closePressed: { backgroundColor: colors.surfaceHover },
  plus: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  plusOn: { backgroundColor: colors.popover },
}));
