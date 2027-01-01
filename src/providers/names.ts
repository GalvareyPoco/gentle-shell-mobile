import { t, type TextKey } from '../i18n';

const SUBSCRIPTIONS = new Map<string, TextKey>([
  ['claude-code', 'provider.claude_code'],
  ['antigravity', 'provider.antigravity'],
]);

const PROVIDER_NAMES = new Map([
  ['anthropic', 'Claude'],
  ['openai', 'OpenAI'],
  ['openai-codex', 'ChatGPT (Codex)'],
  ['google', 'Gemini'],
  ['google-gemini-cli', 'Gemini CLI'],
  ['github-copilot', 'GitHub Copilot'],
  ['xai', 'Grok'],
]);

export function subscriptionName(provider: string): string | null {
  const key = SUBSCRIPTIONS.get(provider);
  return key ? t(key) : null;
}

export const providerName = (provider: string, given = ''): string => subscriptionName(provider) ?? PROVIDER_NAMES.get(provider) ?? (given || provider);

export function routeName(model: string): string {
  const at = model.indexOf('/');
  const name = at > 0 ? subscriptionName(model.slice(0, at)) : null;
  return name ? `${name} · ${model.slice(at + 1)}` : model;
}
