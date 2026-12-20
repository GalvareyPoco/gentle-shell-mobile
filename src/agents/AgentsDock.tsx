import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';

import { AgentActivity, elapsedText, ticking, type ActivityTask } from './activity';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { t, useLanguage, type TextKey } from '../i18n';
import { agentFigures, agentTally, isLiveAgent, modelEffort, SessionControls, type Subagent, type SubagentThread } from '../controls/controls';
import type { DesktopLink } from '../controls/desktopLink';
import { LIVE_POLL_MS, statusColor } from '../controls/sheets/SubagentsSheet';
import { useWriteCancel } from '../controls/useWriteCancel';
import { DesktopRequestError } from '../relay/desktop';
import { colors, radius, space, type } from '../theme';
import { Chip } from '../ui/Chip';
import { Ico } from '../ui/Lucide';
import { PulseDot } from '../ui/motion';
import { themed, useTheme } from '../theme/store';

const AGENTS_KEYS = {
  title: 'session.agents.title',
  empty: 'session.agents.empty.subagents',
  reading: 'session.agents.activity.reading',
  none: 'session.agents.activity.empty',
  gone: 'session.agents.activity.gone',
  unavailable: 'session.agents.activity.unavailable',
  failed: 'session.agents.activity.failed',
  back: 'session.agents.back_to_agents',
  stop: 'session.agents.stop',
  dropped: 'session.agents.thread.dropped',
  notShown: 'session.agents.thread.not_shown',
} as const satisfies Record<string, TextKey>;

export const AGENTS_TEXT: Readonly<Record<keyof typeof AGENTS_KEYS, string>> = Object.defineProperties(
  {} as Record<keyof typeof AGENTS_KEYS, string>,
  Object.fromEntries(Object.entries(AGENTS_KEYS).map(([name, key]) => [name, { enumerable: true, get: () => t(key) }])),
);

export interface Ticker {
  now(): number;
  every(fn: () => void, ms: number): () => void;
}

export const systemTicker: Ticker = {
  now: () => Date.now(),
  every: (fn, ms) => {
    const timer = setInterval(fn, ms);
    return () => clearInterval(timer);
  },
};

/** The widget's entry for each helper, by id, while the dock is shown, and the time they are drawn at: read again each second while one's time runs. */
function useActivity(link: Pick<DesktopLink, 'relay' | 'session'>, ids: readonly string[], ticker: Ticker): { byId: ReadonlyMap<string, ActivityTask>; now: number } {
  const [tasks, setTasks] = useState<readonly ActivityTask[]>([]);
  const [now, setNow] = useState(() => ticker.now());
  useEffect(() => {
    const live = new AgentActivity(link.relay, link.session);
    const off = live.subscribe(() => {
      setTasks(live.snapshot());
      setNow(ticker.now());
    });
    return () => {
      off();
      live.stop();
    };
  }, [link.relay, link.session, ticker]);
  const byId = useMemo(() => new Map(tasks.filter((t) => ids.includes(t.id)).map((t) => [t.id, t])), [tasks, ids]);
  const runs = [...byId.values()].some(ticking);
  useEffect(() => {
    if (!runs) return;
    return ticker.every(() => setNow(ticker.now()), 1000);
  }, [runs, ticker]);
  return { byId, now };
}

