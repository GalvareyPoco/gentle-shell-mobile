import { useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { closesTab, insertion, menuCommands, reloads, slashMatches, slashQuery, type SlashCommand } from '../../controls/slash';
import { SlashMenu } from '../../controls/SlashMenu';
import { OpenVoiceModelsContext } from '../../shell/VoiceModelsContext';
import { colors, motion, radius, type, withAlpha } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { useStyle } from '../../theme/appearance';
import type { ChatWork } from '../chatWork';
import type { AttachedFile } from '../files';
import { Orbit } from '../../theme/live';
import { systemFilePicker, type FilePicker } from './files';
import { systemCamera, type PhotoTaker, type PickedImage } from './images';
import { themed, useTheme } from '../../theme/store';
import { useBackFolds } from '../../ui/useBackClose';
import type { DictationHome } from '../../voice/dictations';
import { useDictation } from '../../voice/useDictation';
import { useAttaching } from './composer/attaching';
import { AttachButton, AttachMenu, CameraRefusedLine, FileTiles, ImagesUnseenLine, ImageTiles, PreparingLine, SendingLine } from './composer/Attachments';
import { DictationLine, DictationNoticeLine, MicButton, useEscapeCancels } from './composer/DictationControls';
import { type ComposerDraft, useComposerDraft } from './composer/draft';
import { useTypingKisses } from './composer/TypingKisses';

export type ComposerInput = ComponentRef<typeof TextInput>;

export const COMPOSER_MAX_HEIGHT = 160;
const ACTION = 32;

export interface Taken {
  ended?: Promise<unknown>;
}

const NO_IMAGES: readonly PickedImage[] = [];
const NO_FILES: readonly AttachedFile[] = [];

export interface ComposerProps {
  work: ChatWork<PickedImage>;
  disabled: boolean;
  working: boolean;
  onSend(text: string, images: readonly PickedImage[], files?: readonly AttachedFile[]): Promise<Taken | void>;
  onStop(): Promise<unknown>;
  onCloseTab?(): void;
  onReload?(): Promise<Taken | void>;
  canReload?: boolean;
  filePicker?: FilePicker | null;
  camera?: PhotoTaker | null;
  unseenBy?: string | null;
  onWantModels?(): () => void;
  onChangeModel?(): void;
  commands?: readonly SlashCommand[] | null;
  onWantCommands?(): void;
  controls?: { model: ReactNode; effort: ReactNode; context: ReactNode; cost: ReactNode };
  holding?: boolean;
  inputRef?: RefObject<ComposerInput | null>;
  draftRef?: RefObject<ComposerDraft | null>;
  todoChip?: ReactNode;
  behind?: ReactNode;
  shown?: boolean;
  inSight?: boolean;
  dictationHome?: DictationHome;
}

function pulseOffset(t: number): number {
  'worklet';
  const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
  return -motion.focusPulse.reach * Math.sin(Math.PI * e);
}

export function Composer({
  work,
  disabled,
  working,
  onSend,
  onStop,
  onCloseTab,
  onReload,
  canReload = false,
  filePicker = systemFilePicker(),
  camera = systemCamera(work.key),
  unseenBy = null,
  onWantModels,
  onChangeModel,
  commands = null,
  onWantCommands,
  controls,
  holding = false,
  inputRef,
  draftRef,
  todoChip,
  behind,
  shown = true,
  inSight = shown,
  dictationHome,
}: ComposerProps) {
  useTheme();
  const t = useT();
  const ownInput = useRef<ComposerInput | null>(null);
  const input = inputRef ?? ownInput;
  const { text, draft } = useComposerDraft(work, input);
  useEffect(() => {
    if (!draftRef) return;
    draftRef.current = draft;
    return () => {
      if (draftRef.current === draft) draftRef.current = null;
    };
  }, [draftRef, draft]);
  const slashing = slashQuery(text) !== null;
  useEffect(() => {
    if (slashing && commands === null) onWantCommands?.();
  }, [slashing, commands, onWantCommands]);
  const matches = disabled ? [] : slashMatches(text, menuCommands(commands ?? [], !!onCloseTab, canReload));
  const [hiddenAt, setHiddenAt] = useState<string | null>(null);
  if (hiddenAt !== null && hiddenAt !== text) setHiddenAt(null);
  const menuShown = matches.length > 0 && hiddenAt !== text;
  useBackFolds(() => setHiddenAt(text), menuShown && inSight);
  const images = useSyncExternalStore(work.subscribe, () => work.draft?.images ?? NO_IMAGES);
  const files = useSyncExternalStore(work.subscribe, () => work.draft?.files ?? NO_FILES);
  const preparing = useSyncExternalStore(work.subscribe, () => work.attaching);
  const onItsWay = useSyncExternalStore(work.subscribe, () => work.onItsWay);
  const hasImages = images.length > 0;
  useEffect(() => {
    if (hasImages) return onWantModels?.();
  }, [hasImages, onWantModels]);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const attaching = useAttaching(work, { filePicker, camera, say: setError });
  useLayoutEffect(() => work.hear((why, after) => setError((now) => (after && now ? `${now} ${why}` : why))), [work]);
  const [focused, setFocused] = useState(false);

  const openVoiceModels = useContext(OpenVoiceModelsContext);
  const dictation = useDictation({
    home: dictationHome,
    shown,
    inSight,
    shortcut: shown && !disabled,
    write: draft.dictate,
    onNoModel: () => openVoiceModels?.(),
  });
  const dictating = dictation.state !== 'idle';
  useEscapeCancels(dictation, shown);

  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  const shell = useAnimatedStyle(() => {
    const out = pulseOffset(pulse.value);
    return { top: out, bottom: out, left: out, right: out };
  });
  const [focuses, setFocuses] = useState(0);
  useEffect(() => {
    if (!focuses || reduced) return;
    pulse.set(0);
    pulse.set(withTiming(1, { duration: motion.focusPulse.duration, easing: Easing.linear }));
  }, [focuses, reduced, pulse]);
  const onFocus = () => {
    setFocused(true);
    setFocuses((n) => n + 1);
  };

  const empty = !text.trim() && !images.length && !files.length;
  const mode = working && empty && !disabled ? 'stop' : 'send';
  const label = mode === 'stop' ? t('session.composer.stop_agent') : working ? t('session.composer.steer') : t('session.composer.send');
  const blocked = mode === 'send' ? disabled || sending || onItsWay || empty || dictating || preparing : stopping;

  const send = async () => {
    const message = text.trim();
    if (empty || sending || disabled || holding || dictating || work.attaching || work.onItsWay) return;
    attaching.close();
    if (closesTab(message)) {
      if (!onCloseTab) return setError(t('native.composer.no_tab_to_close'));
      work.write('');
      return onCloseTab();
    }
    const restart = !images.length && !files.length && reloads(message) ? onReload : undefined;
    setSending(true);
    setError('');
    try {
      const taken = await work.send((sent) => (restart ? restart() : sent.files.length ? onSend(sent.text, sent.images, sent.files) : onSend(sent.text, sent.images)));
      await taken?.ended;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setSending(false);
  };

  const stop = async () => {
    setStopping(true);
    setError('');
    try {
      await onStop();
    } catch (e) {
      setError(t('native.composer.stop_failed', { error: e instanceof Error ? e.message : String(e) }));
    }
    setStopping(false);
  };

  const { inputStyle: look } = useStyle();
  const kisses = useTypingKisses();
  const onText = (next: string) => {
    kisses.typed(text.length, next.length);
    work.write(next);
  };

  const edge = (rest: string) => (focused ? withAlpha(colors.accent, 0.45) : rest);

  const pictures = images.length ? <ImageTiles images={images} onRemove={(image) => work.removeImage(image)} /> : null;

  const unseen = hasImages ? unseenBy : null;

  const thumbs = files.length ? (
    <>
      {pictures}
      <FileTiles files={files} onRemove={(file) => work.removeFile(file)} />
    </>
  ) : (
    pictures
  );

  const field = (
    <View style={styles.field}>
      {kisses.mirror(text, [styles.input, look === 'prompt' && styles.inputMono])}
      <TextInput
        ref={input}
        accessibilityLabel={t('session.tab.composer_label')}
        value={text}
        onChangeText={onText}
        onSelectionChange={(e) => draft.select(e.nativeEvent.selection)}
        onKeyPress={(e) => {
          if (dictating && e.nativeEvent.key === 'Escape') dictation.cancel();
        }}
        editable={!disabled}
        multiline
        placeholder={t('session.tab.placeholder')}
        placeholderTextColor={colors.faint}
        selectionColor={colors.accent}
        onFocus={onFocus}
        onBlur={() => setFocused(false)}
        style={[styles.input, look === 'prompt' && styles.inputMono, look === 'soft' && styles.inputSoft]}
      />
      {kisses.layer}
    </View>
  );

  const attachButton = <AttachButton choices={attaching.choices} open={attaching.open} disabled={disabled} plus={look === 'soft'} onPress={attaching.press} />;
  const chips = (
    <>
      {controls?.model}
      {controls?.effort}
      {todoChip}
    </>
  );
  const onAction = () => void (mode === 'stop' ? stop() : send());

  const stopBeside =
    working && mode === 'send' && !disabled ? (
      <Pressable
        testID="stop-beside"
        accessibilityRole="button"
        accessibilityLabel={t('session.composer.stop_agent')}
        accessibilityState={{ disabled: stopping }}
        disabled={stopping}
        onPress={() => void stop()}
        hitSlop={8}
        style={({ pressed }) => [styles.beside, pressed && styles.pressed, stopping && styles.off]}
      >
        <View style={[styles.square, styles.besideSquare]} />
      </Pressable>
    ) : null;
  const micButton = dictation.supported ? <MicButton dictation={dictation} disabled={disabled} /> : null;
  const mic =
    stopBeside || micButton ? (
      <>
        {stopBeside}
        {micButton}
      </>
    ) : null;
  const cost = stopBeside ? null : controls?.cost;
  const voiceLine = dictating ? <DictationLine state={dictation.state} levels={dictation.levels} onCancel={dictation.cancel} /> : null;
  const voiceNotice = dictation.notice ? <DictationNoticeLine notice={dictation.notice} /> : null;

  let action: ReactNode;
  if (look === 'bar') {
    action =
      mode === 'stop' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('session.composer.stop')} accessibilityState={{ disabled: blocked }} disabled={blocked} onPress={onAction} hitSlop={8} style={({ pressed }) => [styles.barStop, pressed && styles.pressed]}>
          <View style={styles.barSquare} />
          <Text style={styles.barStopText}>{t('session.composer.stop')}</Text>
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('session.composer.send')} accessibilityState={{ disabled: blocked }} disabled={blocked} onPress={onAction} hitSlop={8} style={({ pressed }) => [styles.keycap, pressed && styles.pressed]}>
          <Text style={[styles.keycapText, blocked && { color: colors.faint }]}>↵</Text>
        </Pressable>
      );
  } else if (look === 'prompt') {
    const word = mode === 'stop' ? t('session.composer.stop') : t('session.composer.send');
    action = (
      <Pressable accessibilityRole="button" accessibilityLabel={word} accessibilityState={{ disabled: blocked }} disabled={blocked} onPress={onAction} hitSlop={10} style={[styles.console, blocked && mode === 'send' && styles.dim]}>
        {mode === 'send' ? <Text style={styles.consoleKey}>↵</Text> : null}
        <Text style={styles.consoleWord}>{word}</Text>
      </Pressable>
    );
  } else if (look === 'soft') {
    action = (
      <View style={styles.softBox}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mode === 'stop' ? t('session.composer.stop') : t('session.composer.send')}
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={onAction}
          hitSlop={8}
          style={({ pressed }) => [styles.softAction, pressed && styles.actionPressed, blocked && mode === 'send' && styles.softBlocked]}
        >
          {mode === 'stop' ? <View style={[styles.square, { backgroundColor: colors.screen }]} /> : <Glyph name="arrow-up" color={colors.screen} size={14} strokeWidth={2.25} />}
        </Pressable>
        {working ? <Orbit size={SOFT_ACTION + 2 * motion.orbit.gap} /> : null}
      </View>
    );
  } else {
    action = (
      <View style={styles.actionBox}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: blocked }}
          disabled={blocked}
          onPress={onAction}
          hitSlop={6}
          style={({ pressed }) => [styles.action, mode === 'stop' ? styles.stop : styles.send, pressed && styles.actionPressed, blocked && styles.off]}
        >
          {mode === 'stop' ? <View style={styles.square} /> : <Glyph name="arrow-up" color={colors.onAccent} size={16} strokeWidth={2.25} />}
        </Pressable>
        {working ? <Orbit size={ACTION + 2 * motion.orbit.gap} /> : null}
      </View>
    );
  }

  let body: ReactNode;
  if (look === 'bar') {
    body = (
      <View testID="composer-bar" style={[styles.bar, disabled && styles.innerOff]}>
        {thumbs}
        <View style={styles.barText}>{field}</View>
        <View style={[styles.row, styles.barRow]}>
          {chips}
          <View style={styles.divider} />
          {attachButton}
          <View style={styles.spacer} />
          {controls?.context}
          {cost}
          {mic}
          {action}
        </View>
      </View>
    );
  } else if (look === 'prompt') {
    body = (
      <>
        <View testID="composer-prompt" style={[styles.prompt, { borderColor: edge(colors.borderStrong) }, disabled && styles.innerOff]}>
          <Text style={styles.chevron}>❯</Text>
          <View style={styles.promptText}>
            {thumbs}
            {field}
          </View>
        </View>
        <View testID="composer-strip" style={styles.strip}>
          <View style={[styles.segment, styles.flower]}>
            <Text style={styles.flowerText}>❀</Text>
          </View>
          <View style={[styles.segment, styles.shrink]}>
            <View style={styles.row}>{chips}</View>
          </View>
          <View style={[styles.segment, styles.tight]}>{attachButton}</View>
          <View style={styles.spacer} />
          {controls?.context}
          {cost ? <View style={[styles.segment, styles.tight, styles.segmentLeft]}>{cost}</View> : null}
          {mic ? <View style={[styles.segment, styles.tight, styles.segmentLeft]}>{mic}</View> : null}
          <View style={[styles.segment, styles.segmentLeft, styles.segmentLast]}>{action}</View>
        </View>
      </>
    );
  } else if (look === 'pill') {
    body = (
      <>
        <View testID="composer-pill" style={[styles.pill, { borderColor: edge(colors.border) }, disabled && styles.innerOff]}>
          <View style={styles.onLine}>{attachButton}</View>
          <View style={styles.pillText}>
            {thumbs}
            {field}
          </View>
          {mic ? <View testID="pill-tools" style={[styles.onLine, styles.pillTools]}>{mic}</View> : null}
          <View style={styles.onLine}>{action}</View>
        </View>
        <View style={[styles.row, styles.under]}>
          {chips}
          <View style={styles.spacer} />
          {controls?.context}
          {cost}
        </View>
      </>
    );
  } else if (look === 'soft') {
    body = (
      <View testID="composer-soft" style={[styles.soft, { borderColor: edge(colors.border) }, disabled && styles.innerOff]}>
        {thumbs ? <View style={styles.softThumbs}>{thumbs}</View> : null}
        <View style={styles.softText}>{field}</View>
        <View style={[styles.row, styles.softRow]}>
          {attachButton}
          <View style={styles.spacer} />
          {controls?.context}
          {cost}
          {chips}
          {mic}
          {action}
        </View>
      </View>
    );
  } else {
    body = (
      <View testID="composer-card" style={styles.card}>
        <Animated.View testID="composer-shell" pointerEvents="none" style={[styles.shell, focused && styles.shellFocused, shell]} />
        <View style={[styles.inner, disabled && styles.innerOff]}>
          {thumbs}
          {field}
          <View style={styles.row}>
            {attachButton}
            {chips}
            <View style={styles.spacer} />
            {controls?.context}
            {cost}
            {mic}
            {action}
          </View>
        </View>
      </View>
    );
  }

  return (
    <>
      {menuShown ? (
        <View testID="slash-place" style={styles.menuPlace}>
          <SlashMenu matches={matches} onPick={(name) => work.write(insertion(name))} />
        </View>
      ) : null}
      <View style={[styles.wrap, look === 'bar' && styles.wrapDocked, look === 'prompt' && styles.wrapStrip]}>
        {attaching.open && !disabled ? <AttachMenu {...attaching.menu} /> : null}
        {error || attaching.refused || unseen || voiceNotice || preparing ? (
          <View style={(look === 'bar' || look === 'prompt') && styles.warningsInset}>
            {error ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {error}
              </Text>
            ) : null}
            {preparing ? <PreparingLine onCancel={work.stopAttaching} /> : null}
            {attaching.refused ? <CameraRefusedLine /> : null}
            {unseen ? <ImagesUnseenLine model={unseen} onChange={onChangeModel} /> : null}
            {voiceNotice}
          </View>
        ) : null}
        {sending || onItsWay ? <SendingLine files={files} onItsWay={onItsWay} /> : null}
        {voiceLine}
        <View key={look} testID="composer-body" style={styles.box}>
          {behind}
          {body}
        </View>
      </View>
    </>
  );
}

