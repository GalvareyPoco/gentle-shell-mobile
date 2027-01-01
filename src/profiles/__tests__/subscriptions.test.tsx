import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { button, FOLDER, openEditor, press, pressIn } from '../../testing/profiles/editor';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { ProfilesEditor } from '../ProfilesEditor';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true), getStringAsync: jest.fn(async () => '') }));

const OPUS = { id: 'opus', name: 'Opus 5', provider: 'claude-code', reasoning: true };
const GEMINI = { id: 'gemini-3-pro', name: 'Gemini 3 Pro', provider: 'antigravity', reasoning: true };
const OPUS_ROUTE = 'Anthropic · subscription · opus';
const GEMINI_ROUTE = 'Gemini · subscription · gemini-3-pro';
const REFUSED = "Antigravity can't do reviews: it needs its tools to start, and a review has none.";

async function open(routes: Record<string, unknown> = {}) {
  const env = await openEditor({
    prepare: (fake) => {
      fake.agentDefinitions = ['review-risk', 'review-refuter', 'scout'].map((name) => ({ name, source: 'package' }));
      fake.profiles = { kind: 'gentle-pi.agent_model_profiles', version: 1, active: 'mine', profiles: { mine: routes } };
    },
  });
  const controls = env.relay.host.conversation('s1').controls;
  controls.models = [...controls.models, OPUS, GEMINI];
  await act(async () => env.relay.host.modelsChanged('s1'));
  await pump();
  await press(/^mine/);
  const save = async () => {
    await press('Save');
    return (env.fake.profiles.profiles as Record<string, unknown>).mine;
  };
  const reads = () => env.relay.commands().filter((c) => c.type === 'get_available_models').length;
  return { ...env, controls, save, reads };
}
const models = (target: string) => within(screen.getByLabelText(`Model for ${target} sheet`));

describe('a profile with models of a subscription', () => {
  it('names them, and saves the route the machine knows', async () => {
    const { save } = await open({ scout: { model: 'claude-code/opus', thinking: 'high' } });
    expect(button(`Model for Other agents: ${OPUS_ROUTE}`)).toBeTruthy();
    await press('Model for orchestrator: leave untouched');
    expect(models('orchestrator').queryByText(/claude-code\//)).toBeNull();
    expect(models('orchestrator').getByRole('button', { name: 'openai/gpt-5' })).toBeTruthy();
    await pressIn('Model for orchestrator', GEMINI_ROUTE);
    expect(await save()).toEqual({ scout: { model: 'claude-code/opus', thinking: 'high' }, orchestrator: { model: 'antigravity/gemini-3-pro' } });
  });

  it('reads the list again when the machine says it changed, and says what is missing meanwhile', async () => {
    const { relay, controls, reads } = await open();
    const before = reads();
    controls.models = [];
    controls.loading = true;
    controls.unavailable = [{ provider: 'claude-code', why: 'it took too long' }];
    await act(async () => relay.host.modelsChanged('s1'));
    await pump();
    expect(reads()).toBe(before + 1);
    await press('Model for orchestrator: leave untouched');
    expect(models('orchestrator').getByText('Loading more models…')).toBeTruthy();
    expect(models('orchestrator').getByText('it took too long')).toBeTruthy();
    controls.models = [OPUS];
    controls.loading = false;
    controls.unavailable = [];
    await act(async () => relay.host.modelsChanged('s1'));
    await pump();
    expect(models('orchestrator').getByRole('button', { name: OPUS_ROUTE })).toBeTruthy();
    expect(models('orchestrator').queryByText('Loading more models…')).toBeNull();
  });
});

describe('a review and Antigravity', () => {
  it('isn’t offered to one, nor to all of them', async () => {
    await open();
    await press('Model for Review: inherit');
    expect(models('Review').getByRole('button', { name: OPUS_ROUTE })).toBeTruthy();
    expect(models('Review').queryByRole('button', { name: GEMINI_ROUTE })).toBeNull();
    await act(async () => fireEvent.press(models('Review').getByRole('button', { name: 'Close' })));
    await press('Review: 2 agents');
    await press('Model for review-risk: inherit');
    expect(models('review-risk').queryByRole('button', { name: GEMINI_ROUTE })).toBeNull();
  });

  it('chosen for every agent leaves the reviews their model, and says so', async () => {
    const { save } = await open({ 'review-risk': { model: 'openai/gpt-5' } });
    await press('Model for All agents: mixed');
    await pressIn('Model for All agents', GEMINI_ROUTE);
    expect(screen.getByText("The reviews keep their model: Antigravity can't do them without its tools.")).toBeTruthy();
    expect(await save()).toEqual({ 'review-risk': { model: 'openai/gpt-5' }, orchestrator: { model: 'antigravity/gemini-3-pro' }, scout: { model: 'antigravity/gemini-3-pro' } });
  });

  it('already in the file is told and stays', async () => {
    const { save } = await open({ 'review-risk': { model: 'antigravity/gemini-3-pro' } });
    expect(screen.getByText(REFUSED)).toBeTruthy();
    await press('Model for orchestrator: leave untouched');
    await pressIn('Model for orchestrator', 'openai/gpt-5');
    expect(await save()).toEqual({ 'review-risk': { model: 'antigravity/gemini-3-pro' }, orchestrator: { model: 'openai/gpt-5' } });
  });

  it('says nothing of any other model or role', async () => {
    await open({ 'review-risk': { model: 'claude-code/opus' }, scout: { model: 'antigravity/gemini-3-pro' } });
    expect(screen.queryByText(REFUSED)).toBeNull();
  });
});

it('the profiles of a session Claude runs say they aren’t there, not that the machine is old', async () => {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: FOLDER, state: 'idle', agent: 'claude' }] });
  await pump();
  await relay.client.list();
  await render(<ProfilesEditor link={new DesktopLink(relay.client, 's1')} machine="Box" session folder={FOLDER} />);
  await pump();
  expect(screen.getByText('Profiles aren’t available with Claude. Open them from a session Gentle Shell runs.')).toBeTruthy();
});
