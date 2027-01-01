import * as Clipboard from 'expo-clipboard';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Keyboard, Platform, Pressable, StyleSheet, Text, View, type AccessibilityActionEvent, type PressableProps, type TextProps } from 'react-native';
import { GestureDetector, useLongPressGesture } from 'react-native-gesture-handler';

import { useT } from '../i18n';
import { asRead } from '../markdown/asRead';
import { colors, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from './BottomSheet';
import { OptionRow } from './OptionRow';
import { plainText } from './plainText';
import { SelectableText } from './SelectableText';
import { useOpenSheet } from './SheetHost';

const HIDE_MS = 50;
const HOLD_MS = 500;

interface Held {
  hold(): void;
  spoken: Pick<TextProps, 'accessibilityActions' | 'onAccessibilityAction'>;
}

const HeldContext = createContext<Held | null>(null);
const AnswerContext = createContext<string | null>(null);

export const AnswerText = AnswerContext.Provider;

export const useHeld = () => useContext(HeldContext);

export function HeldText(props: TextProps) {
  const held = useHeld();
  return <Text {...held?.spoken} {...props} />;
}

export interface CopyableProps extends Pick<PressableProps, 'testID' | 'accessible' | 'accessibilityRole' | 'accessibilityLabel' | 'accessibilityHint' | 'onPress' | 'style'> {
  text: string;
  markdown?: boolean;
  mono?: boolean;
  children: ReactNode;
}

export function Copyable({ text, markdown, mono, accessible = false, onPress, style, children, ...rest }: CopyableProps) {
  const t = useT();
  const answer = useContext(AnswerContext);
  const openSheet = useOpenSheet();
  const [inPlace, setInPlace] = useState<((close: () => void) => ReactNode) | null>(null);
  const held = useMemo<Held | null>(() => {
    const own = plainText(text);
    if (!own.trim()) return null;
    const all = answer === null ? own : plainText(answer);
    const whole = all.trim() === own.trim() ? undefined : all;
    const show = (selecting: boolean) => {
      Keyboard.dismiss();
      const draw = (close: () => void) => <TextSheet text={own} whole={whole} markdown={markdown} mono={mono} selecting={selecting} onClose={close} />;
      if (openSheet) openSheet(draw);
      else setInPlace(() => draw);
    };
    const run: Record<string, () => void> = {
      copy: () => void copy(own, t('session.view.copied')).catch(() => undefined),
      copyAnswer: () => void copy(all, t('session.view.copied')).catch(() => undefined),
      selectText: () => show(true),
    };
    return {
      hold: () => show(false),
      spoken: {
        accessibilityActions: [
          { name: 'copy', label: t('session.view.copy') },
          ...(whole === undefined ? [] : [{ name: 'copyAnswer', label: t('native.text.copy_whole') }]),
          { name: 'selectText', label: t('native.text.select') },
        ],
        onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => run[nativeEvent.actionName]?.(),
      },
    };
  }, [text, answer, markdown, mono, openSheet, t]);
  const holding = useLongPressGesture(
    useMemo(() => ({ minDuration: HOLD_MS, enabled: !!held, runOnJS: true, disableReanimated: true, onActivate: () => held?.hold() }), [held]),
  );
  const own = { accessible, focusable: accessible, ...(accessible ? held?.spoken : null), ...rest };
  return (
    <HeldContext.Provider value={held}>
      <GestureDetector gesture={holding}>
        {onPress ? (
          <Pressable {...own} onPress={onPress} style={style}>
            {children}
          </Pressable>
        ) : (
          <View {...own} collapsable={false} style={typeof style === 'function' ? style({ pressed: false }) : style}>
            {children}
          </View>
        )}
      </GestureDetector>
      {inPlace?.(() => setInPlace(null))}
    </HeldContext.Provider>
  );
}

async function copy(text: string, done: string): Promise<void> {
  await Clipboard.setStringAsync(text);
  AccessibilityInfo.announceForAccessibility(done);
}

function TextSheet({ text, whole, markdown, mono, selecting: began, onClose }: { text: string; whole?: string; markdown?: boolean; mono?: boolean; selecting: boolean; onClose(): void }) {
  useTheme();
  const t = useT();
  const [selecting, setSelecting] = useState(began);
  const shown = useMemo(() => (selecting && markdown ? asRead(text) : text), [selecting, markdown, text]);
  const [failed, setFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onClose, HIDE_MS);
    return () => clearTimeout(timer);
  }, [leaving, onClose]);
  const close = () => (selecting && Platform.OS === 'android' ? setLeaving(true) : onClose());
  const take = (what: string) => void copy(what, t('session.view.copied')).then(onClose, () => setFailed(true));
  return (
    <BottomSheet title={t(selecting ? 'native.text.select' : 'native.text.title')} onClose={close}>
      {selecting ? (
        <SelectableText text={shown} mono={mono} leaving={leaving} />
      ) : (
        <>
          <OptionRow icon="copy" label={t('session.view.copy')} onPress={() => take(text)} />
          {whole === undefined ? null : <OptionRow icon="file-text" label={t('native.text.copy_whole')} onPress={() => take(whole)} />}
          <OptionRow icon="text-cursor" label={t('native.text.select')} onPress={() => setSelecting(true)} />
          {failed ? (
            <Text accessibilityRole="alert" style={styles.failed}>
              {t('native.text.copy_failed')}
            </Text>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  failed: { color: colors.danger, fontSize: type.tab },
}));
