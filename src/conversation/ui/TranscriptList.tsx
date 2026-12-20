// An inverted FlatList, so the transcript's end is offset 0; following the end is a state the
// reader's scrolls set, not a measured distance.

import { useCallback, useContext, useMemo, useRef, useState } from 'react';
import { type FlatList, Pressable, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { FlatList as GestureFlatList, GestureHandlerRootView } from 'react-native-gesture-handler';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { useT } from '../../i18n';
import { colors, motion, space, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Appear } from '../../ui/motion';
import { useDragging } from '../../genui/ui/drag';
import type { HistoryView } from '../session';
import type { Item } from '../types';
import { useStyle } from '../../theme/appearance';
import { bornClock, ThinkingContext, TurnContext, useExpandedStore } from './hooks';
import { layoutRows, RowKeeper, ROW_GAP, type DisplayRow } from './layout';
import { Row } from './Rows';
import { WorkingIndicator } from './WorkingIndicator';
import { themed, useTheme } from '../../theme/store';

export const STICK_PX = 48;

/** The jump-down button: the desktop's 32 px round arrow, 12 px above the transcript's end (rail.rs render_jump_down). */
const JUMP_SIZE = 32;
const JUMP_BOTTOM = 12;
/**
 * Room at the transcript's end, under the button: scrolled to the end, the newest row sits above
 * where the button shows. A constant, never tied to the button showing, because any change in
 * the inverted list's padding as the reader scrolls away would shift the conversation.
 */
const END_ROOM = JUMP_BOTTOM + JUMP_SIZE;

/** Scrolled away: keep the reader's place as rows arrive at the end, never scrolling on its own. */
const KEEP_PLACE = { minIndexForVisible: 0 } as const;

function idleTail(items: readonly Item[]): boolean {
  const last = items[items.length - 1];
  if (!last) return true;
  if (last.kind === 'assistant') return !last.streaming;
  if (last.kind === 'tool' || last.kind === 'shell') return last.status !== 'running';
  return true;
}


/**
 * Rows fade into the panel over the end's room instead of cutting off on a hard edge, so what
 * passes under the button reads as faded, not covered (view.rs, the column's bottom fade). Only on
 * an opaque panel: over glass the panel's color would double into a dark band.
 */
function EndFade() {
  return (
    <View testID="transcript-fade" pointerEvents="none" style={styles.fade}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="transcript-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.panel} stopOpacity={0} />
            <Stop offset="1" stopColor={colors.panel} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#transcript-fade)" />
      </Svg>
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
  const { startedAt } = useContext(TurnContext);
  const thinking = !useStyle().hideThinking;
  const [keeper] = useState(() => new RowKeeper());
  const data = useMemo(
    () => keeper.keep(layoutRows(items, expanded.has, thinking)).reverse(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fold store is the same object; its version says a fold flipped
    [keeper, items, expanded, expanded.version, thinking],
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
  // Any layout while following: back to the end at once, unless it is there already.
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
  const tail = working && idleTail(items) ? (
    <View style={styles.tail}>
      <WorkingIndicator label={t('session.view.working')} since={startedAt} />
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
        // Inverted: the container's bottom padding is the screen's top.
        contentContainerStyle={styles.content}
        // A screen and a half at first; then rows are added a few per frame, in a window of 7
        // screens (3 above, 3 below), not 11.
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
  // Round, popover ground, border, a muted arrow that brightens when pressed.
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
