import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import type { FakeDesktop } from '../../relay/fakeControls';
import { fakeBack } from '../../testing/shell/testBack';
import { restoreWindow, setWindow } from '../../testing/shell/testWindow';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { appCompactList } from '../compact';
import { ProfilesEditor } from '../ProfilesEditor';

type Rec = Record<string, unknown>;

let back: ReturnType<typeof fakeBack>;
beforeEach(() => {
  back = fakeBack();
});
afterEach(async () => {
  back.restore();
  await restoreWindow();
  await act(async () => appCompactList().set(false));
});

const REVIEWERS = ['review-risk', 'review-reliability', 'review-readability'];
const TEAM = ['orchestrator', 'gentle-ai-explore', 'gentle-ai-worker', 'jd-fix-agent', ...REVIEWERS, 'mine'];
const route = (model: string, thinking?: string) => ({ model, ...(thinking ? { thinking } : {}) });

function library(fake: FakeDesktop) {
  const bench = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`bench-${i + 1}`, { orchestrator: route('zai/glm-5.3', 'low') }]));
  fake.profiles = {
    kind: 'gentle-pi.agent_model_profiles',
    version: 1,
    active: 'work',
    profiles: {
      ...bench,
      work: {
        orchestrator: route('openai/gpt-6.3-astra', 'high'),
        'review-risk': { ...route('zai/glm-5.3', 'low'), budget: 5 },
        'review-reliability': route('zai/glm-5.3', 'low'),
        'review-readability': route('openai/gpt-5', 'high'),
      },
      solo: { orchestrator: route('openai/gpt-5'), mine: route('xai/grok-5', 'medium') },
    },
  };
  fake.agentDefinitions = TEAM.filter((name) => name !== 'orchestrator').map((name) => ({ name, description: '', source: 'package' }));
}

