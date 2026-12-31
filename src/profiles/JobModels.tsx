import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT, type Translate } from '../i18n';
import { routeName } from '../providers/names';
import { Note, Switch } from '../settings/parts';
import { colors, radius, space, touch, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { themed, useTheme } from '../theme/store';
import { Button, styles as common } from '../ui/common';
import { ORCHESTRATOR, supportsFast } from './document';
import { agentJobs, canReview, clampLevel, fastState, isReview, jobRoute, sharedModel, sharedThinking, takesEffort, type Job, type Levels, type Routing, type Shared } from './library';

export interface RouteTarget {
  label: string;
  agents: readonly string[];
}

const JOB_TEXT = {
  orchestrator: ['profiles.job.orchestrator', 'profiles.job.orchestrator_hint'],
  explore: ['profiles.job.explore', 'profiles.job.explore_hint'],
  build: ['profiles.job.build', 'profiles.job.build_hint'],
  verify: ['profiles.job.verify', 'profiles.job.verify_hint'],
  review: ['profiles.job.review', 'profiles.job.review_hint'],
  judges: ['profiles.job.judges', 'profiles.job.judges_hint'],
  other: ['profiles.job.other', 'profiles.job.other_hint'],
} as const satisfies Record<Job, readonly [string, string]>;

export const isOrchestrator = (target: RouteTarget) => target.agents.length === 1 && target.agents[0] === ORCHESTRATOR;

export interface JobModelsProps {
  agents: readonly string[];
  draft: Routing;
  levels: Levels;
  disabled: boolean;
  onModel(target: RouteTarget): void;
  onEffort(target: RouteTarget): void;
  onFast(target: RouteTarget, on: boolean): void;
}

export function JobModels(props: JobModelsProps) {
  useTheme();
  const t = useT();
  const { agents, draft } = props;
  const [opened, setOpened] = useState<readonly Job[]>([]);
  const everyone = { label: t('profiles.row.all'), agents: [ORCHESTRATOR, ...agents] };
  const cells = (target: RouteTarget, model: Shared, effort: Shared) => <Cells {...props} target={target} model={model} effort={effort} />;
  const most = (target: RouteTarget) => {
    const { entry } = jobRoute(draft, target.agents);
    return cells(target, { same: entry.model }, { same: entry.thinking });
  };
  return (
    <>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={common.eyebrow}>
          {t('profiles.table.models_by_job')}
        </Text>
        <Text style={styles.hint}>{t('profiles.table.models_hint')}</Text>
      </View>
      <View testID="route-every agent" style={[styles.card, styles.all]}>
        <Name title={everyone.label} hint={t('profiles.row.all_hint')} />
        {cells(everyone, sharedModel(draft, everyone.agents), sharedThinking(draft, everyone.agents))}
      </View>
      {agentJobs(agents).map(({ job, agents: doing }) => {
        const title = t(JOB_TEXT[job][0]);
        const opens = doing.length > 1 || job === 'other';
        const broken = doing.some((agent) => isReview(agent) && !canReview(draft[agent]?.model ?? ''));
        const open = opens && opened.includes(job);
        return (
          <View key={job} testID={job === 'orchestrator' ? 'route-orchestrator' : `job-${job}`} style={styles.card}>
            <View style={styles.titleRow}>
              <Name title={title} hint={jobHint(job, jobRoute(draft, doing).differ, t)} />
              {opens ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('profiles.job.agents', { job: title, n: doing.length })}
                  accessibilityState={{ expanded: open }}
                  onPress={() => setOpened(open ? opened.filter((other) => other !== job) : [...opened, job])}
                  style={({ pressed }) => [styles.open, pressed && styles.pressed]}
                >
                  <Glyph name={open ? 'chevron-down' : 'chevron-right'} color={colors.muted} size={16} />
                </Pressable>
              ) : null}
            </View>
            {most({ label: job === 'orchestrator' ? ORCHESTRATOR : title, agents: doing })}
            {broken ? <Note tone="warning">{t('profiles.say.reviews_refused')}</Note> : null}
            {open
              ? doing.map((agent) => (
                  <View key={agent} testID={`route-${agent}`} style={styles.agent}>
                    <Text style={styles.agentName}>{agent}</Text>
                    {most({ label: agent, agents: [agent] })}
                  </View>
                ))
              : null}
          </View>
        );
      })}
    </>
  );
}

function jobHint(job: Job, differ: number, t: Translate): string {
  if (!differ) return t(JOB_TEXT[job][1]);
  return differ === 1 ? t('profiles.job.differ_one') : t('profiles.job.differ', { n: differ });
}

function Name({ title, hint }: { title: string; hint: string }) {
  useTheme();
  return (
    <View style={styles.name}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <Text style={styles.hint}>{hint}</Text>
    </View>
  );
}

function Cells({ target, model, effort, draft, levels, disabled, onModel, onEffort, onFast }: JobModelsProps & { target: RouteTarget; model: Shared; effort: Shared }) {
  useTheme();
  const t = useT();
  const alone = isOrchestrator(target);
  const modelText = model === 'mixed' ? t('profiles.cell.mixed') : (model.same !== null ? routeName(model.same) : t(alone ? 'profiles.cell.leave_untouched' : 'profiles.cell.inherit'));
  const effortText = () => {
    if (effort === 'mixed') return t('profiles.cell.mixed');
    if (effort.same === null) return t('profiles.cell.inherit');
    const supported = model === 'mixed' ? null : levels(model.same);
    return supported && !supported.includes(effort.same) ? `${effort.same} → ${clampLevel(effort.same, supported)}` : effort.same;
  };
  const fast = fastState(draft, target.agents, supportsFast);
  const fastLabel = t('profiles.cell.fast_for', { row: target.label });
  return (
    <View style={styles.cells}>
      <Button small style={styles.cell} label={modelText} accessibilityLabel={t('native.profiles.model_for_value', { agent: target.label, value: modelText })} disabled={disabled} onPress={() => onModel(target)} />
      {alone && !takesEffort(draft, ORCHESTRATOR) ? (
        <Text style={styles.hint}>{t('profiles.cell.follows_model')}</Text>
      ) : (
        <Button small style={styles.cell} label={effortText()} accessibilityLabel={t('native.profiles.effort_for_value', { agent: target.label, value: effortText() })} disabled={disabled} onPress={() => onEffort(target)} />
      )}
      {fast === null ? null : (
        <View style={styles.fast}>
          <Text style={styles.fastText}>{t('profiles.cell.fast')}</Text>
          <Switch label={fastLabel} value={fast} disabled={disabled} onChange={(on) => onFast(target, on)} />
        </View>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  head: { gap: 2 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, padding: space.inset, gap: space.gap },
  all: { backgroundColor: colors.raised },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  name: { flex: 1, minWidth: 0, gap: 2 },
  title: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  open: { width: touch, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: radius.row },
  pressed: { backgroundColor: colors.surfaceHover },
  agent: { gap: space.gap, paddingTop: space.inset, borderTopWidth: 1, borderTopColor: colors.border },
  agentName: { color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  cells: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.inset },
  cell: { height: undefined, minHeight: touch, maxWidth: '100%', paddingVertical: space.gutter },
  fast: { flexDirection: 'row', alignItems: 'center', gap: space.gap, minHeight: touch },
  fastText: { color: colors.muted, fontSize: 12 },
}));
