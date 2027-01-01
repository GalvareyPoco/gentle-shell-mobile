import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../i18n';
import { useMachine } from '../../machines/useMachine';
import { assignmentRun, deleteBot, getDaily, listAssignments, listBots, submitAssignment } from '../../relay/bots';
import { newSubmissionId, type RelayClient } from '../../relay/client';
import type { AssignmentRun, BotAssignment } from '../../relay/tools';
import { card, colors, field, space, touch, type } from '../../theme';
import { Button, EmptyState, styles as common } from '../../ui/common';
import { FormScrollView } from '../../ui/FormScrollView';
import { ConfirmSheet } from '../../ui/ConfirmSheet';
import { Icon } from '../../ui/Icon';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { Pill } from '../../ui/StatePill';
import { useAsync } from '../../ui/useAsync';
import { VISIBLE_ASSIGNMENTS, assignmentStatus, dailySummary, startable, textProblem, type LocalRun } from '../model';
import { DailySheet } from './DailySheet';
import { Replies } from './Replies';
import { themed, useTheme } from '../../theme/store';

export interface BotScreenProps {
  machineId: string;
  botId: string;
  onDeleted(): void;
  onOpenSession?(sessionId: string): void;
}

export function BotScreen({ machineId, botId, onDeleted, onOpenSession }: BotScreenProps) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="botDefinitions" unavailable={t('bots.note.unavailable')} icon="agents">
      {(client, name) => <Bot machineId={machineId} client={client} machineName={name} botId={botId} onDeleted={onDeleted} onOpenSession={onOpenSession} />}
    </MachineGate>
  );
}

