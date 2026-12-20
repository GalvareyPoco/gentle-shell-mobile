type Rec = Record<string, unknown>;

export interface ProviderAuth {
  provider: string;
  displayName: string;
  configured: boolean;
  type: 'oauth' | 'api_key' | null;
  source: string | null;
}

export interface AuthStatus {
  providers: ProviderAuth[];
  truncated: boolean;
}

export function parseAuthStatus(data: unknown): AuthStatus {
  const d = (data ?? {}) as Rec;
  if (!Array.isArray(d.providers)) throw new Error('providers must be a list');
  const providers = d.providers.map((raw: unknown) => {
    const p = (raw ?? {}) as Rec;
    if (typeof p.provider !== 'string' || !p.provider) throw new Error('a provider needs an id');
    const configured = p.configured === true;
    const type: ProviderAuth['type'] = p.type === 'oauth' || p.type === 'api_key' ? p.type : null;
    if (configured !== (type !== null) || (!configured && p.source !== null && p.source !== undefined)) {
      throw new Error(`provider ${p.provider} has a type and source only when configured`);
    }
    return { provider: p.provider, displayName: typeof p.displayName === 'string' && p.displayName ? p.displayName : p.provider, configured, type, source: typeof p.source === 'string' ? p.source : null };
  });
  return { providers, truncated: d.truncated === true };
}
