import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useT } from '../../i18n';
import type { MachineView } from '../../machines/fleet';
import type { SessionSubagent } from '../../relay/protocol';
import { colors, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { FormScrollView } from '../../ui/FormScrollView';
import { useKeyboardLift } from '../../ui/keyboard';
import type { Names } from '../live/names';
import type { Message, Tie } from '../live/traffic';
import { CenterMap } from '../map/CenterMap';
import { countGroups, firstLit, type Group } from '../map/groups';
import type { Pressed } from '../map/MapCard';
import { NothingFound, Search } from '../map/Search';
import { useMapLayout } from '../map/useMapLayout';
import type { CenterSession } from '../rules';
import { useSight } from '../sight';
import { Asks } from './Asks';
import { Counts } from './Counts';

export const COLUMN_MOST = 760;
const SHORT = 560;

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
  still: boolean;
  ties: readonly Tie[];
  names: Names;
  dock: ReactNode;
  footer: ReactNode;
  onChoose(session: CenterSession, from: Pressed, subagent?: SessionSubagent): void;
  onSaid(between: Message): void;
}

export function PhoneCenter({ machines, sessions, asking, several, now, width, reduced, query, onQuery, open, onFold, chosen, subagent, under, still, ties, names, dock, footer, onChoose, onSaid }: PhoneCenterProps) {
  useTheme();
  const t = useT();
  const { height } = useWindowDimensions();
  const { up } = useKeyboardLift();
  const { seenAt, look, show, scroll, map: placed } = useSight(reduced);
  const [lit, setLit] = useState<Group | null>(null);

  const bare = sessions.length === 0;
  const counts = useMemo(() => countGroups(sessions), [sessions]);
  if (lit && counts[lit] === 0) setLit(null);
  const { boxes, layout, more } = useMapLayout({ machines, sessions, query, chosen: null, open, ties, names, width: Math.min(width, COLUMN_MOST) });

  const drawn = useRef({ layout, lit });
  useLayoutEffect(() => {
    drawn.current = { layout, lit };
  }, [layout, lit]);
  const press = useCallback(
    (group: Group) => {
      const { layout: map, lit: was } = drawn.current;
      setLit(was === group ? null : group);
      const first = was === group ? null : firstLit(group, map.items);
      if (first) show(first, map.boxes[0].head + space.gap);
    },
    [show],
  );

  return (
    <View style={styles.fill} accessibilityElementsHidden={under} importantForAccessibility={under ? 'no-hide-descendants' : 'auto'}>
      {bare || (up && height < SHORT) ? null : <Counts {...counts} lit={lit} onPress={press} />}
      <FormScrollView
        testID="center-scroll"
        {...scroll}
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
        <View {...placed}>
          <CenterMap layout={layout} asking={asking} chosen={chosen} subagent={subagent} lit={lit} now={now} still={still} names={names} seenAt={seenAt} look={look} onChoose={onChoose} onFold={onFold} onMore={more} onCrew={onChoose} onSaid={onSaid} />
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
