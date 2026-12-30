import { plainText } from '../ui/plainText';
import { field, getText, type StreamFetcher } from './latest';
import { stableParts } from './status';

const REPO = 'GalvareyPoco/gentle-shell-mobile';

export const APP_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
export const ANSWER_LIMIT = 512 * 1024;
export const NOTES_LIMIT = 8000;
export const APK_LIMIT = 512 * 1024 * 1024;

const TAG_LIMIT = 32;
const APK_ABIS: readonly string[] = ['arm64-v8a', 'x86_64'];

export interface AppApk {
  abi: string;
  name: string;
  sha256: string;
  size: number;
}

export interface AppRelease {
  version: string;
  notes: string;
  notesCut: boolean;
  apk: AppApk;
}

export function apkName(version: string, abi: string): string {
  return `gentle-shell-mobile-${version}-${abi}.apk`;
}

export function releasePage(version: string): string {
  return `https://github.com/${REPO}/releases/tag/v${version}`;
}

function appVersion(value: unknown): string | null {
  return typeof value === 'string' && value.length <= TAG_LIMIT && stableParts(value) ? value : null;
}

function readApk(found: { name: unknown; sha256: unknown; size: unknown }, version: string, abis: readonly string[]): AppApk | null {
  const abi = abis.find((known) => APK_ABIS.includes(known));
  const { name, sha256, size } = found;
  if (!abi || name !== apkName(version, abi)) return null;
  if (typeof sha256 !== 'string' || sha256.length !== 64 || !/^[0-9a-f]+$/.test(sha256)) return null;
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > APK_LIMIT) return null;
  return { abi, name: apkName(version, abi), sha256, size };
}

function readNotes(value: unknown): Pick<AppRelease, 'notes' | 'notesCut'> | null {
  if (value !== null && typeof value !== 'string') return null;
  const letters = Array.from(plainText(value ?? ''));
  return { notes: letters.slice(0, NOTES_LIMIT).join(''), notesCut: letters.length > NOTES_LIMIT };
}

function published(answer: unknown, abis: readonly string[]): AppRelease | null {
  const tag = field(answer, 'tag_name');
  const version = typeof tag === 'string' && tag.startsWith('v') ? appVersion(tag.slice(1)) : null;
  const assets = field(answer, 'assets');
  if (!version || !Array.isArray(assets) || field(answer, 'draft') !== false || field(answer, 'prerelease') !== false) return null;
  const apks = assets.flatMap((asset: unknown) => {
    const digest = field(asset, 'digest');
    if (typeof digest !== 'string' || !digest.startsWith('sha256:')) return [];
    return readApk({ name: field(asset, 'name'), sha256: digest.slice('sha256:'.length), size: field(asset, 'size') }, version, abis) ?? [];
  });
  const notes = readNotes(field(answer, 'body'));
  return apks.length === 1 && notes ? { version, ...notes, apk: apks[0] } : null;
}

export function keptRelease(value: unknown, abis: readonly string[]): AppRelease | null {
  const version = appVersion(field(value, 'version'));
  const kept = field(value, 'apk');
  const apk = version && readApk({ name: field(kept, 'name'), sha256: field(kept, 'sha256'), size: field(kept, 'size') }, version, abis);
  const notes = readNotes(field(value, 'notes'));
  return version && apk && notes ? { version, notes: notes.notes, notesCut: notes.notesCut || field(value, 'notesCut') === true, apk } : null;
}

export async function fetchAppRelease(fetcher: StreamFetcher, abis: readonly string[]): Promise<AppRelease | null> {
  const text = await getText(fetcher, APP_LATEST, 'application/vnd.github+json', ANSWER_LIMIT);
  if (text === null) return null;
  try {
    return published(JSON.parse(text), abis);
  } catch {
    return null;
  }
}
