import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useT } from '../../i18n';
import { closesTab, insertion, menuCommands, reloads, slashMatches, slashQuery, type SlashCommand } from '../../controls/slash';
import { SlashMenu } from '../../controls/SlashMenu';
import { OpenVoiceModelsContext } from '../../shell/VoiceModelsContext';
import { colors, motion, radius, type, withAlpha } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { useStyle } from '../../theme/appearance';
import type { Arrived } from '../drafts';
import { FILES_LIMIT, fitting, type AttachedFile } from '../files';
import { discardPicked, Picks, type ReadPicked } from '../picks';
import { joinTexts, type PutBack } from '../queue';
import { Orbit } from '../../theme/live';
import { Ico } from '../../ui/Lucide';
import { systemFilePicker, type FilePicker } from './files';
import { CameraRefused, pickedAgain, pickImages, systemCamera, type PhotoTaker, type PickedImage } from './images';
import { themed, useTheme } from '../../theme/store';
import type { DictationHome } from '../../voice/dictations';
import { useDictation } from '../../voice/useDictation';
import { AttachMenu, CameraRefusedLine, FileTiles, ImagesUnseenLine } from './composer/Attachments';
import { DictationLine, DictationNoticeLine, MicButton, useEscapeCancels } from './composer/DictationControls';
import { type ComposerDraft, useComposerDraft } from './composer/draft';
import { useTypingKisses } from './composer/TypingKisses';

export type ComposerInput = ComponentRef<typeof TextInput>;

export const COMPOSER_MAX_HEIGHT = 160;
const ACTION = 32;