const SOFT_ACTION = 28;
const BESIDE = 28;

const styles = themed(() => StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 6 },
  menuPlace: { flexShrink: 1, minHeight: 0, paddingHorizontal: 12 },
  wrapDocked: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  wrapStrip: { paddingBottom: 0 },
  warningsInset: { paddingHorizontal: 12, paddingTop: 6 },
  box: { position: 'relative' },
  card: { position: 'relative' },
  innerOff: { opacity: 0.6 },
  shell: {
    position: 'absolute',
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  shellFocused: { borderColor: withAlpha(colors.accent, 0.45) },
  inner: { paddingHorizontal: 12, paddingTop: 16, paddingBottom: 10, gap: 8 },
  field: { position: 'relative' },
  input: {
    minHeight: 22,
    maxHeight: COMPOSER_MAX_HEIGHT,
    padding: 0,
    color: colors.fg,
    fontSize: type.body,
    lineHeight: type.body * 1.5,
    textAlignVertical: 'top',
  },
  inputMono: { fontFamily: type.monoFamily },
  inputSoft: { minHeight: 44 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
  pressed: { backgroundColor: colors.surfaceHover },
  spacer: { flex: 1, minWidth: 0 },
  actionBox: { width: ACTION, height: ACTION, flexShrink: 0 },
  action: { width: ACTION, height: ACTION, borderRadius: ACTION / 2, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: colors.accent },
  stop: { backgroundColor: colors.danger },
  square: { width: 9, height: 9, borderRadius: 2, backgroundColor: colors.well },
  beside: { width: BESIDE, height: BESIDE, marginRight: 8, borderRadius: BESIDE / 2, borderWidth: 1, borderColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  besideSquare: { backgroundColor: colors.danger },
  actionPressed: { opacity: 0.85 },
  off: { opacity: 0.45 },
  dim: { opacity: 0.6 },
  bar: { gap: 8, paddingTop: 12, paddingBottom: 8, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: withAlpha(colors.surface, 0.35) },
  barText: { paddingHorizontal: 4, minHeight: 28, justifyContent: 'center' },
  barRow: { gap: 4 },
  divider: { width: 1, height: 14, marginHorizontal: 4, backgroundColor: colors.border },
  barStop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 6, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  barSquare: { width: 8, height: 8, borderRadius: 2, backgroundColor: colors.fg },
  barStopText: { color: colors.fg, fontSize: 12, fontWeight: '500' },
  keycap: { height: 26, minWidth: 30, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 6, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong },
  keycapText: { color: colors.muted, fontSize: 12 },
  prompt: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingLeft: 12, paddingRight: 4, paddingVertical: 8, borderRadius: 6, borderWidth: 1, backgroundColor: colors.well },
  chevron: { color: colors.accent, fontSize: type.body, lineHeight: type.body * 1.5, fontFamily: type.monoFamily },
  promptText: { flex: 1, minWidth: 0, gap: 8 },
  strip: { flexDirection: 'row', alignItems: 'center', height: 30, marginHorizontal: -12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.well, overflow: 'hidden' },
  segment: { height: '100%', flexDirection: 'row', alignItems: 'center', flexShrink: 0, paddingHorizontal: 10, borderRightWidth: 1, borderRightColor: colors.border },
  segmentLeft: { borderLeftWidth: 1, borderLeftColor: colors.border },
  segmentLast: { borderRightWidth: 0 },
  tight: { paddingHorizontal: 4 },
  shrink: { flexShrink: 1, minWidth: 0 },
  flower: { backgroundColor: withAlpha(colors.accent, 0.16) },
  flowerText: { color: colors.accent, fontFamily: type.monoFamily, fontSize: 12 },
  console: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  consoleKey: { color: colors.muted, fontFamily: type.monoFamily, fontSize: 12 },
  consoleWord: { color: colors.faint, fontFamily: type.monoFamily, fontSize: 12 },
  pill: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingHorizontal: 6, borderRadius: 22, borderWidth: 1, backgroundColor: colors.surface },
  pillText: { flex: 1, minWidth: 0, gap: 8, paddingVertical: 8 },
  onLine: { paddingVertical: 4, minHeight: type.body * 1.5 + 16, justifyContent: 'center' },
  pillTools: { flexDirection: 'row', alignItems: 'center' },
  under: { paddingHorizontal: 8 },
  soft: { gap: 4, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 8, borderRadius: 20, borderWidth: 1, backgroundColor: colors.surface },
  softThumbs: { paddingHorizontal: 10, paddingTop: 8 },
  softText: { minHeight: 56, paddingHorizontal: 6, paddingTop: 6 },
  softRow: { paddingHorizontal: 2 },
  softBox: { width: SOFT_ACTION, height: SOFT_ACTION, flexShrink: 0 },
  softAction: { width: SOFT_ACTION, height: SOFT_ACTION, borderRadius: SOFT_ACTION / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fg },
  softBlocked: { opacity: 0.3 },
  error: { color: colors.danger, fontSize: 12, paddingHorizontal: 4 },
}));
