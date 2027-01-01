import { redactAnswer, type FakeConnection } from './fakeTransport';
import type { RelayMessage } from './protocol';

type Rec = Record<string, unknown>;

export interface FakeProvider {
  id: string;
  name: string;
  baseUrl?: string | null;
  configured: boolean;
  source?: string | null;
  oauth: { label: string; subscription: boolean } | null;
  apiKey?: { interactive: boolean } | null;
  install?: boolean;
  checking?: boolean;
}

const OFFICIAL = {
  'claude-code': { name: 'Anthropic · subscription', label: 'Claude Code', program: 'claude' },
  antigravity: { name: 'Gemini · subscription', label: 'Antigravity', program: 'agy' },
} as const;

export function officialProvider(id: keyof typeof OFFICIAL, state: 'missing' | 'checking' | 'signedOut' | 'signedIn'): FakeProvider {
  const { name, label } = OFFICIAL[id];
  const there = state === 'signedOut' || state === 'signedIn';
  return { id, name, configured: state === 'signedIn', oauth: there ? { label, subscription: true } : null, install: state === 'missing', checking: state === 'checking' };
}

export function fakeProviders(): FakeProvider[] {
  return [
    { id: 'anthropic', name: 'Anthropic', baseUrl: 'https://api.anthropic.com', configured: false, source: null, oauth: { label: 'Anthropic (Claude Pro/Max)', subscription: true }, apiKey: { interactive: true } },
    { id: 'github-copilot', name: 'GitHub Copilot', configured: false, source: null, oauth: { label: 'GitHub Copilot', subscription: false }, apiKey: null },
    { id: 'google', name: 'Google', baseUrl: 'https://generativelanguage.googleapis.com', configured: true, source: 'environment', oauth: null, apiKey: { interactive: true } },
    { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', configured: true, source: 'stored', oauth: null, apiKey: { interactive: true } },
    { id: 'zai', name: 'Z.ai', baseUrl: 'https://api.z.ai/api', configured: false, source: null, oauth: null, apiKey: { interactive: true } },
  ];
}

interface Helper {
  conn: FakeConnection;
  id: string;
  prompt: { id: number; provider: string; kind: 'code' | 'key' } | null;
  device: string | null;
  installing: keyof typeof OFFICIAL | null;
}

export class FakeLogin {
  providers: FakeProvider[] = fakeProviders();
  readonly received: Rec[] = [];
  readonly opened: string[] = [];
  readonly closed: string[] = [];
  authUrl = 'https://claude.ai/oauth/authorize?code=true&client_id=fake&state=abc';
  refuseOpen: string | null = null;
  ignoreCancel = false;
  ignoreOpen = false;
  private readonly helpers = new Map<string, Helper>();
  private promptIds = 0;

  get open(): string[] {
    return [...this.helpers.keys()].map((key) => key.split('\u0000')[1]);
  }

  handle(conn: FakeConnection, message: RelayMessage): boolean {
    const id = typeof message.id === 'string' ? message.id : '';
    const key = `${conn.host}:${conn.port}:${this.connIndex(conn)}\u0000${id}`;
    switch (message.type) {
      case 'login_open': {
        if (!id) return this.refuse(conn, id, 'a sign-in helper needs an id');
        if (this.refuseOpen) return this.refuse(conn, id, this.refuseOpen);
        if (this.helpers.has(key)) return this.refuse(conn, id, 'that sign-in helper is already open');
        this.opened.push(id);
        this.helpers.set(key, { conn, id, prompt: null, device: null, installing: null });
        if (this.ignoreOpen) return true;
        conn.deliver({ type: 'login_opened', id });
        this.say(conn, id, { type: 'ready' });
        return true;
      }
      case 'login_input': {
        const helper = this.helpers.get(key);
        const request = (message.request ?? {}) as Rec;
        this.received.push(redactAnswer({ type: 'login_input', request }).request as Rec);
        if (!helper) return this.refuse(conn, id, 'no such sign-in helper');
        this.input(helper, request);
        return true;
      }
      case 'login_close': {
        const helper = this.helpers.get(key);
        if (!helper) return this.refuse(conn, id, 'no such sign-in helper');
        this.helpers.delete(key);
        this.closed.push(id);
        conn.deliver({ type: 'login_closed', id });
        return true;
      }
      default:
        return false;
    }
  }

  finishDevice(id: string): void {
    for (const helper of this.helpers.values()) {
      if (helper.id !== id || !helper.device) continue;
      this.signIn(helper, helper.device, 'oauth');
      helper.device = null;
    }
  }

  finishInstall(id: string, onPath = true): void {
    for (const helper of this.helpers.values()) {
      const provider = helper.installing;
      if (helper.id !== id || !provider) continue;
      helper.installing = null;
      if (!onPath) return this.say(helper.conn, id, { type: 'error', message: `${OFFICIAL[provider].program} was installed, but it isn't on your PATH.` });
      this.providers = this.providers.map((p) => (p.id === provider ? officialProvider(provider, 'signedOut') : p));
      this.say(helper.conn, id, { type: 'done', provider });
    }
  }

  private connections = new WeakMap<FakeConnection, number>();
  private nextConn = 0;
  private connIndex(conn: FakeConnection): number {
    let n = this.connections.get(conn);
    if (n === undefined) this.connections.set(conn, (n = ++this.nextConn));
    return n;
  }

  private refuse(conn: FakeConnection, id: string, reason: string): true {
    conn.deliver({ type: 'error', id, message: reason });
    return true;
  }

  private say(conn: FakeConnection, id: string, message: Rec): void {
    conn.deliver({ type: 'login_message', id, message });
  }

  private list(helper: Helper): void {
    this.say(helper.conn, helper.id, { type: 'providers', providers: this.providers.map((p) => ({ ...p })) });
  }

  private signIn(helper: Helper, provider: string, kind: 'oauth' | 'api_key'): void {
    this.providers = this.providers.map((p) => (p.id === provider ? { ...p, configured: true, source: 'stored' } : p));
    void kind;
    this.say(helper.conn, helper.id, { type: 'event', event: { type: 'progress', message: 'Saving credentials…' } });
    this.say(helper.conn, helper.id, { type: 'done', provider });
  }

  private input(helper: Helper, request: Rec): void {
    const { conn, id } = helper;
    switch (request.type) {
      case 'list':
        return this.list(helper);
      case 'login': {
        const provider = this.providers.find((p) => p.id === request.provider);
        if (!provider) return this.say(conn, id, { type: 'error', message: `Unknown provider: ${String(request.provider)}` });
        if (request.authType === 'oauth') {
          if (provider.id === 'github-copilot') {
            helper.device = provider.id;
            this.say(conn, id, { type: 'event', event: { type: 'device_code', userCode: 'AB12-CD34', verificationUri: 'https://github.com/login/device', intervalSeconds: 5 } });
            return;
          }
          this.say(conn, id, { type: 'event', event: { type: 'info', message: 'Opening the sign-in page…' } });
          this.say(conn, id, { type: 'event', event: { type: 'auth_url', url: this.authUrl } });
          helper.prompt = { id: ++this.promptIds, provider: provider.id, kind: 'code' };
          this.say(conn, id, { type: 'prompt', id: helper.prompt.id, prompt: { type: 'manual_code', message: 'Paste the authorization code', placeholder: 'code#state' } });
          return;
        }
        helper.prompt = { id: ++this.promptIds, provider: provider.id, kind: 'key' };
        this.say(conn, id, { type: 'prompt', id: helper.prompt.id, prompt: { type: 'secret', message: `Enter your ${provider.name} API key`, placeholder: 'sk-…' } });
        return;
      }
      case 'install': {
        if (request.provider !== 'claude-code' && request.provider !== 'antigravity') return this.say(conn, id, { type: 'error', message: 'only Claude and Antigravity can be installed' });
        helper.installing = request.provider;
        return this.say(conn, id, { type: 'event', event: { type: 'progress', message: `Downloading ${OFFICIAL[request.provider].program}…` } });
      }
      case 'response': {
        const prompt = helper.prompt;
        if (!prompt || prompt.id !== request.id) return this.say(conn, id, { type: 'error', message: 'No such prompt' });
        helper.prompt = null;
        const value = typeof request.value === 'string' ? request.value : '';
        if (prompt.kind === 'key' && !value.startsWith('sk-')) return this.say(conn, id, { type: 'error', message: 'Invalid API key' });
        if (prompt.kind === 'code' && !value) return this.say(conn, id, { type: 'error', message: 'No authorization code' });
        return this.signIn(helper, prompt.provider, prompt.kind === 'code' ? 'oauth' : 'api_key');
      }
      case 'logout':
        this.providers = this.providers.map((p) => (p.id === request.provider && p.source === 'stored' ? { ...p, configured: false, source: null } : p));
        this.say(conn, id, { type: 'done', provider: request.provider });
        return this.list(helper);
      case 'cancel_prompt':
        if (helper.prompt?.id === request.id) {
          helper.prompt = null;
          this.say(conn, id, { type: 'prompt_dismissed', id: request.id });
        }
        return;
      case 'cancel':
        helper.prompt = null;
        helper.device = null;
        if (helper.installing) return void (helper.installing = null);
        if (this.ignoreCancel) return;
        return this.say(conn, id, { type: 'error', message: 'Login cancelled' });
      default:
        return this.say(conn, id, { type: 'error', message: 'unknown request' });
    }
  }
}