export function AgentsDock({
  link,
  ticker = systemTicker,
}: {
  link: Pick<DesktopLink, 'request' | 'command' | 'write' | 'commandWrite' | 'relay' | 'session'>;
  ticker?: Ticker;
}) {
  useTheme();
  useLanguage();
  const controls = useMemo(
    () =>
      new SessionControls({
        command: (c) => link.command(c),
        desktopRequest: (m, p) => link.request(m, p),
        // Writes are bounded (`DesktopLink.write`): never sent late, cancelled with the helper's view.
        desktopWrite: (m, p, o) => link.write(m, p, o),
        commandWrite: (c, o) => link.commandWrite(c, o),
      }),
    [link],
  );
  const state = useSyncExternalStore(controls.subscribe, controls.snapshot);
  const agents = state.agents.status === 'ok' ? state.agents.data : [];
  const active = agents.some(isLiveAgent);
  const [shown, setShown] = useState<string | null>(null);
  const ids = useMemo(() => (state.agents.status === 'ok' ? state.agents.data.map((a) => a.id) : []), [state.agents]);
  const { byId: live, now } = useActivity(link, ids, ticker);

  useEffect(() => {
    void controls.readAgents();
  }, [controls]);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => void controls.readAgents(), LIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [controls, active]);

  const helper = shown ? agents.find((a) => a.id === shown) : undefined;
  return (
    <View style={styles.fill}>
      <View style={styles.header}>
        <Ico name="users" color={colors.muted} size={14} />
        <Text accessibilityRole="header" style={styles.title}>
          {AGENTS_TEXT.title}
        </Text>
        <Text style={styles.summary} numberOfLines={1}>
          {state.agents.status === 'ok' ? agentTally(agents) : ''}
        </Text>
        {active ? <PulseDot color={colors.warning} size={6} label={t('native.agents.working')} /> : null}
      </View>
      {helper ? (
        <Activity controls={controls} helper={helper} task={live.get(helper.id)} now={now} onBack={() => setShown(null)} />
      ) : state.agents.status === 'ok' && agents.length === 0 ? (
        <View style={styles.empty}>
          <Ico name="bot" color={colors.faint} size={16} />
          <Text style={styles.muted}>{AGENTS_TEXT.empty}</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {agents.map((a) => {
            const task = live.get(a.id);
            const label = task?.label || null;
            return (
              <Pressable key={a.id} accessibilityRole="button" accessibilityLabel={label ? `${a.agent} ${label}` : a.agent} onPress={() => setShown(a.id)} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <View style={styles.line}>
                  <Dot helper={a} />
                  <Text style={styles.agent} numberOfLines={1}>
                    {a.agent}
                  </Text>
                  {label ? (
                    <Text style={styles.label} numberOfLines={1}>
                      {label}
                    </Text>
                  ) : null}
                </View>
                <Figures helper={a} task={task} now={now} />
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

function Dot({ helper }: { helper: Subagent }) {
  useTheme();
  useLanguage();
  const color = statusColor(helper.status);
  return helper.status === 'running' ? <PulseDot color={color} size={7} /> : <View style={[styles.dot, { backgroundColor: color }]} />;
}

function Figures({ helper, task, now }: { helper: Subagent; task: ActivityTask | undefined; now: number }) {
  useTheme();
  useLanguage();
  return (
    <View style={styles.figures}>
      <Text style={styles.model} numberOfLines={1}>
        {modelEffort(helper.model, helper.thinking) ?? ''}
      </Text>
      <Text style={styles.numbers}>{agentFigures(helper.tokens, helper.cost, task ? elapsedText(task, now) : null)}</Text>
    </View>
  );
}

/** A failed read keeps its kind, worded when drawn (a language switch rewords it). */
type ThreadRead = { status: 'reading' } | { status: 'ok'; thread: SubagentThread } | { status: 'failed'; why: 'gone' | 'unavailable' | 'failed' };

function Activity({ controls, helper, task, now, onBack }: { controls: SessionControls; helper: Subagent; task: ActivityTask | undefined; now: number; onBack(): void }) {
  useTheme();
  useLanguage();
  const [read, setRead] = useState<ThreadRead>({ status: 'reading' });
  const [stopping, setStopping] = useState(false);
  // Leaving the helper's view cancels a stop still waiting for the session.
  const cancel = useWriteCancel();
  const running = isLiveAgent(helper);
  const load = useCallback(
    (since?: number) =>
      controls.agentThread(helper.id, since).then(
        (thread) => setRead((was) => (since != null && thread.items.length === 0 && was.status === 'ok' ? was : { status: 'ok', thread })),
        (error: unknown) => {
          const code = error instanceof DesktopRequestError ? error.code : '';
          setRead({ status: 'failed', why: code === 'not_found' ? 'gone' : code === 'agents_unavailable' ? 'unavailable' : 'failed' });
        },
      ),
    [controls, helper.id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const version = read.status === 'ok' ? read.thread.version : undefined;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(version), LIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [running, load, version]);
  const stop = async () => {
    setStopping(true);
    try {
      await controls.cancelAgent(helper.id, cancel());
    } catch {
      // The list read next says how it stands.
    }
    await controls.readAgents();
    setStopping(false);
  };
  return (
    <View style={styles.fill}>
      <View style={styles.head}>
        <View style={styles.line}>
          <Pressable accessibilityRole="button" accessibilityLabel={AGENTS_TEXT.back} onPress={onBack} hitSlop={8} style={styles.back}>
            <Ico name="arrow-left" color={colors.muted} size={14} />
          </Pressable>
          <Dot helper={helper} />
          <Text style={[styles.agent, styles.grow]} numberOfLines={1}>
            {helper.agent}
          </Text>
          <Chip label={helper.status} color={statusColor(helper.status)} />
          {running ? (
            <Pressable accessibilityRole="button" accessibilityLabel={AGENTS_TEXT.stop} disabled={stopping} onPress={() => void stop()} style={styles.stop}>
              <Ico name="square" color={colors.warning} size={12} />
              <Text style={styles.stopText}>{AGENTS_TEXT.stop}</Text>
            </Pressable>
          ) : null}
        </View>
        {task?.label ? (
          <Text style={styles.headLabel} numberOfLines={1}>
            {task.label}
          </Text>
        ) : null}
        <Figures helper={helper} task={task} now={now} />
      </View>
      <ScrollView contentContainerStyle={styles.thread}>
        {read.status === 'reading' ? <Text style={styles.muted}>{AGENTS_TEXT.reading}</Text> : null}
        {read.status === 'failed' ? <Text style={styles.muted}>{AGENTS_TEXT[read.why]}</Text> : null}
        {read.status === 'ok' ? (
          <>
            {read.thread.dropped > 0 ? <Text style={styles.faint}>{`${read.thread.dropped} ${AGENTS_TEXT.dropped}`}</Text> : read.thread.truncated ? <Text style={styles.faint}>{AGENTS_TEXT.notShown}</Text> : null}
            {read.thread.items.length === 0 ? <Text style={styles.muted}>{AGENTS_TEXT.none}</Text> : null}
            {read.thread.items.map((item, i) =>
              item.kind === 'tool' ? (
                <View key={i} style={styles.tool}>
                  <Text style={[styles.toolName, { color: item.isError ? colors.danger : item.running ? colors.warning : colors.info }]} numberOfLines={2}>
                    {`${item.name} ${item.args}`}
                  </Text>
                  {item.output ? <Text style={styles.output}>{item.output}</Text> : null}
                </View>
              ) : (
                <Text key={i} style={item.kind === 'thinking' ? styles.thinking : item.kind === 'note' ? styles.note : styles.text}>
                  {item.text}
                </Text>
              ),
            )}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: 44, paddingHorizontal: space.inset, borderBottomWidth: 1, borderBottomColor: colors.border },
  title: { color: colors.fg, fontSize: 15, fontWeight: '600' },
  summary: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 12 },
  empty: { alignItems: 'center', gap: 8, paddingTop: 40, paddingHorizontal: space.section },
  muted: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  faint: { color: colors.faint, fontSize: 11 },
  list: { padding: space.gap, gap: 2 },
  row: { gap: 2, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radius.row },
  pressed: { backgroundColor: colors.surfaceHover },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  agent: { flexShrink: 1, color: colors.fg, fontSize: 13, fontFamily: type.monoFamily },
  label: { flex: 1, minWidth: 0, color: colors.muted, fontSize: 12 },
  headLabel: { paddingLeft: 28, color: colors.muted, fontSize: 12 },
  figures: { flexDirection: 'row', gap: 8, paddingLeft: 14, minWidth: 0 },
  model: { flex: 1, minWidth: 0, color: colors.info, fontSize: 11, fontFamily: type.monoFamily },
  numbers: { flexShrink: 0, color: colors.muted, fontSize: 11, fontFamily: type.monoFamily },
  head: { gap: 4, paddingHorizontal: 8, paddingVertical: 8 },
  back: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 8, borderRadius: 6, borderWidth: 1, borderColor: colors.border },
  stopText: { color: colors.warning, fontSize: 12 },
  thread: { paddingHorizontal: space.inset, paddingBottom: space.section, gap: 8 },
  text: { color: colors.fg, fontSize: 13, lineHeight: 19 },
  thinking: { color: colors.muted, fontSize: 13, fontStyle: 'italic' },
  note: { color: colors.faint, fontSize: 12 },
  tool: { gap: 4, padding: 8, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  toolName: { fontSize: 12, fontFamily: type.monoFamily },
  output: { color: colors.muted, fontSize: 11, fontFamily: type.monoFamily },
}));
