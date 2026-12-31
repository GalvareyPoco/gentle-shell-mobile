import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { parseModels, parseProfiles, modelEffort, orderModels } from '../../controls/controls';
import { providerTitle, statsSummary } from '../../controls/stats';
import { formatSelection } from '../../profiles/document';
import { providerName, routeName } from '../names';

afterEach(() => resetLanguageForTest());

describe('the name of a provider', () => {
  it.each([
    ['en', 'Anthropic · subscription', 'Gemini · subscription'],
    ['es', 'Anthropic · suscripción', 'Gemini · suscripción'],
  ] as const)('of a subscription is the desktop’s, in %s', (language, claude, gemini) => {
    setLanguageForTest(language);
    expect([providerName('claude-code'), providerName('antigravity')]).toEqual([claude, gemini]);
    expect(routeName('claude-code/opus')).toBe(`${claude} · opus`);
    expect(routeName('antigravity/gemini-3/pro')).toBe(`${gemini} · gemini-3/pro`);
    expect(formatSelection({ model: 'claude-code/opus', thinking: 'high', tier: null })).toBe(`${claude} · opus · high`);
    expect(modelEffort('claude-code/opus', 'high')).toBe(`${claude} · opus · high`);
    expect(providerTitle('claude-code')).toBe(claude);
    expect(statsSummary({ byProvider: [{ provider: 'antigravity' }] }, 'all').providers?.[0].name).toBe(gemini);
    const profiles = { profiles: { mine: { orchestrator: { model: 'claude-code/opus' } } } };
    expect(parseProfiles({ status: 'ok', value: profiles }).summary.mine).toMatch(new RegExp(`^${claude} · opus`));
  });

  it('is apart from the same company by API key, whose names and routes stay', () => {
    expect([providerName('anthropic'), providerName('google'), providerName('zai', 'Z.ai'), providerName('zai'), providerName('constructor')]).toEqual(['Claude', 'Gemini', 'Z.ai', 'zai', 'constructor']);
    expect([routeName('anthropic/claude-opus-4-1'), routeName('gpt-5'), routeName('constructor/x')]).toEqual(['anthropic/claude-opus-4-1', 'gpt-5', 'constructor/x']);
    expect(formatSelection({ model: 'openai/gpt-5', thinking: 'low', tier: 'fast' })).toBe('openai/gpt-5 · low · Fast');
  });

  it('leaves the ids that are sent, and finds a subscription by its name', () => {
    const models = parseModels({ models: [{ id: 'opus', name: 'Opus', provider: 'claude-code' }, { id: 'claude-opus-4-1', name: 'Claude Opus 4.1', provider: 'anthropic' }] });
    expect(models.map(({ provider, id, providerName: name }) => [provider, id, name])).toEqual([
      ['claude-code', 'opus', 'Anthropic · subscription'],
      ['anthropic', 'claude-opus-4-1', 'Claude'],
    ]);
    expect(orderModels(models, null, 'subscription').map((m) => m.provider)).toEqual(['claude-code']);
  });
});
