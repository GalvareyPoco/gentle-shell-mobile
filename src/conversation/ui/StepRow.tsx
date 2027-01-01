import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useLanguage, useT, type Translate } from '../../i18n';
import { Markdown } from '../../markdown/Markdown';
import { card, codeSize, colors, motion, type, well, withAlpha } from '../../theme';
import { Glyph, type GlyphName } from '../../theme/Glyph';
import { Copyable, HeldText } from '../../ui/Copyable';
import { Reading } from '../../ui/Reading';
import { stoppedColor, stoppedTitle, stoppedWord } from '../../ui/states';
import { formatDuration } from '../display';
import { endedEarly, stepOpenByDefault, type StepKind } from '../steps';
import type { CustomItem, ShellItem, ToolItem, ToolStatus, TranscriptImage } from '../types';
import { cardHead, commandLanguage } from '../tools';
import { customLook, firstLine, type Tone } from './format';
import { TranscriptPicture } from './RefImage';
import { useExpanded } from './hooks';
import { themed, useTheme } from '../../theme/store';

const COMMAND_TOOLS = new Set(['bash', 'bash_background', 'monitor', 'codemode']);
const INPUT_LINES = 6;
const DIFF_LINES = 12;
const OUTPUT_LINES = 8;

export function toolGlyph(name: string): GlyphName {
  if (COMMAND_TOOLS.has(name)) return 'code-xml';
  switch (name) {
    case 'read':
      return 'file-text';
    case 'edit':
    case 'write':
      return 'file-pen';
    case 'grep':
    case 'find':
      return 'search';
    case 'ls':
      return 'folder';
    case 'todo':
      return 'list-todo';
    case 'screen':
      return 'monitor';
  }
  if (name.startsWith('subagent')) return 'users';
  if (name.startsWith('web') || name.includes('fetch') || name.includes('browser') || name.includes('search')) return 'globe';
  return 'wrench';
}

export function kindGlyph(kind: StepKind): GlyphName {
  return ({ read: 'file-text', search: 'search', edit: 'file-pen', command: 'code-xml', delegate: 'users', web: 'globe', other: 'wrench' } as const)[kind];
}

export function glyphTone(glyph: GlyphName): string {
  switch (glyph) {
    case 'code-xml':
      return colors.champagne;
    case 'file-text':
    case 'search':
    case 'folder':
      return colors.info;
    case 'file-pen':
      return colors.teal;
    case 'users':
      return colors.purple;
    case 'globe':
      return colors.accent;
    default:
      return colors.muted;
  }
}

interface Spec {
  glyph: GlyphName;
  title: string;
  subject: string;
  chip: string | null;
  added: number | null;
  removed: number | null;
  input: { text: string; diff: boolean } | null;
  output: string;
  status: ToolStatus;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : '');

function specOf(item: ToolItem | ShellItem, t: Translate): Spec {
  if (item.kind === 'shell') {
    return { glyph: 'code-xml', title: t('session.view.shell'), subject: '', chip: commandLanguage(item.command), added: null, removed: null, input: { text: item.command, diff: false }, output: item.output, status: item.status };
  }
  const a = item.args || {};
  const { title, subject, chip, added, removed } = cardHead(item);
  const diff = item.name === 'edit' && typeof (item.details as { diff?: unknown } | null)?.diff === 'string' ? ((item.details as { diff: string }).diff) : null;
  const input =
    item.name === 'bash' || item.name === 'bash_background' || item.name === 'monitor'
      ? str(a.command) && { text: str(a.command), diff: false }
      : item.name === 'codemode'
        ? (str(a.code) || str(a.command)) && { text: str(a.code) || str(a.command), diff: false }
        : item.name === 'write'
          ? str(a.content) && { text: str(a.content), diff: false }
          : diff
            ? { text: diff, diff: true }
            : null;
  const output = (item.name === 'edit' || item.name === 'write') && input && !endedEarly(item.status) ? '' : item.output;
  return { glyph: toolGlyph(item.name), title, subject, chip, added, removed, input: input || null, output, status: item.status };
}

function Breathing({ children }: { children: React.ReactNode }) {
  useTheme();
  const reduced = useReducedMotion();
  const o = useSharedValue<number>(1);
  useEffect(() => {
    if (reduced) return;
    o.value = withRepeat(withTiming(motion.pulse.min, { duration: motion.pulse.period / 2, easing: Easing.inOut(Easing.sin) }), -1, true);
    return () => cancelAnimation(o);
  }, [reduced, o]);
  const animated = useAnimatedStyle(() => ({ opacity: o.value }));
  return <Animated.View style={reduced ? null : animated}>{children}</Animated.View>;
}

