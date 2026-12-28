import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { useT } from '../i18n';
import { colors, radius, space, touch, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import { FormScrollView } from '../ui/FormScrollView';
import { useCompactList } from './compact';
import { ORCHESTRATOR } from './document';
import { libraryRows, type Folds, type GroupRow, type NamedRouting, type Routing } from './library';
import { groupTitle, ListHeading, ProfileSearch, Tag } from './listParts';

export interface ProfileMark {
  text: string;
  color: string;
}

export interface ProfileListProps {
  profiles: readonly NamedRouting[];
  used: readonly string[];
  marks(name: string): ProfileMark[];
  selected: string | null;
  query: string;
  onQuery(query: string): void;
  folds: Folds;
  onFold(word: string | null, folded: boolean): void;
  onPick(name: string): void;
  startAt: number;
  onScrolled(offset: number): void;
  actions: ReactNode;
  notes?: ReactNode;
}

function modelLine(routing: Routing, effort: boolean): string {
  const main = Object.prototype.hasOwnProperty.call(routing, ORCHESTRATOR) ? routing[ORCHESTRATOR] : null;
  if (!main?.model) return '';
  const name = main.model.slice(main.model.indexOf('/') + 1);
  return effort && main.thinking ? `${name} · ${main.thinking}` : name;
}

export function ProfileList({ profiles, used, marks, selected, query, onQuery, folds, onFold, onPick, startAt, onScrolled, actions, notes }: ProfileListProps) {
  useTheme();
  const t = useT();
  const [compact, setCompact] = useCompactList();
  const [start] = useState({ x: 0, y: startAt });
  const scrolled = (event: NativeSyntheticEvent<NativeScrollEvent>) => onScrolled(event.nativeEvent.contentOffset.y);
  const rows = libraryRows(profiles, query, used, folds);
  const matches = rows.filter((row) => row.kind === 'profile').length;
  return (
    <FormScrollView
      style={styles.fill}
      contentContainerStyle={styles.body}
      contentOffset={start}
      onScrollEndDrag={scrolled}
      onMomentumScrollEnd={scrolled}
      keyboardShouldPersistTaps="handled"
    >
      {notes}
      <View style={styles.actions}>{actions}</View>
      <View style={styles.find}>
        <View style={styles.search}>
          <ProfileSearch label={t('profiles.list.search')} value={query} onChange={onQuery} />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(compact ? 'profiles.list.comfortable' : 'profiles.list.compact')}
          onPress={() => setCompact(!compact)}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
        >
          <View style={compact ? styles.lines : styles.blocks}>
            {(compact ? [0, 1, 2] : [0, 1]).map((line) => (
              <View key={line} style={compact ? styles.line : styles.block} />
            ))}
          </View>
        </Pressable>
      </View>
      {query.trim() && matches ? (
        <Text accessibilityLiveRegion="polite" style={styles.count}>
          {t('profiles.list.matches', { n: matches, total: profiles.length })}
        </Text>
      ) : null}
      {!matches && query.trim() ? (
        <View style={styles.none}>
          <Text style={styles.count}>{t('profiles.list.no_match')}</Text>
          <Button small label={t('profiles.list.show_all', { n: profiles.length })} onPress={() => onQuery('')} />
        </View>
      ) : null}
      <View>
        {rows.map((row) => {
          if (row.kind === 'in-use') return <ListHeading key="in use" title={t('profiles.list.in_use')} />;
          if (row.kind === 'group') return <Group key={`group ${row.word ?? ''}`} group={row} onFold={onFold} />;
          const [name, routing] = profiles[row.index];
          return <Row key={`profile ${name}`} name={name} model={modelLine(routing, !compact)} marks={marks(name)} compact={compact} selected={name === selected} onPress={() => onPick(name)} />;
        })}
      </View>
    </FormScrollView>
  );
}

function Group({ group, onFold }: { group: GroupRow; onFold(word: string | null, folded: boolean): void }) {
  useTheme();
  const t = useT();
  const title = groupTitle(group, t);
  if (!group.folds) return <ListHeading title={title} count={group.count} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${group.count}`}
      accessibilityState={{ expanded: group.open }}
      onPress={() => onFold(group.word, group.open)}
      style={({ pressed }) => [styles.group, pressed && styles.pressed]}
    >
      <Text style={styles.groupText}>
        {title} {group.count}
      </Text>
      <Glyph name={group.open ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={14} />
    </Pressable>
  );
}

function Row({ name, model, marks, compact, selected, onPress }: { name: string; model: string; marks: readonly ProfileMark[]; compact: boolean; selected: boolean; onPress(): void }) {
  useTheme();
  const tags = marks.map((mark) => <Tag key={mark.text} text={mark.text} color={mark.color} />);
  const detail = model ? (
    <Text numberOfLines={1} style={styles.model}>
      {model}
    </Text>
  ) : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[name, ...marks.map((mark) => mark.text)].join(', ')}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, compact && styles.compact, selected && styles.selected, pressed && styles.pressed]}
    >
      <Text numberOfLines={compact ? 1 : 2} style={[styles.name, compact && styles.compactName, selected && styles.selectedName]}>
        {name}
      </Text>
      {compact ? (
        tags.length ? tags : detail
      ) : tags.length || detail ? (
        <View style={styles.detail}>
          {tags}
          {detail}
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  body: { padding: space.section, gap: space.inset },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.inset },
  find: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  search: { flex: 1, minWidth: 0 },
  toggle: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row },
  lines: { gap: 3 },
  line: { width: 16, height: 2, borderRadius: 1, backgroundColor: colors.accent },
  blocks: { gap: 3 },
  block: { width: 16, height: 6, borderRadius: 2, borderWidth: 1.5, borderColor: colors.muted },
  count: { color: colors.muted, fontSize: type.tab },
  none: { alignItems: 'center', gap: space.inset, paddingVertical: space.section },
  group: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: touch, paddingHorizontal: space.inset, borderRadius: radius.row },
  groupText: { flex: 1, color: colors.muted, fontSize: type.tab, fontWeight: '600' },
  row: { justifyContent: 'center', gap: 4, minHeight: 56, paddingHorizontal: space.inset, paddingVertical: space.gutter, borderRadius: radius.row },
  compact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: space.gap, minHeight: touch },
  selected: { backgroundColor: colors.raised },
  pressed: { backgroundColor: colors.surfaceHover },
  name: { color: colors.fg, fontSize: type.body },
  compactName: { flex: 1, minWidth: 0 },
  selectedName: { fontWeight: '600' },
  detail: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gutter },
  model: { flexShrink: 1, color: colors.muted, fontSize: type.tab, fontFamily: type.monoFamily },
}));