function Bot({ machineId, client, machineName, botId, onDeleted, onOpenSession }: BotScreenProps & { client: RelayClient; machineName: string }) {
  useTheme();
  const t = useT();
  const { capabilities, view } = useMachine(machineId);
  const [showAll, setShowAll] = useState(false);
  const bot = useAsync(async () => (await listBots(client)).find((b) => b.id === botId) ?? null, [client, botId]);
  const history = useAsync(async () => (capabilities.botAssignments ? listAssignments(client, botId) : null), [client, botId, capabilities.botAssignments]);
  const daily = useAsync(async () => (capabilities.botActivations ? getDaily(client, botId) : null), [client, botId, capabilities.botActivations]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendNote, setSendNote] = useState('');
  const pending = useRef<{ text: string; id: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [dailyOpen, setDailyOpen] = useState(false);
  const [confirmed, setConfirmed] = useState<Record<string, AssignmentRun>>({});
  const [local, setLocal] = useState<Record<string, LocalRun>>({});
  const [tapped, setTapped] = useState<ReadonlySet<string>>(new Set());
  const launch = useRef<string | null>(null);
  const asked = useRef(new Set<string>());
  const runsOnline = capabilities.botAssignmentRuns;
  const runOf = (id: string): AssignmentRun | undefined => confirmed[id] ?? history.data?.runs[id];

  const settle = (assignmentId: string, run: AssignmentRun) => {
    asked.current.delete(assignmentId);
    setConfirmed((now) => ({ ...now, [assignmentId]: run }));
    setLocal(({ [assignmentId]: _gone, ...rest }) => rest);
  };

  const start = async (assignmentId: string) => {
    if (asked.current.has(assignmentId) || !startable(runOf(assignmentId), runsOnline)) return;
    asked.current.add(assignmentId);
    setLocal((now) => ({ ...now, [assignmentId]: { kind: 'pending' } }));
    try {
      settle(assignmentId, await assignmentRun(client, botId, assignmentId, true));
    } catch (error) {
      const reason = error instanceof Error && 'kind' in error && error.kind === 'host' ? error.message : null;
      setLocal((now) => ({ ...now, [assignmentId]: { kind: 'unconfirmed', reason } }));
    }
  };

  const startNow = (assignmentId: string) => {
    setTapped((now) => new Set(now).add(assignmentId));
    void start(assignmentId);
  };

  const historyData = history.data;
  useEffect(() => {
    if (!historyData) return;
    const reported = Object.keys(historyData.runs).filter((id) => !(asked.current.has(id) && local[id]?.kind === 'pending'));
    if (reported.length) {
      for (const id of reported) asked.current.delete(id);
      setConfirmed((now) => {
        const next = { ...now };
        for (const id of reported) delete next[id];
        return next;
      });
      setLocal((now) => {
        const next = { ...now };
        for (const id of reported) if (next[id]?.kind === 'unconfirmed') delete next[id];
        return next;
      });
    }
    const submission = launch.current;
    const made = submission ? historyData.assignments.find((a) => a.submissionId === submission) : undefined;
    if (!made) return;
    launch.current = null;
    if (startable(historyData.runs[made.id], runsOnline)) void start(made.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per list read
  }, [historyData]);

  if (bot.error) return <EmptyState icon="agents" title={t('bots.list_failed')} body={bot.error} action={<Button label={t('session.view.try_again')} onPress={bot.reload} />} />;
  if (bot.loading && !bot.data) {
    return (
      <View style={[common.screen, styles.status]}>
        <Spinner color={colors.muted} size={14} />
        <Text style={styles.muted}>{t('bots.loading')}</Text>
      </View>
    );
  }
  if (!bot.data) return <EmptyState icon="agents" title={t('bots.not_found')} body={machineName} />;
  const me = bot.data;

  const submit = async () => {
    const problem = textProblem(text);
    if (problem) return setSendNote(problem);
    if (sending) return;
    if (pending.current?.text !== text) pending.current = { text, id: newSubmissionId() };
    setSending(true);
    setSendNote('');
    try {
      const submission = pending.current.id;
      const made = await submitAssignment(client, botId, text, submission);
      pending.current = null;
      if (runsOnline) launch.current = made.submissionId || submission;
      setText('');
      history.reload();
    } catch (error) {
      const unconfirmed = error instanceof Error && 'kind' in error && (error.kind === 'timeout' || error.kind === 'closed');
      setSendNote(unconfirmed ? t('native.bots.maybe_queued') : t('bots.assignments.rejected'));
    }
    setSending(false);
  };

  const remove = async () => {
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await deleteBot(client, botId);
      setDeleting(false);
      onDeleted();
    } catch (error) {
      setDeleteError(t('native.bots.not_deleted', { error: error instanceof Error ? error.message : String(error) }));
    }
    setDeleteBusy(false);
  };

  const all: BotAssignment[] = [...(history.data?.assignments ?? [])].reverse();
  const assignments = showAll ? all : all.slice(0, VISIBLE_ASSIGNMENTS);
  const sessionState = (id: string | null | undefined) => (id ? view?.sessions.find((s) => s.id === id)?.state : undefined);
  return (
    <View style={common.screen}>
      <FormScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.info}>
          <Text style={styles.title}>{me.name}</Text>
          <Text style={styles.cwd} numberOfLines={1} ellipsizeMode="head">{`${me.cwd} · ${machineName}`}</Text>
          <Text style={styles.instructions} numberOfLines={4}>
            {me.instructions}
          </Text>
        </View>
        {capabilities.botActivations ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('bots.daily.title')}
            onPress={() => setDailyOpen(true)}
            style={({ pressed }) => [styles.daily, pressed && { backgroundColor: colors.surfaceHover }]}
          >
            <Icon name="gauge" color={colors.accent} size={16} />
            <View style={{ flex: 1 }}>
              <Text style={styles.dailyTitle}>{t('bots.daily.title')}</Text>
              <Text style={styles.muted}>{daily.error ? t('native.bots.daily_failed') : daily.data ? dailySummary(daily.data.daily) : t('bots.daily.loading')}</Text>
            </View>
            <Icon name="chev" color={colors.faint} size={14} />
          </Pressable>
        ) : null}
        {!capabilities.botAssignments ? (
          <Text style={styles.muted}>{t('bots.assignments.unavailable')}</Text>
        ) : history.error ? (
          <View style={styles.status}>
            <Text style={styles.error}>{t('native.bots.assignments_failed')}</Text>
            <Button label={t('session.view.try_again')} onPress={history.reload} />
          </View>
        ) : !history.data ? (
          <Text style={styles.muted}>{t('bots.assignments.loading')}</Text>
        ) : assignments.length === 0 ? (
          <Text style={styles.muted}>{t('native.bots.no_assignments')}</Text>
        ) : (
          assignments.map((a) => {
            const run = runOf(a.id);
            const status = assignmentStatus(run, sessionState(run?.sessionId), runsOnline, local[a.id]);
            const session = runsOnline && run?.state === 'delivered' && run.sessionAvailable && run.sessionId ? run.sessionId : null;
            const label = `${a.text}, ${status.label}`;
            const head = (
              <View style={styles.cardHead}>
                <Text testID="assignment-text" style={styles.text}>
                  {a.text}
                </Text>
                <Pill tone={status.tone} label={status.label} />
                {status.reason ? <Text style={styles.muted}>{status.reason}</Text> : null}
              </View>
            );
            return (
              <View key={a.id} style={styles.card}>
                {session && onOpenSession ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => onOpenSession(session)} style={({ pressed }) => [pressed && { opacity: 0.7 }]}>
                    {head}
                  </Pressable>
                ) : (
                  <View accessible accessibilityLabel={label}>
                    {head}
                  </View>
                )}
                {!local[a.id] && startable(run, runsOnline) ? (
                  <Button small label={t('native.bots.start_now')} accessibilityLabel={`${t('native.bots.start_now')}: ${a.text}`} onPress={() => startNow(a.id)} style={styles.start} />
                ) : !tapped.has(a.id) ? null : local[a.id]?.kind === 'pending' ? (
                  <Button small disabled label={t('phone.bots.starting')} accessibilityLabel={`${t('phone.bots.starting')} ${a.text}`} onPress={() => undefined} style={styles.start} />
                ) : (
                  <View testID="start-place" style={styles.startPlace} />
                )}
                {capabilities.botAssignmentReplies ? <Replies client={client} botId={botId} assignment={a} /> : null}
              </View>
            );
          })
        )}
        {!showAll && all.length > VISIBLE_ASSIGNMENTS ? (
          <Button kind="ghost" label={t('bots.assignments.show_all', all.length)} onPress={() => setShowAll(true)} />
        ) : null}
        {capabilities.botDelete ? (
          <Button kind="ghost" label={t('bots.delete.open')} onPress={() => setDeleting(true)} />
        ) : null}
      </FormScrollView>
      {capabilities.botAssignments ? (
        <View style={styles.composer}>
          {sending ? <Text style={styles.muted}>{t('bots.assignments.pending')}</Text> : null}
          {sendNote ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {sendNote}
            </Text>
          ) : null}
          <View style={styles.box}>
            <TextInput
              value={text}
              onChangeText={setText}
              accessibilityLabel={t('native.bots.new_assignment')}
              placeholder={t('bots.assignments.placeholder')}
              multiline
              style={styles.input}
              placeholderTextColor={colors.faint}
              selectionColor={colors.accent}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('native.bots.send_assignment')}
              accessibilityState={{ disabled: sending || !text.trim() }}
              disabled={sending || !text.trim()}
              onPress={() => void submit()}
              style={[styles.send, (sending || !text.trim()) && { opacity: 0.5 }]}
            >
              {sending ? <Spinner color={colors.bg} size={14} /> : <Icon name="up" color={colors.bg} size={16} />}
            </Pressable>
          </View>
        </View>
      ) : null}
      {dailyOpen && daily.data ? (
        <DailySheet
          client={client}
          botId={botId}
          answer={daily.data}
          onSaved={(answer) => {
            daily.set(answer);
            setDailyOpen(false);
          }}
          onClose={() => setDailyOpen(false)}
        />
      ) : null}
      {deleting ? (
        <ConfirmSheet
          title={t('bots.delete.title', me.name)}
          body={t('bots.delete.why', machineName)}
          confirm={t('bots.delete.ok')}
          busy={deleteBusy}
          error={deleteError}
          onConfirm={() => void remove()}
          onCancel={() => setDeleting(false)}
        />
      ) : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  content: { padding: space.gap, gap: space.gap, paddingBottom: space.section * 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.gap, padding: space.inset, flexWrap: 'wrap' },
  info: { gap: 4, padding: space.gutter },
  title: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  cwd: { color: colors.muted, fontFamily: type.monoFamily, fontSize: type.tab },
  instructions: { color: colors.muted, fontSize: type.tab, lineHeight: type.tab * 1.5 },
  daily: { ...card(), flexDirection: 'row', alignItems: 'center', gap: space.inset, minHeight: touch, padding: space.inset },
  dailyTitle: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  card: { ...card(), gap: space.gap, padding: space.inset },
  cardHead: { gap: space.gutter, alignItems: 'flex-start' },
  text: { color: colors.fg, fontSize: type.body },
  start: { alignSelf: 'flex-start' },
  startPlace: { height: 32 },
  muted: { color: colors.muted, fontSize: type.tab },
  error: { color: colors.danger, fontSize: type.tab },
  composer: { gap: space.gutter, padding: space.gap, backgroundColor: colors.window, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  box: { flexDirection: 'row', alignItems: 'flex-end', gap: space.gap },
  input: { ...field(), flex: 1, minHeight: touch, maxHeight: 140, paddingTop: space.gap, color: colors.fg, fontSize: type.body },
  send: { width: touch, height: touch, borderRadius: touch / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
}));
