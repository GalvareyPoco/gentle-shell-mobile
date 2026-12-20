import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { type KeyDownEvent, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { alpha, colors, radius, space, type } from '../../theme';
import { Glyph, type GlyphName } from '../../theme/Glyph';
import { Button } from '../../ui/common';
import type { Decision, ReviewFile } from '../types';
import {
  decide,
  decideAll,
  type DiffLine,
  type HunkAt,
  hunkLine,
  hunksAt,
  progress,
  reviewEvent,
  type ReviewWork,
  setComment,
  textDiff,
  workOf,
} from '../model/review';
import { arr, str } from '../util';
import { Chip, ErrorText, styles as parts, useSend } from '../ui/parts';
import type { KindProps } from './props';
import { themed, useTheme } from '../../theme/store';
import { baseKey, claimReviewKeys, holdsReviewKeys, type KeyPress, noteHardwareKey, releaseReviewKeys, useNativeKeys } from '../../shell/keys';

const K = (key: string) => key as TextKey;

const STATUS: Record<string, { letter: string; tone: () => string }> = {
  added: { letter: 'A', tone: () => colors.success },
  modified: { letter: 'M', tone: () => colors.warning },
  deleted: { letter: 'D', tone: () => colors.error },
  renamed: { letter: 'R', tone: () => colors.info },
};

function numbered(lines: DiffLine[], oldStart: number, newStart: number) {
  let o = oldStart;
  let n = newStart;
  return lines.map((l) => ({
    ...l,
    old: l.kind === 'add' ? '' : String(o++),
    now: l.kind === 'del' ? '' : String(n++),
  }));
}

function Diff({ lines, oldStart = 1, newStart = 1 }: { lines: DiffLine[]; oldStart?: number; newStart?: number }) {
  useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.diff}>
      <View style={styles.diffLines}>
        {numbered(lines, oldStart, newStart).map((l, i) => (
          <View key={i} style={[styles.line, l.kind === 'add' && styles.add, l.kind === 'del' && styles.del]}>
            <Text style={styles.gutter}>{l.old}</Text>
            <Text style={styles.gutter}>{l.now}</Text>
            <Text style={[styles.sign, { color: l.kind === 'add' ? colors.success : l.kind === 'del' ? colors.error : colors.faint }]}>
              {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}
            </Text>
            <Text style={styles.code}>{l.text}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Action({ testID, icon, label, a11y, on, tone, disabled, onPress }: { testID: string; icon: GlyphName; label: string; a11y: string; on: boolean; tone: string; disabled: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [styles.action, on && { borderColor: alpha(tone, 0.55), backgroundColor: alpha(tone, 0.1) }, pressed && styles.pressed, disabled && styles.off]}
    >
      <Glyph name={icon} color={on ? tone : colors.muted} size={12} />
      <Text style={[styles.actionText, on && { color: tone }]}>{label}</Text>
    </Pressable>
  );
}

const DIFF_MAX_H = 480;
const FILES_W = 196;

/** A text field has the keyboard: its keys are its own. */
const typing = () => !!TextInput.State?.currentlyFocusedInput?.();

function counts(list: HunkAt[]): { adds: number; dels: number } {
  const lines = list.flatMap((h) => arr(h.hunk.lines).map(hunkLine));
  return { adds: lines.filter((l) => l.kind === 'add').length, dels: lines.filter((l) => l.kind === 'del').length };
}

function FileRow({ file, list, decided, on, onPress }: { file: ReviewFile; list: HunkAt[]; decided: number; on: boolean; onPress(): void }) {
  useTheme();
  const path = str(file.path);
  const status = STATUS[str(file.status || 'modified')] ?? STATUS.modified;
  const slash = path.lastIndexOf('/');
  const name = slash < 0 ? path : path.slice(slash + 1);
  const dir = slash < 0 ? '' : path.slice(0, slash + 1);
  const { adds, dels } = counts(list);
  const done = list.length > 0 && decided === list.length;
  return (
    <Pressable
      testID={`genui-review-file-${path}`}
      accessibilityRole="button"
      accessibilityLabel={path}
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.fileRow, (on || pressed) && styles.fileRowOn]}
    >
      <Chip text={status.letter} tint={status.tone()} />
      <View style={styles.fileRowName}>
        <Text style={styles.fileRowText} numberOfLines={1}>
          {name}
        </Text>
        {dir ? (
          <Text style={styles.fileRowDir} numberOfLines={1} ellipsizeMode="head">
            {dir}
          </Text>
        ) : null}
      </View>
      <View style={styles.fileRowCounts}>
        <Text style={styles.fileRowMono}>
          <Text style={{ color: colors.success }}>{`+${adds}`}</Text> <Text style={{ color: colors.error }}>{`−${dels}`}</Text>
        </Text>
        {done ? (
          <View testID="genui-review-file-done">
            <Glyph name="check" color={colors.success} size={11} />
          </View>
        ) : (
          <Text style={[styles.fileRowMono, { color: colors.faint }]}>{`${decided}/${list.length}`}</Text>
        )}
      </View>
    </Pressable>
  );
}

function Tool({ testID, label, disabled, onPress }: { testID: string; label: string; disabled: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.tool, pressed && styles.pressed, disabled && styles.off]}>
      <Text style={styles.toolText}>{label}</Text>
    </Pressable>
  );
}

