import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../../i18n';
import { colors, type } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Copyable, HeldText } from '../../ui/Copyable';
import { IslandSheet } from '../IslandSheet';
import { workColor } from '../../ui/states';
import { useWriteCancel } from '../useWriteCancel';
import { isLiveJob, jobElapsed, jobLabel, jobOutcome, jobRows, jobStatus, type Job, type JobOutcome, type JobOutput, type OutputFailure, type SessionControls } from '../controls';
import { ErrorText, Hint, message, SmallButton } from './parts';
import { LIVE_POLL_MS, Pill } from './SubagentsSheet';
import { themed, useTheme } from '../../theme/store';

export const JOB_OUTPUT_POLL_MS = 1000;

const OUTCOME: Record<JobOutcome, string> = themed(() => ({ running: workColor('working'), succeeded: workColor('done'), failed: workColor('failed') }));

const FAILURE: Record<OutputFailure, TextKey> = {
  gone: 'session.agents.job_output.gone',
  unavailable: 'session.agents.job_output.unavailable',
  failed: 'session.agents.job_output.failed',
};

type Shown = { id: string; read: JobOutput | { failure: OutputFailure } | null };

export function JobsSheet({ controls, jobs, onClose }: { controls: SessionControls; jobs: Job[]; onClose(): void }) {
  useTheme();
  const t = useT();
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState<string | null>(null);
  const writeCancel = useWriteCancel();
  const running = jobs.filter(isLiveJob).length;
  const watched = shown ? jobs.find((j) => j.id === shown.id) : undefined;
  const watchedRuns = !!watched && isLiveJob(watched);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    void controls.readJobs();
  }, [controls]);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void controls.readJobs(), LIVE_POLL_MS);
    return () => clearInterval(timer);
  }, [controls, running]);

  const shownId = shown?.id ?? null;
  useEffect(() => {
    if (!shownId) return;
    let live = true;
    const read = () =>
      controls.jobOutput(shownId).then((out) => {
        if (live) setShown((now) => (now?.id === shownId ? { id: shownId, read: out } : now));
      });
    void read();
    if (!watchedRuns) return () => void (live = false);
    const timer = setInterval(() => void read(), JOB_OUTPUT_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [controls, shownId, watchedRuns]);

  const cancel = async (job: Job) => {
    setStopping(job.id);
    setError('');
    try {
      await controls.cancelJob(job.id, writeCancel());
    } catch (e) {
      setError(message(e));
    }
    await controls.readJobs();
    setStopping(null);
  };

  return (
    <IslandSheet title={t('session.activity.background_jobs')} onClose={onClose}>
      <View style={styles.head}>
        <Pill text={`${running}/${jobs.length}`} color={running ? colors.accent : colors.muted} />
      </View>
      {jobs.length ? (
        jobRows(jobs).map((j) => {
          const color = OUTCOME[jobOutcome(j)];
          const open = shown?.id === j.id;
          const elapsed = jobElapsed(j, now);
          const label = jobLabel(j);
          return (
            <View key={j.id} testID={`job-row-${j.id}`} style={styles.row}>
              <View style={styles.line}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ expanded: open }}
                  onPress={() => setShown(open ? null : { id: j.id, read: null })}
                  style={({ pressed }) => [styles.summary, pressed && { opacity: 0.7 }]}
                >
                  <View style={[styles.dot, { backgroundColor: color }]} />
                  <Text style={styles.label} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={[styles.status, { color }]}>{jobStatus(j)}</Text>
                  <Glyph name={open ? 'chevron-down' : 'chevron-right'} color={colors.faint} size={12} />
                </Pressable>
                {isLiveJob(j) ? (
                  <SmallButton label={t('session.dialogs.cancel')} accessibilityLabel={`${t('session.agents.job.cancel')}: ${label}`} warn disabled={stopping === j.id} onPress={() => cancel(j)} />
                ) : null}
              </View>
              {elapsed ? <Text style={styles.elapsed}>{elapsed}</Text> : null}
              {open ? <OutputWell read={shown?.read ?? null} /> : null}
            </View>
          );
        })
      ) : (
        <Hint>{t('session.agents.empty.jobs')}</Hint>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
    </IslandSheet>
  );
}

function OutputWell({ read }: { read: Shown['read'] }) {
  useTheme();
  const t = useT();
  const note = (text: string) => <Text style={styles.note}>{text}</Text>;
  let body;
  if (!read) body = note(t('session.agents.job_output.reading'));
  else if ('failure' in read) body = note(t(FAILURE[read.failure]));
  else if (!read.output.trim()) body = note(t('session.agents.job_output.empty'));
  else
    body = (
      <Copyable text={read.output} mono>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            {read.truncated ? note(t('session.agents.job_output.earlier_not_shown')) : null}
            {read.output.replace(/\n$/, '').split('\n').map((line, i) => (
              <HeldText key={i} style={styles.out}>
                {line}
              </HeldText>
            ))}
          </View>
        </ScrollView>
      </Copyable>
    );
  return (
    <View testID="job-output" style={styles.well}>
      {body}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { flexDirection: 'row' },
  row: { gap: 2, paddingVertical: 4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  summary: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  label: { flex: 1, minWidth: 0, color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  status: { fontSize: 12 },
  elapsed: { paddingLeft: 14, color: colors.faint, fontSize: 11, fontFamily: type.monoFamily },
  well: { marginLeft: 14, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 6, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border },
  note: { color: colors.faint, fontSize: 12, fontFamily: type.monoFamily },
  out: { color: colors.muted, fontSize: 12, fontFamily: type.monoFamily },
}));
