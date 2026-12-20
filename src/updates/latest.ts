import { stableParts } from './status';

export const NPM_LATEST = 'https://registry.npmjs.org/gentle-pi/latest';
export const ENGRAM_LATEST = 'https://api.github.com/repos/Gentleman-Programming/engram/releases/latest';

export const FETCH_TIMEOUT_MS = 5000;

export type Fetcher = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

async function getJson(fetcher: Fetcher, url: string, accept: string): Promise<unknown> {
  const abort = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => abort?.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetcher(url, { headers: { Accept: accept }, signal: abort?.signal });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function field(body: unknown, key: string): unknown {
  return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>)[key] : undefined;
}

export async function fetchShellLatest(fetcher: Fetcher): Promise<string | null> {
  const version = field(await getJson(fetcher, NPM_LATEST, 'application/json'), 'version');
  return typeof version === 'string' && stableParts(version) ? version : null;
}

export async function fetchEngramLatest(fetcher: Fetcher): Promise<string | null> {
  const tag = field(await getJson(fetcher, ENGRAM_LATEST, 'application/vnd.github+json'), 'tag_name');
  if (typeof tag !== 'string') return null;
  const version = tag.startsWith('v') ? tag.slice(1) : tag;
  return stableParts(version) ? version : null;
}

export const phoneFetch: Fetcher = (url, init) => fetch(url, init);
