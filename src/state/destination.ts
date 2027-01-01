import type { KeyValueStorage } from '../machines/store';
import type { RelayClient } from '../relay/client';
import { unanswered } from '../relay/errors';

export const DESTINATION_KEY = 'gentle-shell-mobile/destination/v1';

export interface Folder {
  machineId: string;
  root: string;
  name: string;
}

type Where = Pick<Folder, 'machineId' | 'root'>;

export interface Destination {
  loaded: boolean;
  chosen: Folder | null;
  offered: Folder | null;
  unread?: Where & { why: string };
}

export const sameFolder = (a: Where | null | undefined, b: Where | null | undefined): boolean => a?.machineId === b?.machineId && a?.root === b?.root;

function readFolder(value: unknown): Folder | null {
  const { machineId, root, name } = (value ?? {}) as Record<string, unknown>;
  return typeof machineId === 'string' && typeof root === 'string' && root && typeof name === 'string' ? { machineId, root, name } : null;
}

function readDestination(raw: string | null): Pick<Destination, 'chosen' | 'offered'> {
  try {
    const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
    return { chosen: readFolder(value?.chosen), offered: readFolder(value?.offered) };
  } catch {
    return { chosen: null, offered: null };
  }
}

export class DestinationStore {
  private current: Destination = { loaded: false, chosen: null, offered: null };
  private readonly listeners = new Set<() => void>();
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  async load(): Promise<void> {
    const saved = readDestination(await this.storage.getItem(DESTINATION_KEY).catch(() => null));
    const { chosen } = this.current;
    this.set({ ...this.current, loaded: true, chosen: chosen ?? saved.chosen, offered: saved.offered });
    if (chosen) this.save();
  }

  snapshot = (): Destination => this.current;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  choose({ machineId, root, name }: Folder): void {
    const chosen = { machineId, root, name };
    if (sameFolder(this.current.chosen, chosen)) return;
    this.set({ ...this.current, chosen });
    if (this.current.loaded) this.save();
  }

  offer({ machineId, root, name }: Folder): void {
    const offered = { machineId, root, name };
    if (!this.current.loaded || sameFolder(this.current.offered, offered)) return;
    this.set({ ...this.current, offered });
    this.save();
  }

  told({ machineId, root }: Where, why: string | null): void {
    const { unread } = this.current;
    const known = sameFolder(unread, { machineId, root });
    if (why === null ? known : !known || unread?.why !== why) this.set({ ...this.current, unread: why === null ? undefined : { machineId, root, why } });
  }

  async check(folder: Where, relay: Pick<RelayClient, 'browse'>): Promise<void> {
    try {
      await relay.browse(folder.root);
      this.told(folder, null);
    } catch (error) {
      if (!unanswered(error)) this.told(folder, error instanceof Error ? error.message : String(error));
    }
  }

  private save(): void {
    const { chosen, offered } = this.current;
    const text = JSON.stringify({ chosen, offered });
    this.saving = this.saving.then(() => this.storage.setItem(DESTINATION_KEY, text)).catch(() => undefined);
  }

  private set(next: Destination): void {
    this.current = next;
    for (const listener of [...this.listeners]) listener();
  }
}
