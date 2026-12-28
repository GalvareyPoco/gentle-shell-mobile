import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT } from '../../i18n';
import type { MachineView } from '../../machines/fleet';
import type { SessionSubagent } from '../../relay/protocol';
import { colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { FormScrollView } from '../../ui/FormScrollView';
import { useKeyboardLift } from '../../ui/keyboard';
import { useLanding } from '../landing';
import { NothingFound, Search } from '../MachineMap';
import { machineBoxes, type CenterSession } from '../rules';
import { Asks, type Pressed } from './Asks';
import { Counts } from './Counts';
import { countGroups, firstLit, type Group } from './groups';
import { layoutMap, PART } from './mapLayout';
import { PhoneMap } from './PhoneMap';

export const COLUMN_MOST = 760;
const SHORT = 560;
const BODY = 14;

export interface PhoneCenterProps {
  machines: readonly MachineView[];
  sessions: readonly CenterSession[];
  asking: readonly CenterSession[];
  several: boolean;
  now: number;
  width: number;
  reduced: boolean;
  query: string;
  onQuery(query: string): void;
  open: ReadonlySet<string>;
  onFold(machineId: string): void;
  chosen: string | null;
  subagent: string | null;
  under: boolean;
  dock: ReactNode;
  footer: ReactNode;
  onChoose(session: CenterSession, from: Pressed, subagent?: SessionSubagent): void;
}

export function PhoneCenter({ machines, sessions, asking, several, now, width, reduced, query, onQuery, open, onFold, chosen, subagent, under, dock, footer, onChoose }: PhoneCenterProps) {
  useTheme();
  const t = useT();
  const { fontScale, height } = useWindowDimensions();
  const { up } = useKeyboardLift();
  const { page, scrolled, goTo, resized, taken, rests } = useLanding(reduced);
  const [lit, setLit] = useState<Group | null>(null);
  const [most, setMost] = useState<ReadonlyMap<string, number>>(new Map());
  const mapTop = useRef(0);
  const viewport = useRef(0);

  const bare = sessions.length === 0;
  const counts = useMemo(() => countGroups(sessions), [sessions]);
  if (lit && counts[lit] === 0) setLit(null);
  const boxes = useMemo(() => machineBoxes(machines, sessions, query, null), [machines, sessions, query]);
  const scale = (fontScale * type.body) / BODY;
  const across = Math.min(width, COLUMN_MOST);
  const layout = useMemo(() => layoutMap({ boxes, open, most, width: across, scale }), [boxes, open, most, across, scale]);

  const drawn = useRef({ layout, lit });
  useLayoutEffect(() => {
    drawn.current = { layout, lit };
  }, [layout, lit]);
  const press = useCallback(
    (group: Group) => {
      const { layout: map, lit: was } = drawn.current;
      setLit(was === group ? null : group);
      const first = was === group ? null : firstLit(group, map.items);
      if (!first) return;
      const top = mapTop.current + first.top;
      const seen = top >= scrolled.current && top + first.height <= scrolled.current + viewport.current;
      if (!seen) goTo(Math.max(0, top - map.boxes[0].head - space.gap));
    },
    [goTo, scrolled],
  );
  const more = useCallback((list: string) => setMost((was) => new Map(was).set(list, (was.get(list) ?? PART) + PART)), []);

  return (
    <View style={styles.fill} accessibilityElementsHidden={under} importantForAccessibility={under ? 'no-hide-descendants' : 'auto'}>
      {bare || (up && height < SHORT) ? null : <Counts {...counts} lit={lit} onPress={press} />}
      <FormScrollView
        testID="center-scroll"
        scrollViewRef={page}
        onLayout={(event) => {
          viewport.current = event.nativeEvent.layout.height;
        }}
        onContentSizeChange={resized}
        onScrollBeginDrag={taken}
        onScrollEndDrag={rests}
        onMomentumScrollEnd={rests}
        style={styles.fill}
        contentContainerStyle={styles.column}
        keyboardShouldPersistTaps="handled"
      >
        {bare ? (
          <View style={styles.inset}>
            <Text accessibilityRole="header" style={styles.question}>
              {t('command_center.question')}
            </Text>
            <Text style={styles.quiet}>{t('workspace.sidebar.no_sessions')}</Text>
          </View>
        ) : null}
        <Asks asking={asking} several={several} now={now} onChoose={onChoose} />
        <View style={styles.inset}>
          <Search query={query} onQuery={onQuery} />
          {boxes.length ? null : <NothingFound query={query} onQuery={onQuery} />}
        </View>
        <View
          onLayout={(event) => {
            mapTop.current = event.nativeEvent.layout.y;
          }}
        >
          <PhoneMap layout={layout} asking={asking} chosen={chosen} subagent={subagent} lit={lit} now={now} onChoose={onChoose} onFold={onFold} onMore={more} />
        </View>
        <View style={styles.inset}>{footer}</View>
      </FormScrollView>
      <View testID="center-dock" pointerEvents={under ? 'none' : 'auto'} style={styles.dock}>
        {dock}
      </View>
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    fill: { flex: 1 },
    column: { gap: space.inset, paddingVertical: space.inset, maxWidth: COLUMN_MOST, width: '100%', alignSelf: 'center' },
    inset: { gap: space.gap, paddingHorizontal: space.section },
    question: { color: colors.fg, fontSize: type.title * 1.25, fontWeight: '600' },
    quiet: { color: colors.muted, fontSize: type.tab },
    dock: { gap: 2, paddingHorizontal: space.inset, paddingTop: space.gutter, paddingBottom: space.gap, maxWidth: COLUMN_MOST, width: '100%', alignSelf: 'center' },
  }),
);