function StepLine({
  spec,
  label,
  duration,
  fold,
  header,
}: {
  spec: Spec;
  label: string;
  duration: number | null;
  fold: { open: boolean; toggle(): void } | null;
  header?: 'card';
}) {
  useTheme();
  const failed = spec.status === 'failed';
  const icon = <Glyph name={failed ? 'circle-x' : spec.glyph} color={failed ? colors.danger : glyphTone(spec.glyph)} size={14} />;
  const cardHead = header === 'card';
  const body = (
    <>
      {spec.status === 'running' ? <Breathing>{icon}</Breathing> : icon}
      <Text numberOfLines={1} style={[styles.title, cardHead && styles.cardTitle]}>
        {spec.title}
      </Text>
      {spec.chip ? (
        <View style={styles.chip}>
          <Text style={styles.chipText}>{spec.chip}</Text>
        </View>
      ) : null}
      <Text numberOfLines={1} style={[styles.subject, cardHead && { color: colors.muted }]}>
        {spec.subject}
      </Text>
      {spec.added != null ? <Text style={[styles.mono12, { color: colors.success }]}>{`+${spec.added}`}</Text> : null}
      {spec.removed != null ? <Text style={[styles.mono12, { color: colors.danger }]}>{`−${spec.removed}`}</Text> : null}
      {duration != null && duration >= 50 ? <Text style={styles.time}>{formatDuration(duration)}</Text> : null}
      {fold ? <Glyph name={fold.open ? 'chevron-up' : 'chevron-down'} color={colors.faint} size={12} /> : null}
    </>
  );
  if (!fold) return <View style={styles.line}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: fold.open }}
      onPress={fold.toggle}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      {body}
    </Pressable>
  );
}

export function StepRow({ item }: { item: ToolItem | ShellItem }) {
  useTheme();
  const t = useT();
  const [toggled, toggle] = useExpanded(item.key);
  const spec = specOf(item, t);
  const label = [spec.title, spec.subject, item.status === 'stopped' ? stoppedWord(t) : item.status].filter(Boolean).join(', ');
  const duration = item.kind === 'tool' ? item.durationMs : null;
  const byDefault = stepOpenByDefault(item);
  const open = byDefault === null ? true : byDefault !== toggled;
  if (!open) return <Reading><StepLine spec={spec} label={label} duration={duration} fold={{ open: false, toggle }} /></Reading>;
  return (
    <View style={styles.card}>
      <StepLine
        spec={spec}
        label={label}
        duration={item.kind === 'shell' ? null : duration}
        fold={item.kind === 'shell' ? null : { open: true, toggle }}
        header={item.kind === 'shell' ? 'card' : undefined}
      />
      {spec.input ? (
        <View style={styles.inputPad}>
          <CodeWell id={`${item.key}/input`} text={spec.input.text} diff={spec.input.diff} />
        </View>
      ) : null}
      {spec.output.trim() && (item.kind === 'shell' || COMMAND_TOOLS.has(item.name) || item.status !== 'done' || toggled) ? (
        <Output id={`${item.key}/output`} text={spec.output} />
      ) : null}
      {item.kind === 'tool' && item.images.length ? <Shots images={item.images} /> : null}
      <Footer status={item.status} duration={duration} />
    </View>
  );
}

function CodeWell({ id, text, diff }: { id: string; text: string; diff: boolean }) {
  useTheme();
  const t = useT();
  const [open, toggle] = useExpanded(id);
  const lines = text.replace(/\n+$/, '').split('\n');
  const max = diff ? DIFF_LINES : INPUT_LINES;
  const shown = lines.slice(0, open ? 400 : max);
  const more = lines.length - max;
  return (
    <Copyable text={text} mono style={styles.well}>
      <View style={styles.wellLines}>
        {shown.map((line, i) => (
          <HeldText
            key={i}
            style={[
              styles.code,
              diff && line.startsWith('+') && { color: colors.success, backgroundColor: withAlpha(colors.success, 0.08) },
              diff && line.startsWith('-') && { color: colors.danger, backgroundColor: withAlpha(colors.danger, 0.08) },
            ]}
          >
            {line || ' '}
          </HeldText>
        ))}
      </View>
      {more > 0 ? <FoldToggle label={open ? t('session.cards.show_less') : `${more} ${t('session.cards.more_lines')}`} up={open} open={open} onPress={toggle} /> : null}
    </Copyable>
  );
}

function Output({ id, text }: { id: string; text: string }) {
  useTheme();
  const t = useT();
  const [open, toggle] = useExpanded(id);
  const lines = text.replace(/\n+$/, '').split('\n');
  const max = open ? 200 : OUTPUT_LINES;
  const hidden = Math.max(0, lines.length - max);
  const more = lines.length - OUTPUT_LINES;
  return (
    <Copyable text={text} mono style={styles.output}>
      {more > 0 ? <FoldToggle label={open ? t('session.view.show_fewer_lines') : `${more} ${t('session.view.earlier_lines')}`} up={!open} open={open} onPress={toggle} /> : null}
      <View style={styles.outputLines}>
        {open && hidden > 0 ? <Text style={[styles.outText, { color: colors.faint }]}>{`… ${hidden} ${t('session.view.earlier_lines_not_shown')}`}</Text> : null}
        <HeldText accessibilityLabel={t('session.usage.output')} style={styles.outText}>
          {lines.slice(-max).join('\n')}
        </HeldText>
      </View>
    </Copyable>
  );
}

