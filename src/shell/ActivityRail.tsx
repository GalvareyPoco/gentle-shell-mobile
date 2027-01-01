import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, touch } from '../theme';
import { useBarRoom } from '../ui/AboveBar';
import { Ico } from '../ui/Lucide';
import { ROW_GAP } from './Docked';
import type { RailTool } from './rail';
import { themed, useTheme } from '../theme/store';

const FOOTER = new Set(['profiles', 'providers', 'configuration']);

export function ActivityRail({ tools, selected, onPick }: { tools: readonly RailTool[]; selected: string | null; onPick(tool: RailTool): void }) {
  useTheme();
  const t = useT();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row}>
      <View accessibilityRole="tablist" accessibilityLabel={t('native.shell.activity_rail')} style={styles.row}>
        {tools.map((tool, i) => {
          const chosen = tool.id === selected;
          const gap = FOOTER.has(tool.id) && i > 0 && !FOOTER.has(tools[i - 1].id);
          return (
            <View key={tool.id} style={styles.row}>
              {gap ? <View style={styles.rule} /> : null}
              <Pressable accessibilityRole="tab" accessibilityLabel={tool.label} accessibilityState={{ selected: chosen }} onPress={() => onPick(tool)} style={({ pressed }) => [styles.tool, chosen && styles.chosen, pressed && !chosen && styles.pressed]}>
                <Ico name={tool.icon} color={chosen ? colors.accent : colors.muted} size={16} />
              </Pressable>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

export const ACTIVITY_BAR_WIDTH = 42;
const BAR_BUTTON = 34;
const BAR_PAD = 8;
const BAR_SLOP = (touch - BAR_BUTTON) / 2;

export interface ActivityBarProps {
  tools: readonly RailTool[];
  selected: string | null;
  panelShown: boolean;
  onTogglePanel(): void;
  onPick(tool: RailTool): void;
}

export function ActivityBar({ tools, selected, panelShown, onTogglePanel, onPick }: ActivityBarProps) {
  useTheme();
  const t = useT();
  const paddingBottom = BAR_PAD + useBarRoom(ROW_GAP);
  const main = tools.filter((tool) => !FOOTER.has(tool.id));
  const foot = tools.filter((tool) => FOOTER.has(tool.id));
  const button = (tool: RailTool) => {
    const chosen = tool.id === selected;
    return (
      <Pressable
        key={tool.id}
        accessibilityRole="tab"
        accessibilityLabel={tool.label}
        accessibilityState={{ selected: chosen }}
        onPress={() => onPick(tool)}
        hitSlop={BAR_SLOP}
        style={({ pressed }) => [styles.barTool, chosen && styles.chosen, pressed && !chosen && styles.pressed]}
      >
        <Ico name={tool.icon} color={chosen ? colors.accent : colors.muted} size={16} />
      </Pressable>
    );
  };
  return (
    <View testID="activity-rail" style={[styles.bar, { paddingBottom }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={panelShown ? t('workspace.rail.hide_panels') : t('workspace.rail.show_panel')}
        onPress={onTogglePanel}
        hitSlop={BAR_SLOP}
        style={({ pressed }) => [styles.barTool, pressed && styles.pressed]}
      >
        <Ico name={panelShown ? 'panel-right-close' : 'panel-right-open'} color={colors.muted} size={16} />
      </Pressable>
      <View accessibilityRole="tablist" accessibilityLabel={t('native.shell.activity_rail')} style={styles.barTabs}>
        <ScrollView showsVerticalScrollIndicator={false} style={styles.barScroll} contentContainerStyle={styles.barColumn}>
          {main.map(button)}
        </ScrollView>
        {foot.length ? <View style={styles.barFoot}>{foot.map(button)}</View> : null}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  scroll: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 4, paddingVertical: 4 },
  tool: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row },
  chosen: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  rule: { width: 1, height: 22, marginHorizontal: 4, backgroundColor: colors.border },
  bar: {
    width: ACTIVITY_BAR_WIDTH,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 4,
    paddingTop: BAR_PAD,
    borderRadius: radius.panel,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.panelEdge,
    overflow: 'hidden',
  },
  barTabs: { flex: 1, alignSelf: 'stretch' },
  barScroll: { flex: 1 },
  barColumn: { alignItems: 'center', gap: 4 },
  barTool: { width: BAR_BUTTON, height: BAR_BUTTON, alignItems: 'center', justifyContent: 'center', borderRadius: radius.small },
  barFoot: { alignItems: 'center', gap: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.border },
}));
