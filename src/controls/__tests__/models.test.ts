import { orderModels, type ModelOption } from '../controls';

const m = (provider: string, id: string): ModelOption => ({ id, name: id.toUpperCase(), provider, providerName: provider, contextWindow: null, reasoning: false, images: false });

describe('orderModels (the desktop model picker)', () => {
  const catalog = [m('openai', 'gpt-5'), m('anthropic', 'sonnet'), m('openai', 'gpt-4'), m('Zed', 'z1'), m('anthropic', 'opus'), m('a_b', 'x'), m('a-b', 'y')];

  it('puts the current model first with its whole provider, then providers by name, catalog order within', () => {
    expect(orderModels(catalog, { provider: 'openai', id: 'gpt-4' }, '').map((x) => `${x.provider}/${x.id}`)).toEqual([
      'openai/gpt-4',
      'openai/gpt-5',
      'a_b/x',
      'a-b/y',
      'anthropic/sonnet',
      'anthropic/opus',
      'Zed/z1',
    ]);
  });

  it('searches name, id and provider after grouping', () => {
    expect(orderModels(catalog, null, 'ANTHROPIC').map((x) => x.id)).toEqual(['sonnet', 'opus']);
    expect(orderModels(catalog, null, 'gpt-').map((x) => x.id)).toEqual(['gpt-5', 'gpt-4']);
  });
});