export interface ComposerProps {
  disabled: boolean;
  working: boolean;
  onSend(text: string, images: PickedImage[], files?: AttachedFile[]): Promise<unknown>;
  onStop(): Promise<unknown>;
  onCloseTab?(): void;
  onReload?(message: string): Promise<unknown>;
  canReload?: boolean;
  filePicker?: FilePicker | null;
  chat?: string;
  camera?: PhotoTaker | null;
  unseenBy?: string | null;
  onWantModels?(): () => void;
  onChangeModel?(): void;
  commands?: readonly SlashCommand[] | null;
  onWantCommands?(): void;
  initialText?: string;
  initialImages?: readonly PickedImage[];
  initialFiles?: readonly AttachedFile[];
  onDraft?(text: string, images: PickedImage[], files: AttachedFile[], dictated?: boolean): void;
  watchArrived?(listener: (arrived: Arrived<PickedImage>) => void): () => void;
  controls?: { model: ReactNode; effort: ReactNode; context: ReactNode; cost: ReactNode };
  holding?: boolean;
  initialNotes?: readonly string[];
  onNotesSaid?(): void;
  picks?: Picks<PickedImage>;
  prepend?: { id: number } | null;
  onPrepend?(): PutBack | null;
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
  disabled,
  working,
  onSend,
  onStop,
  onCloseTab,
  onReload,
  canReload = false,
  filePicker = systemFilePicker(),
  chat,
  camera = systemCamera(chat),
  unseenBy = null,
  onWantModels,
  onChangeModel,
  commands = null,
  onWantCommands,
  initialText = '',
  initialImages,
  initialFiles,
  onDraft,
  watchArrived,
  controls,
  initialNotes,
  onNotesSaid,
  picks: draftPicks,
  prepend,
  onPrepend,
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
  const { text, draft } = useComposerDraft(initialText, input);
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
  const [images, setImages] = useState<PickedImage[]>(() => [...(initialImages ?? [])]);
  const hasImages = images.length > 0;
  useEffect(() => {
    if (hasImages) return onWantModels?.();
  }, [hasImages, onWantModels]);
  const [files, showFiles] = useState<AttachedFile[]>(() => [...(initialFiles ?? [])]);
  const held = useRef(files);
  const setFiles = useCallback((change: (now: AttachedFile[]) => AttachedFile[]) => {
    held.current = change(held.current);
    showFiles(held.current);
  }, []);
  const [attaching, setAttaching] = useState(false);
  const reported = useRef({ text, images, files });
  useEffect(() => {
    if (reported.current.text === text && reported.current.images === images && reported.current.files === files) return;
    reported.current = { text, images, files };
    onDraft?.(text, images, files);
  }, [text, images, files, onDraft]);
  useLayoutEffect(
    () =>
      watchArrived?.((arrived) => {
        draft.edit(arrived.text);
        setImages((now) => now.filter((x) => !arrived.images.includes(x)));
        setFiles((now) => now.filter((x) => !arrived.files.includes(x)));
      }),
    [watchArrived, draft, setFiles],
  );
  const [sending, setSending] = useState(false);
  const going = useRef<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState(() => initialNotes?.join(' ') ?? '');
  const [cameraRefused, setCameraRefused] = useState(false);
  useEffect(() => {
    const back = prepend && onPrepend?.();
    if (!back) return;
    draft.edit((now) => joinTexts(back.text, now));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- taking it out of the queue is the side effect: it happens once
    if (back.images.length) setImages((now) => [...back.images.map(pickedAgain), ...now]);
    if (back.notes.length) setError(back.notes.join(' '));
  }, [prepend, onPrepend, draft]);
  useEffect(() => {
    if (initialNotes?.length) onNotesSaid?.();
  }, [initialNotes, onNotesSaid]);
  const [picks] = useState(() => draftPicks ?? new Picks<PickedImage>(discardPicked));
  const [preparing, setPreparing] = useState(picks.pending);
  useLayoutEffect(() => {
    const offs = [
      picks.subscribe(() => setPreparing(picks.pending())),
      picks.attach((picked) => {
        if (picked.images.length) setImages((now) => [...now, ...picked.images]);
        const fits = fitting(held.current, picked.files);
        if (fits.files.length) setFiles((now) => [...now, ...fits.files]);
        const errors = [...picked.errors, ...fits.errors];
        if (errors.length) setError((now) => [now, ...errors].filter(Boolean).join(' '));
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [picks, setFiles]);
  const [focused, setFocused] = useState(false);

  const openVoiceModels = useContext(OpenVoiceModelsContext);
  const dictation = useDictation({
    home: dictationHome,
    shown,
    inSight,
    shortcut: shown && !disabled,
    write: (words) => {
      const end = draft.text.length;
      if (draft.text.trim() === going.current) draft.select({ start: end, end });
      draft.dictate(words);
      onDraft?.(draft.text, reported.current.images, reported.current.files, true);
    },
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
  const blocked = mode === 'send' ? disabled || sending || empty || dictating || preparing : stopping;

  const send = async () => {
    const message = text.trim();
    if (empty || sending || disabled || holding || dictating || preparing || picks.pending()) return;
    setAttaching(false);
    if (closesTab(message)) {
      if (!onCloseTab) return setError(t('native.composer.no_tab_to_close'));
      draft.edit('');
      onDraft?.('', images, files);
      return onCloseTab();
    }
    const restart = !images.length && !files.length && reloads(message) ? onReload : undefined;
    const sent = images;
    const sentFiles = files;
    setSending(true);
    going.current = message;
    setError('');
    setCameraRefused(false);
    try {
      await (restart ? restart(message) : sentFiles.length ? onSend(message, sent, sentFiles) : onSend(message, sent));
      if (!watchArrived) {
        draft.edit((now) => (now.trim() === message ? '' : now));
        setImages((now) => now.filter((x) => !sent.includes(x)));
        setFiles((now) => now.filter((x) => !sentFiles.includes(x)));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    going.current = null;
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

  const attach = async (pick: () => Promise<ReadPicked<PickedImage> | null>) => {
    setAttaching(false);
    setError('');
    setCameraRefused(false);
    try {
      const read = await pick();
      if (read) await picks.add(read);
    } catch (e) {
      if (e instanceof CameraRefused) return setCameraRefused(true);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const attachImages = () => attach(pickImages);
  const attachFiles = (pick: FilePicker) => attach(() => pick(FILES_LIMIT - files.reduce((sum, file) => sum + file.size, 0)));
  const removeFile = (file: AttachedFile) => {
    file.remove();
    setFiles((now) => now.filter((x) => x !== file));
  };

  const { inputStyle: look } = useStyle();
  const kisses = useTypingKisses();
  const onText = (next: string) => {
    kisses.typed(text.length, next.length);
    draft.edit(next);
  };

  const edge = (rest: string) => (focused ? withAlpha(colors.accent, 0.45) : rest);

  const pictures = images.length ? (
    <View style={styles.thumbs} accessibilityLabel={t('native.composer.images_to_send')}>
      {images.map((img, i) => (
        <View key={i} style={styles.thumbBox}>
          <Image source={{ uri: img.uri }} accessibilityLabel={t('native.conversation.image_n', { n: i + 1 })} style={styles.thumb} />
          <Text style={styles.badge}>{`#${i + 1}`}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('session.composer.remove_image', i + 1)}
            onPress={() => setImages((now) => now.filter((x) => x !== img))}
            hitSlop={8}
            style={styles.remove}
          >
            <Glyph name="x" color={colors.fg} size={10} />
          </Pressable>
        </View>
      ))}
    </View>
  ) : null;

  const unseen = hasImages ? unseenBy : null;

  const thumbs = files.length ? (
    <>
      {pictures}
      <FileTiles files={files} onRemove={removeFile} />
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

  const choices = !!(camera || filePicker);
  const attachButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(choices ? 'session.submit.attach_prompt' : 'native.composer.attach_images')}
      accessibilityState={choices ? { disabled, expanded: attaching } : { disabled }}
      disabled={disabled}
      onPress={choices ? () => setAttaching((now) => !now) : attachImages}
      hitSlop={10}
      style={({ pressed }) => [styles.attach, pressed && styles.pressed, disabled && styles.off]}
    >
      {look === 'soft' ? <Ico name="plus" color={colors.muted} size={14} /> : <Glyph name="paperclip" color={colors.muted} size={14} />}
    </Pressable>
  );
  const chips = (
    <>
      {controls?.model}
      {controls?.effort}
      {todoChip}
    </>
  );
  const onAction = () => void (mode === 'stop' ? stop() : send());

  const mic = dictation.supported ? <MicButton dictation={dictation} disabled={disabled} /> : null;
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
          {controls?.cost}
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
          {controls?.cost ? <View style={[styles.segment, styles.tight, styles.segmentLeft]}>{controls.cost}</View> : null}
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
          {mic ? <View style={styles.onLine}>{mic}</View> : null}
          <View style={styles.onLine}>{action}</View>
        </View>
        <View style={[styles.row, styles.under]}>
          {chips}
          <View style={styles.spacer} />
          {controls?.context}
          {controls?.cost}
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
          {controls?.cost}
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
            {controls?.cost}
            {mic}
            {action}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.wrap, look === 'bar' && styles.wrapDocked, look === 'prompt' && styles.wrapStrip]}>
      {attaching && choices && !disabled ? (
        <AttachMenu onPhoto={camera ? () => void attach(camera) : undefined} onImages={() => void attachImages()} onFiles={filePicker ? () => void attachFiles(filePicker) : undefined} />
      ) : null}
      {matches.length ? <SlashMenu matches={matches} onPick={(name) => draft.edit(insertion(name))} /> : null}
      {error || cameraRefused || unseen || voiceNotice || preparing ? (
        <View style={(look === 'bar' || look === 'prompt') && styles.warningsInset}>
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          {preparing ? (
            <View style={styles.preparing}>
              <Text accessibilityLiveRegion="polite" style={styles.preparingText}>
                {t('native.composer.attaching')}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('native.composer.attaching_cancel')} onPress={picks.cancel} hitSlop={14}>
                <Text style={styles.preparingCancel}>{t('session.dialogs.cancel')}</Text>
              </Pressable>
            </View>
          ) : null}
          {cameraRefused ? <CameraRefusedLine /> : null}
          {unseen ? <ImagesUnseenLine model={unseen} onChange={onChangeModel} /> : null}
          {voiceNotice}
        </View>
      ) : null}
      {voiceLine}
      <View style={styles.box}>
        {behind}
        {body}
      </View>
    </View>
  );
}

const SOFT_ACTION = 28;

const styles = themed(() => StyleSheet.create({
  wrap: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 6 },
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
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumbBox: { width: 64, height: 64 },
  thumb: { width: 64, height: 64, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.borderStrong },
  badge: { position: 'absolute', left: 3, bottom: 3, paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden', fontFamily: type.monoFamily, fontSize: 10, color: colors.info, backgroundColor: colors.well },
  remove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.popover,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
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
  attach: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  spacer: { flex: 1, minWidth: 0 },
  actionBox: { width: ACTION, height: ACTION, flexShrink: 0 },
  action: { width: ACTION, height: ACTION, borderRadius: ACTION / 2, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: colors.accent },
  stop: { backgroundColor: colors.danger },
  square: { width: 9, height: 9, borderRadius: 2, backgroundColor: colors.well },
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
  under: { paddingHorizontal: 8 },
  soft: { gap: 4, paddingHorizontal: 8, paddingTop: 6, paddingBottom: 8, borderRadius: 20, borderWidth: 1, backgroundColor: colors.surface },
  softThumbs: { paddingHorizontal: 10, paddingTop: 8 },
  softText: { minHeight: 56, paddingHorizontal: 6, paddingTop: 6 },
  softRow: { paddingHorizontal: 2 },
  softBox: { width: SOFT_ACTION, height: SOFT_ACTION, flexShrink: 0 },
  softAction: { width: SOFT_ACTION, height: SOFT_ACTION, borderRadius: SOFT_ACTION / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fg },
  softBlocked: { opacity: 0.3 },
  preparing: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 },
  preparingText: { flexShrink: 1, color: colors.muted, fontSize: 12 },
  preparingCancel: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  error: { color: colors.danger, fontSize: 12, paddingHorizontal: 4 },
}));
