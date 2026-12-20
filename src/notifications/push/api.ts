export type PushFailure =
  | { kind: 'web-off' }
  | { kind: 'refused'; why: string }
  | { kind: 'unavailable' }
  | { kind: 'rejected'; why: string }
  | { kind: 'failed'; why: string };

export class PushApiError extends Error {
  constructor(readonly failure: PushFailure) {
    super(failure.kind);
    this.name = 'PushApiError';
  }
}

export interface HttpRequest {
  method: 'GET' | 'POST';
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  text(): Promise<string>;
}

export type Http = (request: HttpRequest) => Promise<HttpResponse>;

export const fetchHttp: Http = async (request) => {
  const response = await fetch(request.url, { method: request.method, headers: request.headers, body: request.body });
  return { status: response.status, text: () => response.text() };
};

export interface WebPushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const TIMEOUT_MS = 15_000;
const WHY_LIMIT = 300;

function reason(text: string, status: number): string {
  try {
    const value = JSON.parse(text) as { error?: unknown };
    if (typeof value?.error === 'string' && value.error.trim() !== '') return value.error.slice(0, WHY_LIMIT);
  } catch {
  }
  return `HTTP ${status}`;
}

function failureOf(status: number, text: string): PushFailure {
  if (status === 404 || status === 502 || status === 504) return { kind: 'web-off' };
  if (status === 403) return { kind: 'refused', why: reason(text, status) };
  if (status === 503) return { kind: 'unavailable' };
  if (status === 400) return { kind: 'rejected', why: reason(text, status) };
  return { kind: 'failed', why: reason(text, status) };
}

export interface PushApi {
  key(): Promise<{ key: string; subscribed: boolean }>;
  subscribe(subscription: WebPushSubscription): Promise<void>;
  unsubscribe(endpoint: string): Promise<void>;
}

export function pushApi(address: string, http: Http, timeoutMs = TIMEOUT_MS): PushApi {
  const url = `${address.replace(/\/+$/, '')}/api/push`;
  const call = async (request: Omit<HttpRequest, 'url' | 'headers'>): Promise<unknown> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new PushApiError({ kind: 'web-off' })), timeoutMs);
    });
    let response: HttpResponse;
    let text: string;
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (request.body !== undefined) headers['Content-Type'] = 'application/json';
      response = await Promise.race([http({ ...request, url, headers }), late]);
      text = await Promise.race([response.text(), late]);
    } catch (error) {
      if (error instanceof PushApiError) throw error;
      throw new PushApiError({ kind: 'web-off' });
    } finally {
      clearTimeout(timer);
    }
    if (response.status < 200 || response.status > 299) throw new PushApiError(failureOf(response.status, text));
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new PushApiError({ kind: 'failed', why: `HTTP ${response.status}` });
    }
  };
  return {
    async key() {
      const value = (await call({ method: 'GET' })) as { key?: unknown; subscribed?: unknown } | null;
      if (typeof value?.key !== 'string') throw new PushApiError({ kind: 'failed', why: 'no key' });
      return { key: value.key, subscribed: value.subscribed === true };
    },
    async subscribe(subscription) {
      await call({ method: 'POST', body: JSON.stringify({ subscribe: subscription }) });
    },
    async unsubscribe(endpoint) {
      await call({ method: 'POST', body: JSON.stringify({ unsubscribe: endpoint }) });
    },
  };
}
