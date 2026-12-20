import { render, screen } from '@testing-library/react-native';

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
