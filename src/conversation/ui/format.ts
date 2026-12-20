import { t } from '../../i18n';
import { eventCardTitle } from '../surfaces';
import type { CustomItem } from '../types';

export const OUTPUT_LINES = 400;

export type Tone = 'ok' | 'bad' | 'info' | 'warn' | '';

export function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function firstLine(text: string, max = 120): string {
  return clip(String(text || '').trim().split('\n')[0] || '', max);
}

export function basename(path: string | undefined | null): string {
  if (!path) return '';
  const trimmed = String(path).replace(/[\\/]+$/, '');
  return trimmed.split(/[\\/]/).pop() || trimmed || '/';
}

export function customLook(item: CustomItem): { title: string; badge: string; tone: Tone; body: 'markdown' | 'tail' } {
  const d = (item.details && typeof item.details === 'object' ? item.details : {}) as Record<string, Record<string, unknown> | undefined>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (item.customType) {
    case 'gentle-agents.result': {
      const a = d.gentleAgents ?? {};
      const status = str(a.status);
      const tone: Tone = !status || status === 'completed' ? 'ok' : 'bad';
      return { title: str(a.agent) || t('session.cards.agent_answer'), badge: status.replace(/_/g, ' '), tone, body: 'markdown' };
    }
    case 'gentle-agents.message':
    case 'gentle-agents.orchestrator-message': {
      const agent = str(d.gentleAgents?.agent);
      return { title: agent ? `${t('session.cards.message_from')} ${agent}` : t('session.cards.message'), badge: '', tone: 'info', body: 'markdown' };
    }
    case 'gentle-jobs.notice': {
      const j = d.gentleJobs ?? {};
      const title = str(j.label) || str(j.command) || (j.kind === 'monitor' ? t('session.cards.monitor') : t('session.cards.background_job'));
      const exit = typeof j.exitCode === 'number' && Number.isInteger(j.exitCode) ? j.exitCode : null;
      let tone: Tone = '';
      let badge = '';
      if (j.event === 'events') tone = 'info';
      else if (j.status === 'exited' && exit === 0) [tone, badge] = ['ok', 'exit 0'];
      else if (exit != null) [tone, badge] = ['bad', `exit ${exit}`];
      else if (typeof j.status === 'string') [tone, badge] = ['bad', j.status.replace(/_/g, ' ')];
      return { title, badge, tone, body: 'tail' };
    }
    case 'gentle-ui.event':
      return { title: eventCardTitle(item.details), badge: typeof (item.details as { version?: unknown } | null)?.version === 'number' ? `v${(item.details as { version: number }).version}` : '', tone: 'info', body: 'markdown' };
    case 'gentle-pi.review-preflight':
      return { title: t('session.cards.review_preflight'), badge: '', tone: 'info', body: 'markdown' };
    case 'gentle-pi.exploration-budget':
      return { title: t('session.cards.exploration_budget'), badge: '', tone: 'info', body: 'markdown' };
    case 'gentle-pi.verifier-settle-reminder':
      return { title: t('session.cards.verification_reminder'), badge: '', tone: 'warn', body: 'markdown' };
    default:
      return { title: item.customType, badge: '', tone: '', body: 'markdown' };
  }
}
