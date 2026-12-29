import { useCallback, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { MachineView } from '../machines/fleet';
import type { SessionSubagent } from '../relay/protocol';
import { FormScrollView } from '../ui/FormScrollView';
import type { Names } from './live/names';
import type { Message, Tie } from './live/traffic';
import { CenterMap } from './map/CenterMap';
import type { Pressed } from './map/MapCard';
import { INSET } from './map/mapLayout';
import { NothingFound, Search } from './map/Search';
import { useMapLayout } from './map/useMapLayout';
import { columns, type CenterSession } from './rules';
import { useSight } from './sight';

export interface MachineMapProps {
  machines: readonly MachineView[];
  sessions: readonly CenterSession[];
  asking: readonly CenterSession[];
  chosen: string | null;
  subagent: string | null;
  now: number;
  width: number;
  reduced: boolean;
  still: boolean;
  query: string;
  onQuery(query: string): void;
  open: ReadonlySet<string>;
  onFold(machineId: string): void;
  ties: readonly Tie[];
  names: Names;
  over?: ReactNode;
  footer: ReactNode;
  contentStyle: StyleProp<ViewStyle>;
  onChoose(session: CenterSession): void;
  onSubagent(session: CenterSession, subagent: SessionSubagent): void;
  onSession(session: CenterSession): void;
  onSaid(between: Message): void;
}

export function MachineMap({ machines, sessions, asking, chosen, subagent, now, width, reduced, still, query, onQuery, open, onFold, ties, names, over, footer, contentStyle, onChoose, onSubagent, onSession, onSaid }: MachineMapProps) {
  const { seenAt, look, scroll, map } = useSight(reduced);
  const { boxes, layout, more } = useMapLayout({ machines, sessions, query, chosen, open, ties, names, width, across: columns(width - 2 * INSET) });
  const choose = useCallback((session: CenterSession, _: Pressed, one?: SessionSubagent) => (one ? onSubagent(session, one) : onChoose(session)), [onChoose, onSubagent]);
  return (
    <FormScrollView testID="center-scroll" {...scroll} style={styles.fill} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled">
      {over}
      <Search query={query} onQuery={onQuery} />
      {boxes.length ? null : <NothingFound query={query} onQuery={onQuery} />}
      <View {...map}>
        <CenterMap layout={layout} asking={asking} chosen={chosen} subagent={subagent} lit={null} now={now} still={still} names={names} seenAt={seenAt} look={look} onChoose={choose} onFold={onFold} onMore={more} onCrew={onSession} onSaid={onSaid} />
      </View>
      {footer}
    </FormScrollView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