function FoldToggle({ label, up, open, onPress }: { label: string; up: boolean; open: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={onPress} hitSlop={6} style={styles.fold}>
      <Text style={styles.foldText}>{label}</Text>
      <Glyph name={up ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={12} />
    </Pressable>
  );
}

function Footer({ status, duration }: { status: ToolStatus; duration: number | null }) {
  useTheme();
  const t = useT();
  const [glyph, label, color] = {
    running: [null, t('session.view.running'), colors.info] as const,
    done: ['check', t('session.view.done'), colors.success] as const,
    failed: ['x', t('session.view.failed'), colors.danger] as const,
    stopped: [null, stoppedTitle(t), stoppedColor()] as const,
  }[status];
  return (
    <View style={styles.footer}>
      {glyph ? <Glyph name={glyph} color={color} size={12} /> : null}
      <Text style={[styles.footerText, { color }]}>{label}</Text>
      {duration != null && duration >= 50 ? <Text style={styles.time}>{formatDuration(duration)}</Text> : null}
    </View>
  );
}

function Shots({ images }: { images: TranscriptImage[] }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.shots} accessibilityLabel={t('native.conversation.images')}>
      {images.map((img, i) => (
        <TranscriptPicture key={i} image={img} label={t('native.conversation.image_n', { n: i + 1 })} style={styles.shot} placeholder={[styles.shot, styles.shotRef]} />
      ))}
    </View>
  );
}

const TONE: Record<Tone, string> = themed(() => ({ ok: colors.success, bad: colors.danger, info: colors.info, warn: colors.warning, '': colors.muted }));

export function CustomRow({ item }: { item: CustomItem }) {
  useTheme();
  useLanguage();
  const [open, toggle] = useExpanded(item.key);
  const look = customLook(item);
  const label = [look.title, look.badge].filter(Boolean).join(', ');
  const line = (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} onPress={toggle} style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
      <View style={[styles.dot, { backgroundColor: TONE[look.tone] }]} />
      <Text numberOfLines={1} style={styles.title}>
        {look.title}
      </Text>
      <Text numberOfLines={1} style={styles.subject}>
        {firstLine(item.text, 160)}
      </Text>
      {look.badge ? <Text style={[styles.mono12, { color: TONE[look.tone] }]}>{look.badge}</Text> : null}
      <Glyph name={open ? 'chevron-up' : 'chevron-down'} color={colors.faint} size={12} />
    </Pressable>
  );
  if (!open) return line;
  const lines = item.text.replace(/\n+$/, '').split('\n');
  return (
    <View style={styles.card}>
      {line}
      <View style={styles.customBody}>
        {look.body === 'markdown' ? (
          <Markdown text={item.text} />
        ) : (
          <Copyable text={item.text} mono>
            <HeldText style={styles.outText}>{(look.body === 'tail' ? lines.slice(-400) : lines.slice(0, 400)).join('\n')}</HeldText>
          </Copyable>
        )}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  chip: { flexShrink: 0, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: `${colors.info}26` },
  chipText: { color: colors.info, fontSize: 11 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 36, borderRadius: 8 },
  pressed: { backgroundColor: colors.surfaceHover },
  title: { flexShrink: 1, maxWidth: '55%', color: colors.muted, fontSize: 13 },
  cardTitle: { color: colors.champagne, fontWeight: '600' },
  subject: { flex: 1, minWidth: 0, color: colors.faint, fontFamily: type.monoFamily, fontSize: codeSize(12) },
  mono12: { fontFamily: type.monoFamily, fontSize: codeSize(12) },
  time: { color: colors.faint, fontFamily: type.monoFamily, fontSize: codeSize(11) },
  dot: { width: 7, height: 7, borderRadius: 4 },
  card: { ...card(), overflow: 'hidden' },
  inputPad: { paddingHorizontal: 12, paddingBottom: 8 },
  well: { ...well(), overflow: 'hidden' },
  wellLines: { paddingVertical: 8 },
  code: { paddingHorizontal: 12, color: colors.fg, fontFamily: type.monoFamily, fontSize: codeSize(12), lineHeight: codeSize(18) },
  output: { paddingTop: 6, paddingBottom: 4 },
  outputLines: { paddingHorizontal: 12, paddingVertical: 4 },
  outText: { color: colors.muted, fontFamily: type.monoFamily, fontSize: codeSize(12), lineHeight: codeSize(18) },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 2, alignSelf: 'flex-start' },
  foldText: { color: colors.muted, fontSize: 11 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6 },
  footerText: { fontSize: 12 },
  shots: { gap: 8, paddingHorizontal: 12, paddingBottom: 8 },
  shot: { width: '100%', height: 200, maxHeight: 360, borderRadius: 8, borderWidth: 1, borderColor: colors.borderStrong, resizeMode: 'contain', backgroundColor: colors.well },
  shotRef: { alignItems: 'center', justifyContent: 'center' },
  customBody: { paddingHorizontal: 12, paddingBottom: 10 },
}));
