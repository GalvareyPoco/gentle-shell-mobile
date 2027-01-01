import { t } from '../i18n';
import { AGENT_NAMES, agentOf } from '../relay/agents';
import { DesktopRequestError } from '../relay/desktop';
import type { ConversationRelay } from '../conversation/relayPort';
import { DesktopLink } from './desktopLink';
import { statsSummary, subscriptionCards, type StatsRange, type StatsSummary, type SubscriptionCard } from './stats';

export interface StatsEntry {
  loading: boolean;
  error: string;
  unavailable: string;
  usage: SubscriptionCard[] | null;
  range: StatsRange;
  statsLoading: boolean;
  statsError: string;
  statsUnavailable: string;
  stats: StatsSummary | null;
}

const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export class StatsReader {
  private readonly link: DesktopLink;
  private _entry: StatsEntry = { loading: false, error: '', unavailable: '', usage: null, range: 'all', statsLoading: false, statsError: '', statsUnavailable: '', stats: null };
  private readonly listeners = new Set<() => void>();
  private stopped = false;
  private provider: string | null | undefined;
  private statsAsk = 0;

  constructor(relay: ConversationRelay, readonly session: string, link?: DesktopLink) {
    this.ownLink = !link;
    this.link = link ?? new DesktopLink(relay, session);
  }
  private readonly ownLink: boolean;

  get entry(): StatsEntry {
    return this._entry;
  }

  snapshot = (): StatsEntry => this._entry;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async load(refresh = false): Promise<void> {
    if (this._entry.loading || this.stopped) return;
    this.update({ loading: true, error: '', unavailable: '' });
    try {
      if (this.provider === undefined) this.provider = await this.sessionProvider();
      if (refresh) await this.link.request('refresh_subscription_usage');
      this.update({ usage: subscriptionCards(await this.link.request('get_subscription_usage'), this.provider) });
    } catch (error) {
      const unavailable = this.unavailable(error);
      this.update(unavailable ? { unavailable } : { error: said(error) });
    }
    this.update({ loading: false });
  }

  async loadStats(range: StatsRange = this._entry.range): Promise<void> {
    if (this.stopped) return;
    const ask = ++this.statsAsk;
    this.update({ range, statsLoading: true, statsError: '', statsUnavailable: '' });
    try {
      const data = await this.link.request('get_usage_stats', { range, scope: 'all' });
      if (ask === this.statsAsk) this.update({ stats: statsSummary(data, range), statsLoading: false });
    } catch (error) {
      if (ask !== this.statsAsk) return;
      const statsUnavailable = this.unavailable(error);
      this.update({ ...(statsUnavailable ? { statsUnavailable } : { statsError: said(error) }), statsLoading: false });
    }
  }

  stop(): void {
    this.stopped = true;
    if (this.ownLink) this.link.stop();
  }

  private unavailable(error: unknown): string {
    const agent = error instanceof DesktopRequestError && error.code === 'unsupported_method' ? agentOf(this.link.relay, this.session) : undefined;
    return agent ? t('native.agent.no_usage', { agent: AGENT_NAMES[agent] }) : '';
  }

  private async sessionProvider(): Promise<string | null> {
    try {
      const record = await this.link.command({ type: 'get_state' });
      const model = ((record.data ?? {}) as Record<string, unknown>).model as Record<string, unknown> | undefined;
      return model && typeof model.provider === 'string' ? model.provider : null;
    } catch {
      return null;
    }
  }

  private update(patch: Partial<StatsEntry>): void {
    if (this.stopped) return;
    this._entry = { ...this._entry, ...patch };
    for (const listener of [...this.listeners]) listener();
  }
}
