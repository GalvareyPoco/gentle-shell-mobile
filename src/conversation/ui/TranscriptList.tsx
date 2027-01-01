import { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { type FlatList, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { FlatList as GestureFlatList, GestureHandlerRootView } from 'react-native-gesture-handler';

import { useT } from '../../i18n';
import { colors, motion, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { GradientFill } from '../../ui/GradientFill';
import { Appear } from '../../ui/motion';
import { Reading, ReadingRoom } from '../../ui/Reading';
import { stateTitle } from '../../ui/states';
import { useDragging } from '../../genui/ui/drag';
import type { HistoryView } from '../session';
import type { Item } from '../types';
import { useStyle } from '../../theme/appearance';
import { bornClock, ThinkingContext, TurnContext, useExpandedStore, useThoughtTimes } from './hooks';
import { layoutRows, RowKeeper, ROW_GAP, type DisplayRow } from './layout';
import { Row } from './Rows';
import { WorkingIndicator } from './WorkingIndicator';
import { themed, useTheme } from '../../theme/store';

export const STICK_PX = 48;

const JUMP_SIZE = 32;
const JUMP_BOTTOM = 12;
const END_ROOM = JUMP_BOTTOM + JUMP_SIZE;

const KEEP_PLACE = { minIndexForVisible: 0 } as const;

function idleTail(items: readonly Item[]): boolean {
  const last = items[items.length - 1];
  if (!last) return true;
  if (last.kind === 'assistant') return !last.streaming;
  if (last.kind === 'tool' || last.kind === 'shell') return last.status !== 'running';
  return true;
}


function EndFade() {
  return (
    <View testID="transcript-fade" pointerEvents="none" style={styles.fade}>
      <GradientFill from={{ color: colors.panel, opacity: 0 }} to={{ color: colors.panel }} />
    </View>
  );
}

export function TranscriptList({
  items,
  working = false,
  empty,
  history,
  onOlder,
  onRetryHistory,
}: {
  items: readonly Item[];
  working?: boolean;
  empty?: string;
  history?: HistoryView;
  onOlder?: () => void;
  onRetryHistory?: () => void;
}) {
  const { glass } = useTheme();
  const holding = useDragging();
  const t = useT();
  const list = useRef<FlatList<DisplayRow>>(null);
  const [away, setAway] = useState(false);
  const following = useRef(true);
  const dragging = useRef(false);
  const offset = useRef(0);
  const coasting = useRef(false);
  const [born] = useState(() => bornClock(motion.appearWindow));
  const expanded = useExpandedStore();
  const { startedAt, waits } = useContext(TurnContext);
  const word = waits ? stateTitle(t, 'needs') : t('session.view.working');
  const thinking = !useStyle().hideThinking;
  const [keeper] = useState(() => new RowKeeper());
  useThoughtTimes(items);
  const data = useMemo(
    () => keeper.keep(layoutRows(items, expanded.has, thinking, working, word)).reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fold store is the same object; its version says a fold flipped, and `t` that the live title's language changed
    [keeper, items, expanded, expanded.version, thinking, working, word, t],
  );

  const follow = useCallback((y: number) => {
    offset.current = y;
    const atEnd = y <= STICK_PX;
    following.current = atEnd;
    setAway((was) => (was === !atEnd ? was : !atEnd));
  }, []);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => follow(event.nativeEvent.contentOffset.y), [follow]);
  const onBeginDrag = useCallback(() => {
    dragging.current = true;
    coasting.current = false;
  }, []);
  const onEndDrag = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      dragging.current = false;
      follow(event.nativeEvent.contentOffset.y);
    },
    [follow],
  );
  const onMomentumBegin = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    offset.current = y;
    coasting.current = y > 0;
  }, []);
  const onMomentumEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      coasting.current = false;
      follow(event.nativeEvent.contentOffset.y);
    },
    [follow],
  );
  const stick = useCallback(() => {
    if (!following.current || dragging.current || coasting.current || offset.current <= 0) return;
    list.current?.scrollToOffset({ offset: 0, animated: false });
    offset.current = 0;
  }, []);

  const jump = useCallback(() => {
    following.current = true;
    coasting.current = false;
    list.current?.scrollToOffset({ offset: 0, animated: true });
    setAway(false);
  }, []);

  const renderItem = useCallback(({ item }: { item: DisplayRow }) => <Row row={item} animate={born(item.key)} />, [born]);
  const live = data.some((row) => row.kind === 'run' && row.title !== null);
  const tail = working && !live && idleTail(items) ? (
    <View style={styles.tail}>
      <Reading>
        <WorkingIndicator label={word} since={startedAt} />
      </Reading>
    </View>
  ) : null;

  const top =
    history?.status === 'loading' ? (
      <Text style={styles.history}>{t('session.history.loading')}</Text>
    ) : history?.status === 'retry' ? (
      <Pressable accessibilityRole="button" onPress={onRetryHistory} style={({ pressed }) => [pressed && { opacity: 0.6 }]}>
        <Text style={styles.history}>{t('native.conversation.history_retry')}</Text>
      </Pressable>
    ) : null;

  return (
    <GestureHandlerRootView style={styles.wrap}>
      <ThinkingContext.Provider value={thinking}>
      <ReadingRoom>
      <GestureFlatList
        ref={list}
        testID="transcript"
        accessibilityLabel={t('native.conversation.transcript')}
        inverted
        data={data}
        keyExtractor={keyOf}
        renderItem={renderItem}
        onScroll={onScroll}
        scrollEnabled={!holding}
        onScrollBeginDrag={onBeginDrag}
        onScrollEndDrag={onEndDrag}
        onMomentumScrollBegin={onMomentumBegin}
        onMomentumScrollEnd={onMomentumEnd}
        onContentSizeChange={stick}
        onLayout={stick}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        maintainVisibleContentPosition={away ? KEEP_PLACE : undefined}
        contentContainerStyle={styles.content}
        initialNumToRender={10}
        maxToRenderPerBatch={4}
        updateCellsBatchingPeriod={40}
        windowSize={7}
        ListHeaderComponent={tail ?? undefined}
        ListFooterComponent={top ?? undefined}
        onEndReached={history?.older ? onOlder : undefined}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={empty && !tail ? <Text style={styles.empty}>{empty}</Text> : undefined}
      />
      </ReadingRoom>
      </ThinkingContext.Provider>
      {glass ? null : <EndFade />}
      {away ? (
        <View testID="jump-latest-place" style={styles.jumpWrap} pointerEvents="box-none">
          <Appear>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('native.conversation.jump_latest')}
              onPress={jump}
              hitSlop={6}
              style={({ pressed }) => [styles.jump, pressed && { backgroundColor: colors.surfaceHover }]}
            >
              {({ pressed }) => <Glyph name="arrow-down" color={pressed ? colors.fg : colors.muted} size={14} />}
            </Pressable>
          </Appear>
        </View>
      ) : null}
    </GestureHandlerRootView>
  );
}

const keyOf = (row: DisplayRow) => row.key;

const styles = themed(() => StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingTop: END_ROOM },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: END_ROOM },
  tail: { paddingHorizontal: 12, paddingTop: ROW_GAP },
  history: { color: colors.faint, fontSize: 12, textAlign: 'center', paddingVertical: space.gap },
  empty: { color: colors.muted, fontSize: type.tab, textAlign: 'center', padding: space.section },
  jumpWrap: { position: 'absolute', bottom: JUMP_BOTTOM, left: 0, right: 0, alignItems: 'center' },
  jump: {
    width: JUMP_SIZE,
    height: JUMP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: JUMP_SIZE / 2,
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: colors.border,
  },
}));
