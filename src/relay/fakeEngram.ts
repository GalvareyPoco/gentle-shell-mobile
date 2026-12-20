import type { FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

export interface FakeObservation {
  id: number;
  type: string;
  title: string;
  content: string;
  project: string | null;
  scope: string;
  topic_key: string | null;
  created_at: string;
  updated_at: string;
}

export interface FakeEngramOptions {
  observations?: FakeObservation[];
  folders?: Record<string, string>;
}

export class FakeEngram {
  down: string | null = null;
  readonly observations: FakeObservation[];
  private readonly folders: Record<string, string>;

  constructor(options: FakeEngramOptions = {}) {
    this.observations = options.observations ?? [];
    this.folders = options.folders ?? {};
  }

  handle(conn: FakeConnection, message: RelayMessage): boolean {
    if (message.type !== 'engram') return false;
    const id = message.id;
    if (this.down !== null) {
      conn.deliver({ type: 'error', id, message: this.down });
      return true;
    }
    const read = (message.read ?? {}) as RelayMessage;
    const answer = (status: number, body: unknown) => conn.deliver({ type: 'engram_result', id, status, body });
    const inProject = (o: FakeObservation) => read.project === undefined || o.project === read.project;
    const newest = [...this.observations].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const limit = Number(read.limit ?? 20);
    switch (read.kind) {
      case 'project':
        answer(200, { project: this.folders[String(read.cwd)] ?? '' });
        break;
      case 'recent':
        answer(200, newest.filter(inProject).slice(0, limit));
        break;
      case 'search': {
        const words = String(read.q).toLowerCase().split(/\s+/);
        const hit = (o: FakeObservation) => words.every((w) => `${o.title} ${o.content}`.toLowerCase().includes(w));
        answer(200, newest.filter(inProject).filter(hit).slice(0, limit));
        break;
      }
      case 'observation': {
        const found = this.observations.find((o) => o.id === read.id);
        if (found) answer(200, found);
        else answer(404, { error: 'observation not found' });
        break;
      }
      case 'projects': {
        const counts = new Map<string, number>();
        for (const o of this.observations) if (o.project) counts.set(o.project, (counts.get(o.project) ?? 0) + 1);
        answer(200, { count: counts.size, projects: [...counts].map(([name, n]) => ({ name, observation_count: n })) });
        break;
      }
      default:
        conn.deliver({ type: 'error', id, message: 'read must be one of project, recent, search, observation or projects, as an object with its kind' });
    }
    return true;
  }
}
