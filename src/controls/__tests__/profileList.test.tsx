import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { SessionControls } from '../controls';
import { parseProfiles } from '../controls';
import { ProfileSheet } from '../sheets/ProfileSheet';

const VALUE = { kind: 'gentle-pi.agent_model_profiles', version: 1, active: 'balanced', profiles: { balanced: { orchestrator: { model: 'a/b' } }, deep: {} } };
const answer = (status: string, value: unknown = VALUE) => ({ store: 'profiles', scope: 'global', readOnly: false, status, revision: 'r', layers: [], writeTargets: [], ...(value ? { value } : {}) });

describe('parseProfiles: the store’s status decides', () => {
  it('ok: the profiles, the default marked', () => {
    const list = parseProfiles(answer('ok'));
    expect(list.names).toEqual(['balanced', 'deep']);
    expect(list.active).toBe('balanced');
    expect(list.unavailable).toBeNull();
  });

  it.each([
    ['invalid', 'Gentle Shell reports its profiles store as invalid, so no profile can be used from here. Fix or remove profiles.json on the machine.'],
    ['missing', 'Gentle Shell has no profiles store on this machine yet. Create one in Profiles.'],
    ['broken', 'Gentle Shell’s answer about its profiles store could not be read, so no profile can be used from here.'],
  ])('%s: nothing listed, with the reason (even if a value came along)', (status, reason) => {
    const list = parseProfiles(answer(status));
    expect(list.names).toEqual([]);
    expect(list.active).toBeNull();
    expect(list.unavailable).toBe(reason);
  });
});

describe('ProfileSheet with a store that is not ok', () => {
  it('shows the reason and offers no profile to use in this session', async () => {
    const controls = { readProfiles: async () => null, applyProfile: jest.fn() } as unknown as SessionControls;
    await render(<ProfileSheet controls={controls} list={parseProfiles(answer('invalid'))} current={null} onClose={() => undefined} />);
    expect(screen.getByText('Gentle Shell reports its profiles store as invalid, so no profile can be used from here. Fix or remove profiles.json on the machine.')).toBeTruthy();
    expect(screen.queryByText('balanced')).toBeNull();
    expect(screen.queryByText('No profiles on this machine yet. Make one in Gentle Shell on the computer.')).toBeNull();
  });
});

describe('parseProfiles: every agent’s route, for the search', () => {
  const value = {
    ...VALUE,
    active: 'work',
    profiles: {
      work: { orchestrator: { model: 'a/opus', thinking: 'high', tier: 'fast', budget: 3 }, scout: 'z/glm' },
      broken: null,
      list: [],
      Alpha: { orchestrator: { model: 7, thinking: 'loud' }, scout: 3 },
    },
  };

  it('keeps the document’s order and drops a malformed profile alone', () => {
    expect(parseProfiles(answer('ok', value)).profiles).toEqual([
      ['work', { orchestrator: { model: 'a/opus', thinking: 'high', tier: 'fast' }, scout: { model: 'z/glm', thinking: null, tier: null } }],
      ['Alpha', { orchestrator: { model: null, thinking: null, tier: null }, scout: { model: null, thinking: null, tier: null } }],
    ]);
  });

  it('leaves names and summary as they were', () => {
    const list = parseProfiles(answer('ok', { ...value, profiles: { work: value.profiles.work, deep: {}, Alpha: { orchestrator: { model: 'b/c' } } } }));
    expect(list.names).toEqual(['Alpha', 'deep', 'work']);
    expect(list.summary).toEqual({ Alpha: 'b/c · 1 agent', deep: 'keeps the session’s model', work: 'a/opus · high · 2 agents' });
    expect(list.active).toBe('work');
  });

  it('has none in a store that is not ok', () => {
    expect(parseProfiles(answer('invalid')).profiles).toBeUndefined();
  });
});

describe('ProfileSheet: finding a profile', () => {
  const NAMES = [...Array.from({ length: 9 }, (_, i) => `bench-${i + 1}`), 'claude', 'claude-a', 'solo'];
  const profiles = Object.fromEntries(NAMES.map((name) => [name, { orchestrator: { model: `x/${name}` } }]));
  const list = parseProfiles(answer('ok', { ...VALUE, active: 'bench-2', profiles: { ...profiles, solo: { orchestrator: { model: 'x/y' }, scout: { model: 'zai/glm-5.3', thinking: 'low' } } } }));
  const SEARCH = 'Switch profile: name, model or effort';

  async function open(current: string | null = 'claude-a', given = list) {
    const applyProfile = jest.fn(async () => ({ status: 'applied', notes: [] }));
    const controls = { readProfiles: async () => null, applyProfile } as unknown as SessionControls;
    await render(<ProfileSheet controls={controls} list={given} current={current} onClose={() => undefined} />);
    return applyProfile;
  }
  const shown = () => screen.getAllByRole('button').map((b) => String(b.props.accessibilityLabel).replace(', current', '')).filter((name) => NAMES.includes(name));
  const search = (text: string) => act(async () => fireEvent.changeText(screen.getByLabelText(SEARCH), text));

  it('lists the ones in use first, the session’s before the default, then every group open', async () => {
    await open();
    expect(shown()).toEqual(['claude-a', 'bench-2', 'bench-1', 'bench-3', 'bench-4', 'bench-5', 'bench-6', 'bench-7', 'bench-8', 'bench-9', 'claude', 'solo']);
    expect(screen.getByRole('header', { name: 'In use' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'bench, 8' })).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Others, 1' })).toBeTruthy();
  });

  it('marks the default', async () => {
    await open();
    expect(screen.getByText('default · x/bench-2 · 1 agent')).toBeTruthy();
  });

  it('searches the model and effort of every agent, and applies what it found', async () => {
    const applied = await open();
    await search('GLM low');
    expect(shown()).toEqual(['solo']);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'solo' })));
    expect(applied).toHaveBeenCalledWith('solo', undefined, expect.anything());
  });

  it('says when none matches, and shows every one again once cleared', async () => {
    await open();
    await search('missing');
    expect(shown()).toEqual([]);
    expect(screen.getByText('No profile matches.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Clear the search' })));
    expect(shown()).toHaveLength(NAMES.length);
  });

  it('a list without routes is searched by name', async () => {
    await open(null, { names: ['deep', 'fast'], active: null, summary: { deep: '', fast: '' } });
    await search('fas');
    expect(screen.getByRole('button', { name: 'fast' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'deep' })).toBeNull();
  });
});
