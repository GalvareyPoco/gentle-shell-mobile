import { decodeUtf8 } from '../relay/bytes';
import { stableParts } from './status';

export const NPM_LATEST = 'https://registry.npmjs.org/gentle-pi/latest';
export const ENGRAM_LATEST = 'https://api.github.com/repos/Gentleman-Programming/engram/releases/latest';

export const FETCH_TIMEOUT_MS = 5000;

export type Fetcher = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface ByteReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
}

export type StreamFetcher = (url: string, init: { headers: Record<string, string>; credentials: 'omit'; signal?: AbortSignal }) => Promise<{ ok: boolean; body: { getReader(): ByteReader } | null }>;

async function inTime<T>(ask: (signal: AbortSignal | undefined, stop: () => void) => Promise<T>): Promise<T | null> {
  const abort = typeof AbortController === 'function' ? new AbortController() : null;
  const stop = () => abort?.abort();
  const timer = setTimeout(stop, FETCH_TIMEOUT_MS);
  try {
    return await ask(abort?.signal, stop);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getJson(fetcher: Fetcher, url: string, accept: string): Promise<unknown> {
  return inTime(async (signal) => {
    const response = await fetcher(url, { headers: { Accept: accept }, signal });
    return response.ok ? response.json() : null;
  });
}

function joined(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

export async function getText(fetcher: StreamFetcher, url: string, accept: string, limit: number): Promise<string | null> {
  return inTime(async (signal, stop) => {
    const response = await fetcher(url, { headers: { Accept: accept }, credentials: 'omit', signal });
    if (!response.ok || !response.body) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      if (!next.value) continue;
      length += next.value.length;
      if (length > limit) {
        stop();
        return null;
      }
      chunks.push(next.value);
    }
    return decodeUtf8(joined(chunks, length)).text;
  });
}

export function field(body: unknown, key: string): unknown {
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

export const phoneStream: StreamFetcher = (url, init) => fetch(url, init);