async function open(options: { width?: number; prepare?(fake: FakeDesktop): void } = {}) {
  await setWindow(options.width ?? 400);
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  await pump();
  library(relay.host.desktop);
  options.prepare?.(relay.host.desktop);
  const link = new DesktopLink(relay.client, 's1');
  const writes = () =>
    relay
      .sent('desktop')
      .map((m) => JSON.parse(String(m.payload)) as { method: string; params: Rec })
      .filter((d) => d.method === 'set_config');
  const view = await render(<ProfilesEditor link={link} machine="Workstation" session folder="/home/me/shop" />);
  await pump();
  return { fake: relay.host.desktop, writes, view };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const press = async (name: string | RegExp) => {
  await act(async () => fireEvent.press(button(name)));
  await pump();
};
const pick = async (control: string, sheet: string, option: string) => {
  await press(control);
  await act(async () => fireEvent.press(within(screen.getByLabelText(`${sheet} sheet`)).getByRole('button', { name: option })));
  await pump();
};
const search = (text: string) => act(async () => fireEvent.changeText(screen.getByLabelText('Name, model or effort'), text));
const listed = () =>
  screen
    .getAllByRole('button')
    .map((b) => String(b.props.accessibilityLabel).split(', ')[0])
    .filter((name) => /^(bench-\d|work|solo)$/.test(name));
const draftOf = (fake: FakeDesktop, name = 'work') => (fake.profiles.profiles as Record<string, Rec>)[name];

describe('the list', () => {
  it('has the ones in use first with where, then the groups', async () => {
    await open({ prepare: (fake) => {
      fake.pins.local = 'bench-2';
      fake.bindings.set('s1', { kind: 'explicit', profile: 'solo', origin: 'session' });
    } });
    expect(screen.getByRole('header', { name: 'In use' })).toBeTruthy();
    expect(listed()).toEqual(['solo', 'work', 'bench-2']);
    expect(button('bench, 8').props.accessibilityState).toMatchObject({ expanded: false });
    expect(button('solo, session')).toBeTruthy();
    expect(button('work, default')).toBeTruthy();
    expect(button('bench-2, repo')).toBeTruthy();
  });

  it('a group of more than eight starts folded; a tap opens and folds it', async () => {
    await open();
    expect(listed()).toEqual(['work', 'solo']);
    expect(button('bench, 9').props.accessibilityState).toMatchObject({ expanded: false });
    await press('bench, 9');
    expect(listed()).toHaveLength(11);
    expect(button('bench, 9').props.accessibilityState).toMatchObject({ expanded: true });
    await press('bench, 9');
    expect(listed()).toEqual(['work', 'solo']);
  });

  it('search reaches folded groups by name, model or effort, counts them and clears', async () => {
    await open();
    await search('glm LOW');
    expect(listed()).toHaveLength(10);
    expect(screen.getByText('10 of 11 profiles')).toBeTruthy();
    await search('grok');
    expect(listed()).toEqual(['solo']);
    await press('Clear the search');
    expect(listed()).toEqual(['work', 'solo']);
  });

  it('with no match says so and offers every one again', async () => {
    await open();
    await search('missing');
    expect(screen.getByText('No profile matches.')).toBeTruthy();
    await press('Show all 11');
    expect(listed()).toEqual(['work', 'solo']);
  });

  it('the compact view puts each profile on one line and stays after closing', async () => {
    const env = await open();
    expect(screen.getByText('gpt-6.3-astra · high')).toBeTruthy();
    await press('Compact list');
    expect(screen.queryByText('gpt-6.3-astra · high')).toBeNull();
    expect(button('work, default')).toBeTruthy();
    expect(screen.getByText('gpt-5')).toBeTruthy();
    await act(async () => env.view.unmount());
    await open();
    expect(button('Comfortable list')).toBeTruthy();
    await press('Comfortable list');
    expect(screen.getByText('gpt-6.3-astra · high')).toBeTruthy();
  });

  it('New profile makes one and shows it; back in the list its group is open', async () => {
    const env = await open();
    await press('New profile');
    await act(async () => fireEvent.changeText(screen.getByLabelText('New empty profile'), 'bench-new'));
    await press('OK');
    expect(env.writes()).toHaveLength(1);
    expect(draftOf(env.fake, 'bench-new')).toEqual({});
    expect(button('Save')).toBeTruthy();
    await press('All profiles');
    expect(button('bench, 10').props.accessibilityState).toMatchObject({ expanded: true });
    expect(button('bench-new').props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe('list and editor by the screen’s own width', () => {
  it('under 800 take turns, the list first', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await press('work, default');
    expect(button('Save')).toBeTruthy();
    expect(screen.queryByLabelText('Name, model or effort')).toBeNull();
    await press('All profiles');
    expect(listed()).toEqual(['work', 'solo']);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('the search and what was folded are kept while the editor shows', async () => {
    await open();
    await search('bench-3');
    await press('bench-3');
    await press('All profiles');
    expect(listed()).toEqual(['bench-3']);
  });

  it('from 800 show side by side, without the way back', async () => {
    await open({ width: 1000 });
    expect(listed()).toEqual(['work', 'solo']);
    expect(button('Save')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'All profiles' })).toBeNull();
  });

  it('Android’s Back goes from the editor to the list, and is not taken with unsaved edits', async () => {
    await open();
    await act(async () => expect(back.press()).toBe(false));
    await press('work, default');
    await act(async () => expect(back.press()).toBe(true));
    expect(listed()).toEqual(['work', 'solo']);
    await act(async () => expect(back.press()).toBe(false));
    await press('work, default');
    await pick('Effort for orchestrator: high', 'Effort for orchestrator', 'low');
    await act(async () => expect(back.press()).toBe(false));
    expect(screen.getByText('1 unsaved')).toBeTruthy();
  });

  it('unsaved edits wait in the list, and another profile asks for them first', async () => {
    const env = await open();
    await press('work, default');
    await pick('Effort for orchestrator: high', 'Effort for orchestrator', 'low');
    await press('All profiles');
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    await press('solo');
    expect(screen.getByText('"work" has 1 unsaved edit(s)')).toBeTruthy();
    await act(async () => fireEvent.press(within(screen.getByLabelText('"work" has 1 unsaved edit(s) sheet')).getByRole('button', { name: 'Discard' })));
    await pump();
    expect(button('Model for orchestrator: openai/gpt-5')).toBeTruthy();
    expect(env.writes()).toEqual([]);
  });
});

describe('models by job', () => {
  const edit = async (prepare?: (fake: FakeDesktop) => void) => {
    const env = await open({ prepare });
    await press('work, default');
    return env;
  };

  it('shows a row per job with what most of its agents have and how many differ', async () => {
    await edit();
    for (const job of ['Orchestrator', 'Explore', 'Build', 'Review', 'Other agents']) expect(screen.getByRole('header', { name: job })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Judges' })).toBeNull();
    expect(button('Model for Review: zai/glm-5.3')).toBeTruthy();
    expect(button('Effort for Review: low')).toBeTruthy();
    expect(screen.getByText('1 agent differs from this')).toBeTruthy();
  });

  it('a job opens to set one agent; a lone agent’s job has nothing to open, except under Other', async () => {
    await edit();
    expect(screen.queryByTestId('route-review-risk')).toBeNull();
    await press('Review: 3 agents');
    for (const agent of REVIEWERS) expect(screen.getByTestId(`route-${agent}`)).toBeTruthy();
    await pick('Effort for review-readability: high', 'Effort for review-readability', 'low');
    expect(screen.getByText('1 unsaved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Explore: / })).toBeNull();
    await press('Other agents: 1 agents');
    expect(screen.getByTestId('route-mine')).toBeTruthy();
  });

  it('a job’s model is one draft of all its agents, saved in one write with their other fields kept', async () => {
    const env = await edit();
    await pick('Model for Review: zai/glm-5.3', 'Model for Review', 'openai/gpt-5');
    expect(screen.getByText('2 unsaved')).toBeTruthy();
    expect(env.writes()).toEqual([]);
    await press('Save');
    expect(env.writes()).toHaveLength(1);
    expect(draftOf(env.fake)).toEqual({
      orchestrator: route('openai/gpt-6.3-astra', 'high'),
      'review-risk': { model: 'openai/gpt-5', thinking: 'low', budget: 5 },
      'review-reliability': route('openai/gpt-5', 'low'),
      'review-readability': route('openai/gpt-5', 'high'),
    });
  });

  it('All agents sets the orchestrator too, and reads mixed where they differ', async () => {
    const env = await edit();
    expect(button('Model for All agents: mixed')).toBeTruthy();
    await pick('Effort for All agents: mixed', 'Effort for All agents', 'medium');
    expect(button('Effort for All agents: medium')).toBeTruthy();
    await press('Save');
    expect(Object.keys(draftOf(env.fake)).sort()).toEqual([...TEAM].sort());
    expect(Object.values(draftOf(env.fake)).every((r) => (r as Rec).thinking === 'medium')).toBe(true);
  });

  it('offers only the efforts the model takes, and keeps the nearest one when the model changes', async () => {
    await edit((fake) => void ((draftOf(fake).orchestrator as Rec).thinking = 'max'));
    await pick('Model for orchestrator: openai/gpt-6.3-astra', 'Model for orchestrator', 'openai/gpt-5');
    await press('Effort for orchestrator: high');
    const sheet = within(screen.getByLabelText('Effort for orchestrator sheet'));
    expect(sheet.queryByRole('button', { name: 'max' })).toBeNull();
    expect(sheet.getByRole('button', { name: 'high' })).toBeTruthy();
  });

  it('the orchestrator left untouched follows its model’s effort', async () => {
    await edit();
    await pick('Model for orchestrator: openai/gpt-6.3-astra', 'Model for orchestrator', 'leave untouched');
    expect(button('Model for orchestrator: leave untouched')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Effort for orchestrator/ })).toBeNull();
    expect(screen.getByText('follows model')).toBeTruthy();
  });

  it('Fast is a switch where a model offers it, and says what it costs', async () => {
    const env = await edit();
    expect(screen.queryByRole('switch', { name: 'Fast: Review' })).toBeNull();
    const fast = () => screen.getByRole('switch', { name: 'Fast: All agents' });
    expect(fast().props.accessibilityState).toMatchObject({ checked: false });
    await act(async () => fireEvent.press(fast()));
    expect(fast().props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByText('All agents: Fast. Save keeps it in work. Fast depends on plan/model; subscription usage 2.5x or purchased credits 2x. API pricing differs.')).toBeTruthy();
    await press('Save');
    expect(draftOf(env.fake).orchestrator).toEqual({ model: 'openai/gpt-6.3-astra', thinking: 'high', tier: 'fast' });
    expect(draftOf(env.fake)['review-readability']).toEqual(route('openai/gpt-5', 'high'));
  });

  it('nothing is edited by job in a store this app can’t write', async () => {
    const env = await edit((fake) => fake.setRaw('profiles', JSON.stringify({ ...fake.profiles, id: 0 }).replace('"id":0', '"id":12345678901234567890')));
    for (const name of ['Model for Review: zai/glm-5.3', 'Effort for All agents: mixed']) expect(button(name).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('switch', { name: 'Fast: All agents' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(env.writes()).toEqual([]);
  });
});