export function ReviewView({ surface, onEvent }: KindProps<'review'>) {
  useTheme();
  const t = useT();
  const spec = surface.spec;
  const hunks = useMemo(() => hunksAt(spec), [spec]);
  const [work, setWork] = useState<ReviewWork>(() => workOf(spec));
  const [commenting, setCommenting] = useState<{ id: string; text: string } | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const { send, waiting, sent, error, live: listening } = useSend(onEvent);
  const live = listening && !surface.closed;
  const locked = waiting || sent;
  const event = useMemo(() => reviewEvent(surface, work), [surface, work]);
  const files = useMemo(() => {
    const out: { file: ReviewFile; index: number; hunks: HunkAt[] }[] = [];
    arr<ReviewFile>(spec.files).forEach((file, fi) => {
      if (file && typeof file === 'object') out.push({ file, index: fi, hunks: hunks.filter((h) => h.fileIndex === fi) });
    });
    return out;
  }, [spec, hunks]);
  const total = progress(spec, work);

  const pick = (id: string, decision: Decision) => {
    setCurrent(id);
    setWork((w) => decide(spec, w, id, decision));
  };
  const all = (path: string | null, decision: Decision) => setWork((w) => decideAll(spec, w, path, decision));
  // A comment dropped with Esc is not kept when its field then loses the focus.
  const dropped = useRef<string | null>(null);
  const keepComment = () => {
    const c = commenting;
    if (!c || dropped.current === c.id) return;
    setCommenting(null);
    setWork((w) => setComment(spec, w, c.id, c.text));
  };
  const startComment = (id: string) => {
    if (commenting) keepComment();
    dropped.current = null;
    setCurrent(id);
    setCommenting({ id, text: work[id]?.comment ?? '' });
  };
  const word = (one: string, other: string, n: number) => t(K(n === 1 ? one : other));

  const listed = width >= 700 && files.length > 1;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const [spots] = useState(() => ({ files: new Map<number, number>(), hunks: new Map<string, number>() }));
  const [scrollTo, setScrollTo] = useState<{ file: number; hunk: string | null } | null>(null);
  useEffect(() => {
    if (!scrollTo || !listed) return;
    const y = (spots.files.get(scrollTo.file) ?? 0) + (scrollTo.hunk ? (spots.hunks.get(scrollTo.hunk) ?? 0) : 0);
    scroller.current?.scrollTo({ y, animated: true });
  }, [scrollTo, listed, spots]);
  const focusHunk = (id: string) => {
    setCurrent(id);
    const h = hunks.find((x) => x.id === id);
    if (h) setScrollTo({ file: h.fileIndex, hunk: id });
  };
  const selectFile = (fileIndex: number) => {
    setCurrent(hunks.find((h) => h.fileIndex === fileIndex)?.id ?? null);
    setScrollTo({ file: fileIndex, hunk: null });
  };
  const currentFile = hunks.find((h) => h.id === current)?.fileIndex ?? null;

  const step = (by: number) => {
    const at = hunks.findIndex((h) => h.id === current);
    const next = at < 0 ? 0 : Math.min(Math.max(at + by, 0), hunks.length - 1);
    if (hunks[next]) focusHunk(hunks[next].id);
  };
  const undecided = (h: HunkAt) => !h.hunk.applied && (work[h.id]?.decision ?? null) === null;
  const onKey = (e: KeyPress): boolean => {
    const k = baseKey(e);
    if (k === 'escape' && commenting) {
      dropped.current = commenting.id;
      setCommenting(null);
      return true;
    }
    if (commenting || typing() || e.ctrlKey || e.metaKey || e.altKey) return false;
    const shift = !!e.shiftKey;
    const editable = live && !locked;
    if ((k === 'j' || k === 'k') && !shift) {
      step(k === 'j' ? 1 : -1);
      return true;
    }
    if (k === 'a' || k === 'r') {
      if (!editable) return false;
      const decision: Decision = k === 'a' ? 'accepted' : 'rejected';
      if (shift) {
        const h = hunks.find((x) => x.id === current);
        if (!h) return false;
        all(str(h.file.path), decision);
        return true;
      }
      const at = current ? hunks.findIndex((h) => h.id === current) : hunks.findIndex(undecided);
      const h = hunks[at];
      if (!h) return false;
      const next = hunks.slice(at + 1).filter((x) => x.fileIndex === h.fileIndex).find(undecided);
      pick(h.id, decision);
      if (next) focusHunk(next.id);
      return true;
    }
    if (k === 'c' && !shift) {
      if (!current) step(1);
      else if (editable && !hunks.find((h) => h.id === current)?.hunk.applied) startComment(current);
      else return false;
      return true;
    }
    return false;
  };
  const [me] = useState(() => ({}));
  useEffect(() => () => releaseReviewKeys(me), [me]);
  useNativeKeys((e) => {
    if (holdsReviewKeys(me) && onKey(e.nativeEvent)) e.stopPropagation();
  });
  const onKeyDown = (e: KeyDownEvent) => {
    noteHardwareKey();
    if (onKey(e.nativeEvent)) e.stopPropagation();
  };

  const diff = files.map(({ file, index, hunks: list }) => {
    const path = str(file.path);
    const status = STATUS[str(file.status || 'modified')] ?? STATUS.modified;
    const slash = path.lastIndexOf('/');
    const name = slash < 0 ? path : path.slice(slash + 1);
    const dir = slash < 0 ? '' : path.slice(0, slash + 1);
    const { adds, dels } = counts(list);
    const mine = progress(spec, work, path);
    return (
      <View key={`${path}:${index}`} style={styles.file} onLayout={(e) => spots.files.set(index, e.nativeEvent.layout.y)}>
        <View style={styles.fileHead}>
          <Chip text={status.letter} tint={status.tone()} />
          <View style={styles.fileName}>
            <Text style={styles.name} numberOfLines={1}>
              {name}
            </Text>
            {dir ? (
              <Text style={styles.dir} numberOfLines={1} ellipsizeMode="head">
                {dir}
              </Text>
            ) : null}
          </View>
          {list.length ? (
            <Text style={styles.counts}>
              <Text style={{ color: colors.success }}>{`+${adds}`}</Text> <Text style={{ color: colors.error }}>{`−${dels}`}</Text>
            </Text>
          ) : null}
        </View>
        {live && list.length ? (
          <View style={styles.fileTools}>
            <Text style={styles.fileCount}>{`${mine.decided}/${mine.total}`}</Text>
            <View style={styles.spacer} />
            <Tool testID={`genui-review-accept-file-${path}`} label={t(K('genui.review.accept_all'))} disabled={locked} onPress={() => all(path, 'accepted')} />
            <Tool testID={`genui-review-reject-file-${path}`} label={t(K('genui.review.reject_all'))} disabled={locked} onPress={() => all(path, 'rejected')} />
          </View>
        ) : null}
        {list.length ? (
          list.map((h) => {
            const pickNow = work[h.id] ?? { decision: null, comment: null };
            const label = `hunk ${h.at + 1} of ${path}`;
            const head = `@@ -${Number(h.hunk.oldStart ?? 0)} +${Number(h.hunk.newStart ?? 0)} @@${h.hunk.header ? ` ${str(h.hunk.header)}` : ''}`;
            const writing = commenting?.id === h.id;
            const on = current === h.id;
            return (
              <View
                key={h.id}
                testID={`genui-hunk-${h.id}`}
                accessibilityState={{ selected: on }}
                style={[styles.hunk, on && styles.hunkOn]}
                onLayout={(e) => spots.hunks.set(h.id, e.nativeEvent.layout.y)}
              >
                <Text style={styles.hunkHead} numberOfLines={1}>
                  {head}
                </Text>
                <Diff lines={arr(h.hunk.lines).map(hunkLine)} oldStart={Number(h.hunk.oldStart ?? 1) || 1} newStart={Number(h.hunk.newStart ?? 1) || 1} />
                <View style={[styles.bar, on && styles.barOn]}>
                  <View style={styles.barRow}>
                    {h.hunk.applied ? (
                      <View testID={`genui-hunk-state-${h.id}`}>
                        <Chip text={t('genui.review.applied')} tint={colors.info} />
                      </View>
                    ) : pickNow.decision ? (
                      <View testID={`genui-hunk-state-${h.id}`}>
                        <Chip
                          text={t(pickNow.decision === 'accepted' ? 'genui.review.accepted' : 'genui.review.rejected')}
                          tint={pickNow.decision === 'accepted' ? colors.success : colors.error}
                        />
                      </View>
                    ) : (
                      <Text testID={`genui-hunk-undecided-${h.id}`} style={styles.undecided}>
                        {t(K('genui.review.undecided'))}
                      </Text>
                    )}
                    {h.hunk.note ? (
                      <Text style={styles.note} numberOfLines={2}>
                        {str(h.hunk.note)}
                      </Text>
                    ) : (
                      <View style={styles.spacer} />
                    )}
                  </View>
                  {live && !h.hunk.applied ? (
                    <View style={styles.actions}>
                      <Action
                        testID={`genui-hunk-accept-${h.id}`}
                        icon="check"
                        label={t('genui.review.accept')}
                        a11y={t('native.genui.accept_named', { name: label })}
                        on={pickNow.decision === 'accepted'}
                        tone={colors.success}
                        disabled={locked}
                        onPress={() => pick(h.id, 'accepted')}
                      />
                      <Action
                        testID={`genui-hunk-reject-${h.id}`}
                        icon="x"
                        label={t('genui.review.reject')}
                        a11y={t('native.genui.reject_named', { name: label })}
                        on={pickNow.decision === 'rejected'}
                        tone={colors.error}
                        disabled={locked}
                        onPress={() => pick(h.id, 'rejected')}
                      />
                      <Action
                        testID={`genui-hunk-comment-${h.id}`}
                        icon="message-square"
                        label={t(K('genui.review.comment'))}
                        a11y={`${t(K('genui.review.comment'))}: ${label}`}
                        on={pickNow.comment !== null}
                        tone={colors.accent}
                        disabled={locked}
                        onPress={() => startComment(h.id)}
                      />
                    </View>
                  ) : null}
                  {writing ? (
                    <View style={styles.commentField}>
                      <Glyph name="message-square" color={colors.faint} size={12} />
                      <TextInput
                        testID={`genui-hunk-comment-input-${h.id}`}
                        accessibilityLabel={`${t(K('genui.review.comment'))}: ${label}`}
                        value={commenting.text}
                        autoFocus
                        placeholder={t(K('genui.review.comment_placeholder'))}
                        placeholderTextColor={colors.faint}
                        returnKeyType="done"
                        submitBehavior="blurAndSubmit"
                        onChangeText={(text) => setCommenting((c) => (c ? { ...c, text } : c))}
                        onSubmitEditing={keepComment}
                        onBlur={keepComment}
                        style={styles.commentInput}
                      />
                    </View>
                  ) : pickNow.comment ? (
                    <View style={styles.comment}>
                      <Glyph name="message-square" color={colors.accent} size={12} />
                      <Text style={styles.commentText}>{pickNow.comment}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })
        ) : (
          <Diff lines={textDiff(file)} />
        )}
      </View>
    );
  });

  return (
    <View
      testID="genui-review"
      style={styles.wrap}
      onKeyDown={onKeyDown}
      onTouchStart={() => claimReviewKeys(me)}
    >
      {spec.summary ? <Text style={parts.help}>{str(spec.summary)}</Text> : null}
      <View style={styles.stats}>
        <Text testID="genui-review-progress" style={styles.progress}>
          {`${total.decided} ${t(K('genui.review.counts.of'))} ${total.total} ${word('genui.review.counts.hunks.one', 'genui.review.counts.hunks.other', total.total)} ${word('genui.review.counts.decided.one', 'genui.review.counts.decided.other', total.total)}`}
        </Text>
        {live ? (
          <View style={styles.tools}>
            <Tool testID="genui-review-accept-all" label={t(K('genui.panel.accept_all'))} disabled={locked} onPress={() => all(null, 'accepted')} />
            <Tool testID="genui-review-reject-all" label={t(K('genui.panel.reject_all'))} disabled={locked} onPress={() => all(null, 'rejected')} />
          </View>
        ) : null}
      </View>
      {listed ? (
        <View style={styles.split}>
          <ScrollView testID="genui-review-files" style={styles.files} contentContainerStyle={styles.filesBody} nestedScrollEnabled>
            {files.map(({ file, index, hunks: list }) => (
              <FileRow
                key={`${str(file.path)}:${index}`}
                file={file}
                list={list}
                decided={progress(spec, work, str(file.path)).decided}
                on={currentFile === index}
                onPress={() => selectFile(index)}
              />
            ))}
          </ScrollView>
          <ScrollView ref={scroller} testID="genui-review-diff" style={styles.diffColumn} contentContainerStyle={styles.diffBody} nestedScrollEnabled>
            {diff}
          </ScrollView>
        </View>
      ) : (
        diff
      )}
      {live ? (
        <>
          <ErrorText text={error} />
          <Button
            kind="primary"
            label={sent ? t('genui.panel.sent') : t('genui.panel.send_decisions')}
            disabled={locked || !event.changes.length}
            onPress={() => {
              if (commenting) keepComment();
              void send(commenting ? reviewEvent(surface, setComment(spec, work, commenting.id, commenting.text)) : event);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: space.gap },
  stats: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.gap },
  progress: { flex: 1, color: colors.muted, fontSize: 12 },
  tools: { flexDirection: 'row', gap: 6 },
  tool: { minHeight: 30, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  toolText: { color: colors.fg, fontSize: 12, fontWeight: '500' },
  file: { borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', backgroundColor: colors.surface },
  fileHead: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 40, paddingHorizontal: 10, backgroundColor: colors.well },
  fileName: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 6, minWidth: 0 },
  name: { flexShrink: 0, maxWidth: '70%', color: colors.fg, fontSize: 13, fontWeight: '500' },
  dir: { flex: 1, color: colors.faint, fontSize: 11.5 },
  counts: { fontFamily: type.monoFamily, fontSize: 11 },
  fileTools: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  fileCount: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 11 },
  spacer: { flex: 1 },
  hunk: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  hunkOn: { backgroundColor: alpha(colors.accent, 0.07) },
  barOn: { backgroundColor: alpha(colors.accent, 0.07) },
  split: { flexDirection: 'row', gap: space.gap, maxHeight: DIFF_MAX_H },
  files: { width: FILES_W, maxWidth: '30%', flexGrow: 0, borderRadius: radius.row, backgroundColor: colors.well },
  filesBody: { padding: 6, gap: 2 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.small },
  fileRowOn: { backgroundColor: colors.hover },
  fileRowName: { flex: 1, minWidth: 0 },
  fileRowText: { color: colors.fg, fontSize: 12 },
  fileRowDir: { color: colors.faint, fontSize: 10.5 },
  fileRowCounts: { alignItems: 'flex-end', flexShrink: 0 },
  fileRowMono: { fontFamily: type.monoFamily, fontSize: 10.5 },
  diffColumn: { flex: 1, minWidth: 0 },
  diffBody: { gap: space.gap },
  hunkHead: { color: colors.info, backgroundColor: alpha(colors.info, 0.08), fontFamily: type.monoFamily, fontSize: 11.5, paddingHorizontal: 10, paddingVertical: 4 },
  diff: { flexGrow: 0, backgroundColor: colors.well },
  diffLines: { paddingVertical: 2, minWidth: '100%' },
  line: { flexDirection: 'row', paddingRight: space.gap },
  add: { backgroundColor: alpha(colors.success, 0.12) },
  del: { backgroundColor: alpha(colors.error, 0.12) },
  gutter: { width: 34, textAlign: 'right', paddingRight: 6, color: colors.faint, fontFamily: type.monoFamily, fontSize: 11, lineHeight: 19 },
  sign: { width: 16, textAlign: 'center', fontFamily: type.monoFamily, fontSize: 12, lineHeight: 19 },
  code: { color: colors.fg, fontFamily: type.monoFamily, fontSize: 12, lineHeight: 19 },
  bar: { gap: 6, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  undecided: { color: colors.faint, fontSize: 12 },
  note: { flex: 1, color: colors.muted, fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30, paddingHorizontal: 10, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  actionText: { color: colors.fg, fontSize: 12, fontWeight: '500' },
  pressed: { backgroundColor: colors.hover },
  off: { opacity: 0.55 },
  commentField: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 8, borderRadius: radius.row, borderWidth: 1, borderColor: alpha(colors.accent, 0.6), backgroundColor: colors.well },
  commentInput: { flex: 1, color: colors.fg, fontSize: 13, paddingVertical: 6 },
  comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  commentText: { flex: 1, color: colors.fg, fontSize: 12.5 },
}));
