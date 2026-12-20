import { Component, type ReactNode, useContext, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { t as tNow, useT } from '../i18n';
import { alpha, colors, radius, space, type } from '../theme';
import { Icon } from '../ui/Icon';
import { askText, type AskSubject } from './ask';
import type { OnEvent } from './events';
import { useHtmlRenderer } from './HtmlRenderer';
import { ChartView } from './kinds/ChartView';
import { ChecklistView } from './kinds/ChecklistView';
import { DiagramView } from './kinds/DiagramView';
import { ErdView } from './kinds/ErdView';
import { FormView } from './kinds/FormView';
import { HtmlView, type RenderHtml } from './kinds/HtmlView';
import { KanbanView } from './kinds/KanbanView';
import { ReviewView } from './kinds/ReviewView';
import { SequenceView } from './kinds/SequenceView';
import { StateView } from './kinds/StateView';
import { TableView } from './kinds/TableView';
import { TimelineView } from './kinds/TimelineView';
import { type GenUiSurface, kindName, parseSurface, WIDE_KINDS } from './types';
import { createDraft, DraftContext } from './ui/Details';
import { ErrorText, ManagedSend, SmallButton, styles as parts, type SurfaceSendState } from './ui/parts';
import { themed, useTheme } from '../theme/store';

export interface SurfaceProps {
  surface: unknown;
  onEvent?: OnEvent;
  renderHtml?: RenderHtml;
  status?: SurfaceSendState;
  onRetry?: () => void;
  onAsk?: (text: string) => void;
}

interface KindViewProps {
  surface: GenUiSurface;
  onEvent?: OnEvent;
  onAsk?: (subject: AskSubject) => void;
  full?: boolean;
  renderHtml?: RenderHtml;
}

function KindView({ surface: s, onEvent, onAsk, full, renderHtml }: KindViewProps) {
  useTheme();
  switch (s.kind) {
    case 'diagram':
      return <DiagramView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'sequence':
      return <SequenceView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'erd':
      return <ErdView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'state':
      return <StateView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'timeline':
      return <TimelineView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'table':
      return <TableView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'form':
      return <FormView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'checklist':
      return <ChecklistView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'kanban':
      return <KanbanView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'chart':
      return <ChartView surface={s} onAsk={onAsk} full={full} />;
    case 'review':
      return <ReviewView surface={s} onEvent={onEvent} onAsk={onAsk} full={full} />;
    case 'html':
      return <HtmlView surface={s} onAsk={onAsk} full={full} renderHtml={renderHtml} />;
  }
}

/** A view that throws while drawing reads as a line, as the reference's `try`. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <Text style={styles.line}>{tNow('native.genui.undrawn')}</Text> : this.props.children;
  }
}

export function ErrorCard({ error }: { error: string }) {
  useTheme();
  const t = useT();
  return (
    <View style={[styles.card, styles.errorCard]} accessibilityRole="alert">
      <View style={styles.caption}>
        <Icon name="error" color={colors.error} size={16} />
        <Text style={styles.title}>{t('native.genui.unshown')}</Text>
      </View>
      <Text style={styles.line}>{error}</Text>
    </View>
  );
}

function SendFooter({ status, onRetry }: { status: SurfaceSendState; onRetry?: () => void }) {
  useTheme();
  const t = useT();
  switch (status.state) {
    case 'sending':
      return <Text style={parts.meta}>{t('native.genui.sending')}</Text>;
    case 'waiting':
      return <Text style={parts.meta}>{t('native.genui.waiting')}</Text>;
    case 'failed':
      return (
        <View style={styles.failed}>
          <ErrorText text={status.error} />
          {onRetry ? <SmallButton label={t('genui.panel.retry')} accessibilityLabel={t('native.genui.retry_sending')} onPress={onRetry} /> : null}
        </View>
      );
    default:
      return null;
  }
}

export function Surface({ surface, onEvent, renderHtml: ownHtml, status, onRetry, onAsk }: SurfaceProps) {
  useTheme();
  const t = useT();
  const parsed = useMemo(() => parseSurface(surface), [surface]);
  const [full, setFull] = useState(false);
  const provided = useHtmlRenderer();
  const renderHtml = ownHtml ?? provided;
  const insets = useContext(SafeAreaInsetsContext);
  const draftKey = parsed.ok ? `${parsed.surface.id}:${parsed.surface.version}` : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const draft = useMemo(() => createDraft(), [draftKey]);
  if (!parsed.ok) return <ErrorCard error={parsed.error} />;
  const s = parsed.surface;
  const name = kindName(s.kind);
  const title = s.title || name;
  const wide = WIDE_KINDS.has(s.kind) && (s.kind !== 'html' || !!renderHtml);
  const send = s.closed ? undefined : onEvent;
  const ask = onAsk
    ? (subject: AskSubject) => {
        setFull(false);
        onAsk(askText(s.kind, { title: s.title, id: s.id }, subject));
      }
    : undefined;
  // A new version is a new view: local edits, a submitted form's lock and a pending send all start
  // over from the agent's spec.
  const key = `${s.id}:${s.version}`;
  const safe = { paddingTop: insets?.top ?? 0, paddingBottom: insets?.bottom ?? 0, paddingLeft: insets?.left ?? 0, paddingRight: insets?.right ?? 0 };
  return (
    <ManagedSend.Provider value={status ?? null}>
      <DraftContext.Provider value={draft}>
      <GestureHandlerRootView style={[styles.card, s.closed && styles.closed]}>
        <View style={styles.caption}>
          <Text style={styles.kind}>{name}</Text>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {s.closed ? <Text style={styles.kind}>{t('native.genui.closed')}</Text> : null}
          {wide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('native.genui.open_full', { title })}
              onPress={() => setFull(true)}
              style={({ pressed }) => [styles.expand, pressed && styles.pressed]}
            >
              <Text style={styles.expandText}>⤢</Text>
            </Pressable>
          ) : null}
        </View>
        <Guard key={key}>
          <KindView surface={s} onEvent={send} onAsk={ask} renderHtml={renderHtml} />
        </Guard>
        {wide ? (
          <Modal visible={full} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setFull(false)}>
            <GestureHandlerRootView testID="genui-full-screen" style={[styles.sheet, safe]}>
              <View style={styles.sheetHead}>
                <Text style={styles.kind}>{name}</Text>
                <Text style={styles.title} numberOfLines={1}>
                  {title}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('native.genui.close_full')}
                  onPress={() => setFull(false)}
                  style={({ pressed }) => [styles.expand, pressed && styles.pressed]}
                >
                  <Icon name="x" color={colors.fg} size={18} />
                </Pressable>
              </View>
              <View style={styles.sheetBody}>
                <Guard key={key}>
                  <KindView surface={s} onEvent={send} onAsk={ask} full renderHtml={renderHtml} />
                </Guard>
              </View>
            </GestureHandlerRootView>
          </Modal>
        ) : null}
        {status && !s.closed ? <SendFooter status={status} onRetry={onRetry} /> : null}
      </GestureHandlerRootView>
      </DraftContext.Provider>
    </ManagedSend.Provider>
  );
}

const styles = themed(() => StyleSheet.create({
  card: {
    gap: space.gap,
    padding: space.inset,
    borderRadius: radius.panel,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.edge,
  },
  closed: { opacity: 0.7 },
  errorCard: { borderColor: alpha(colors.error, 0.4) },
  caption: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 28 },
  kind: { color: colors.accent, fontSize: type.group, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { flexShrink: 1, color: colors.fg, fontWeight: '600', fontSize: type.body },
  line: { color: colors.muted, fontSize: type.tab },
  expand: { marginLeft: 'auto', width: 44, height: 44, borderRadius: radius.row, alignItems: 'center', justifyContent: 'center' },
  expandText: { color: colors.muted, fontSize: 18 },
  pressed: { backgroundColor: colors.hover },
  sheet: { flex: 1, backgroundColor: colors.bg },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.gap,
    paddingHorizontal: space.inset,
    borderBottomWidth: 1,
    borderBottomColor: colors.edge,
  },
  sheetBody: { flex: 1 },
  failed: { gap: space.gap },
}));
