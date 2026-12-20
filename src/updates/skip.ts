import type { KeyValueStorage } from '../machines/store';
import { stableParts } from './status';

export const SKIP_KEY = 'gentle-shell-mobile/updates/skipped/v1';

async function readAll(storage: KeyValueStorage): Promise<Record<string, string>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse((await storage.getItem(SKIP_KEY)) ?? '{}');
  } catch {
    return Object.create(null) as Record<string, string>;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return Object.create(null) as Record<string, string>;
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [machine, version] of Object.entries(parsed as Record<string, unknown>)) if (typeof version === 'string' && stableParts(version)) out[machine] = version;
  return out;
}

export async function readSkipped(storage: KeyValueStorage, machineId: string): Promise<string | null> {
  const all = await readAll(storage);
  return Object.prototype.hasOwnProperty.call(all, machineId) ? all[machineId] : null;
}

export async function skipVersion(storage: KeyValueStorage, machineId: string, version: string): Promise<void> {
  if (!stableParts(version)) throw new Error(`not a version: ${JSON.stringify(version)}`);
  const all = await readAll(storage);
  all[machineId] = version;
  await storage.setItem(SKIP_KEY, JSON.stringify(all));
}
