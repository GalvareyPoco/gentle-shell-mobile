import { t } from '../i18n';
import { MAX_DESKTOP_REQUEST_BYTES } from '../settings/desktopConfig';
import { isIndexKey, scanJson, valueSafety } from '../settings/jsonSafety';
import { isValidProfileName, normalizeRouting, profileNames, profileOf } from './document';

type Rec = Record<string, unknown>;

export const PROFILE_EXPORT_KIND = 'gentle-pi.agent_model_profile';
export const PROFILE_EXPORT_FILE = 'profiles.export.json';
/** The largest text Import takes, in UTF-8 bytes (what a request carries, not JavaScript's UTF-16 units). */
export const IMPORT_MAX_BYTES = MAX_DESKTOP_REQUEST_BYTES;

export function utf8Length(text: string): number {
  let bytes = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

export interface ProfileImport {
  name: string;
  config: Rec;
  dropped: string[];
}

const isObject = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

export function exportText(doc: Rec, name: string): string {
  if (!isValidProfileName(name)) throw new Error(t('native.profiles.invalid_name', { name: JSON.stringify(name) }));
  if (!profileNames(doc).includes(name)) throw new Error(t('native.profiles.no_such', { name }));
  const config = normalizeRouting(profileOf(doc, name)) ?? {};
  return `${JSON.stringify({ kind: PROFILE_EXPORT_KIND, version: 1, name, config }, null, 2)}\n`;
}

const notExport = () => new Error(`${t('native.profiles.import_pasted')} ${t('profiles.import.not_an_export_suffix')}`);
const notImported = (why: string) => new Error(`${t('profiles.import.not_imported_prefix')} ${why}`);

export function parseProfileExport(text: string): ProfileImport {
  const bytes = utf8Length(text);
  if (bytes > IMPORT_MAX_BYTES) throw notImported(t('native.profiles.import_too_large', { bytes, max: IMPORT_MAX_BYTES }));
  const problems = valueSafety(text);
  if (problems === null) throw notExport();
  if (problems.length) throw notImported(t('native.profiles.import_unsafe', { problems: problems.join('; ') }));
  const root = scanJson(text);
  const value = JSON.parse(text) as unknown;
  if (!isObject(value) || root.kind !== 'object') throw notExport();
  // serde_json's `value["version"] != 1`: only the integer 1 (1.0 and 1e0 are floats there).
  const version = root.entries.find(([key]) => key === 'version')?.[1];
  if (value.kind !== PROFILE_EXPORT_KIND || version?.kind !== 'number' || version.raw !== '1') throw notExport();
  const name = value.name;
  if (typeof name !== 'string' || !isValidProfileName(name)) throw notExport();
  const raw = value.config;
  if (!isObject(raw)) throw notExport();
  const config = normalizeRouting(raw) ?? {};
  const dropped = Object.keys(raw).filter((agent) => !Object.prototype.hasOwnProperty.call(config, agent));
  return { name, config, dropped };
}

export function importProfile(doc: Rec, imported: ProfileImport): Rec {
  const { name, config } = imported;
  if (!isValidProfileName(name)) throw new Error(t('native.profiles.invalid_name', { name: JSON.stringify(name) }));
  const next = JSON.parse(JSON.stringify(doc)) as Rec;
  if (!isObject(next.profiles)) throw new Error(t('native.profiles.doc_no_profiles'));
  if (!profileNames(doc).includes(name) && isIndexKey(name)) {
    throw new Error(t('native.profiles.digit_name', { what: t('native.profiles.what_profile'), name: JSON.stringify(name) }));
  }
  next.profiles[name] = JSON.parse(JSON.stringify(config)) as Rec;
  return next;
}
