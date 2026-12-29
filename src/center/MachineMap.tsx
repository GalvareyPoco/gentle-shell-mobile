import { useCallback, type ReactNode } from 'react';
import { StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { useT } from '../i18n';
import type { MachineView } from '../machines/fleet';
import type { SessionSubagent } from '../relay/protocol';
import { colors, field, lineText, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { Ico } from '../ui/Lucide';
import type { Names } from './live/names';
import type { Message, Tie } from './live/traffic';
import type { Pressed } from './phone/Asks';
import { INSET } from './phone/mapLayout';
import { PhoneMap } from './phone/PhoneMap';
import { useMapLayout } from './phone/useMapLayout';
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
        <PhoneMap layout={layout} asking={asking} chosen={chosen} subagent={subagent} lit={null} now={now} still={still} names={names} seenAt={seenAt} look={look} onChoose={choose} onFold={onFold} onMore={more} onCrew={onSession} onSaid={onSaid} />
      </View>
      {footer}
    </FormScrollView>
  );
}

type SearchProps = Pick<MachineMapProps, 'query' | 'onQuery'>;

export function Search({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.search}>
      <Ico name="search" color={colors.faint} size={14} />
      <TextInput
        value={query}
        onChangeText={onQuery}
        placeholder={t('command_center.find')}
        accessibilityLabel={t('command_center.find')}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        style={styles.searchInput}
      />
    </View>
  );
}

export function NothingFound({ query, onQuery }: SearchProps) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.none}>
      <Text style={styles.quiet}>{t('command_center.find.none', query.trim())}</Text>
      <Button small label={t('command_center.find.clear')} onPress={() => onQuery('')} />
    </View>
  );
}

function sameFields<T extends object>(a: T, b: T): boolean {
  const fields = Object.keys(a) as (keyof T)[];
  return fields.length === Object.keys(b).length && fields.every((name) => a[name] === b[name]);
}

export function sameCard<T extends { session: CenterSession }>({ session, ...rest }: T, { session: next, ...others }: T): boolean {
  return (session === next || sameSession(session, next)) && sameFields(rest, others);
}

function sameSession({ question: _, subagents, todo, ...session }: CenterSession, { question: __, subagents: nextSubagents, todo: nextTodo, ...next }: CenterSession): boolean {
  return sameFields(session, next) && !subagents === !nextSubagents && (todo === nextTodo || (!!todo && !!nextTodo && sameFields(todo, nextTodo)));
}

const styles = themed(() =>
  StyleSheet.create({
    fill: { flex: 1 },
    search: { ...field(), flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch },
    searchInput: { ...lineText(type.body), flex: 1, minHeight: touch },
    none: { alignItems: 'flex-start', gap: space.gap },
    quiet: { color: colors.muted, fontSize: type.tab },
  }),
);
