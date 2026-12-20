import type { RecognizerModule } from './native';

export interface RecognizerLocales {
  locales: string[];
  installed: string[];
}

export type RecognizerKind = 'on-device' | 'network';

const norm = (tag: string) => tag.trim().replace(/_/g, '-').toLowerCase();
const primaryOf = (tag: string) => norm(tag).split('-')[0] ?? '';
const regionOf = (tag: string) => norm(tag).split('-')[1] ?? '';

const BRITISH = new Set(['gb', 'ie', 'au', 'nz', 'za', 'in']);

function family(wanted: string): string[] {
  const lang = primaryOf(wanted);
  const region = regionOf(wanted);
  if (lang === 'es') return region === 'es' ? ['es-es', 'es-us', 'es-419', 'es-mx'] : ['es-us', 'es-419', 'es-es', 'es-mx'];
  if (lang === 'en') return BRITISH.has(region) ? ['en-gb', 'en-au', 'en-us', 'en-in'] : ['en-us', 'en-gb', 'en-au', 'en-in'];
  return [];
}

/**
 * The recognizer's tags for `wanted` (a BCP-47 tag or a language), best first: those installed,
 * then those it could download.
 */
export function localeCandidates(wanted: string, known: RecognizerLocales): { installed: string[]; downloadable: string[] } {
  const want = norm(wanted);
  const lang = primaryOf(wanted);
  const order = family(wanted);
  const rank = (tag: string): [number, number, string] => {
    const n = norm(tag);
    if (n === want) return [0, 0, n];
    if (n === lang) return [3, 0, n];
    const i = order.indexOf(n);
    return i >= 0 ? [1, i, n] : [2, 0, n];
  };
  const byRank = (a: string, b: string) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]);
  };
  const same = [...new Set(known.locales)].filter((t) => primaryOf(t) === lang);
  const installedSet = new Set(known.installed.map(norm));
  const installed = [...new Set([...known.installed.filter((t) => primaryOf(t) === lang)])].sort(byRank);
  const downloadable = same.filter((t) => !installedSet.has(norm(t))).sort(byRank);
  return { installed, downloadable };
}

export function hasLocale(list: readonly string[], tag: string): boolean {
  return list.some((t) => norm(t) === norm(tag));
}

function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function recognizerLocales(module: RecognizerModule, kind: RecognizerKind, ms: number): Promise<RecognizerLocales | null> {
  if (typeof module.getSupportedLocales !== 'function') return null;
  try {
    let options: { androidRecognitionServicePackage?: string } = {};
    if (kind === 'network') {
      const pkg = module.getDefaultRecognitionService?.()?.packageName;
      if (pkg) options = { androidRecognitionServicePackage: pkg };
    }
    const answer = await within(Promise.resolve(module.getSupportedLocales(options)), ms);
    if (!answer) return null;
    const locales = Array.isArray(answer.locales) ? answer.locales.filter((t): t is string => typeof t === 'string') : [];
    const installed = Array.isArray(answer.installedLocales) ? answer.installedLocales.filter((t): t is string => typeof t === 'string') : [];
    if (!locales.length && !installed.length) return null;
    return { locales: [...new Set([...locales, ...installed])], installed };
  } catch {
    return null;
  }
}
