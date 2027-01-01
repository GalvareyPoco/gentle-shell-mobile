import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { ConversationView } from '../../conversation/ui/ConversationView';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import type { SessionEntry } from '../../relay/protocol';
import { SignInContext } from '../../shell/SignInContext';
import { fakeRelay, pump } from '../../testing/relayHarness';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
afterEach(() => resetLanguageForTest());

const OPUS = { id: 'opus', name: 'Opus 5', provider: 'claude-code', contextWindow: 200000, reasoning: true, input: ['text', 'image'] };
const GEMINI = { id: 'gemini-3-pro', name: 'Gemini 3 Pro', provider: 'antigravity', contextWindow: 1000000, reasoning: true, input: ['text'] };
const NOT_SIGNED_IN = { provider: 'claude-code', why: "Claude isn't signed in. Sign in, then send your message again.", signIn: true, command: 'claude auth login' };
const LATE = { provider: 'antigravity', why: 'it took too long' };
const CHIP = 'Model: Claude Sonnet 4.5. Change it';

async function open({ login = true, ...entry }: Partial<SessionEntry> & { login?: boolean } = {}) {
  const relay = fakeRelay({ hello: { type: 'hello', version: 1, login }, sessions: [{ id: 's-1', title: 'T', cwd: '/home/me/shop', state: 'idle', ...entry }] });
  const agent = relay.host.conversation('s-1').controls;
  const signIn = jest.fn();
  await pump();
  await relay.client.list();
  await render(
    <SignInContext.Provider value={signIn}>
      <ConversationView relay={relay.client} machineId="m-1" sessionId="s-1" title="T" machineName="Box" onBack={() => undefined} />
    </SignInContext.Provider>,
  );
  await pump();
  return { relay, agent, signIn };
}
const press = async (label: string) => {
  await fireEvent.press(screen.getByLabelText(label));
  await pump();
};
const sheet = () => within(screen.getByLabelText('Model sheet'));
const reads = (relay: Awaited<ReturnType<typeof open>>['relay']) => relay.commands().filter((c) => c.type === 'get_available_models').length;

describe('the models of a subscription', () => {
  it('are headed by its name, apart from the API key’s, and chosen by their own ids', async () => {
    const { relay, agent } = await open();
    agent.models = [...agent.models, OPUS];
    await press(CHIP);
    expect(sheet().getByText('ANTHROPIC')).toBeTruthy();
    expect(sheet().getByText('Anthropic · subscription')).toBeTruthy();
    expect(sheet().queryByText(/claude-code/i)).toBeNull();
    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('Anthropic · suscripción')).toBeTruthy();
    await act(async () => resetLanguageForTest());
    await press('Opus 5');
    expect(relay.commands()).toContainEqual({ type: 'set_model', provider: 'claude-code', modelId: 'opus' });
  });

  it('are still looked for while the machine says so, and the list is read again when it says they changed', async () => {
    const { relay, agent } = await open();
    agent.loading = true;
    await press(CHIP);
    expect(sheet().getByText('Loading more models…')).toBeTruthy();
    expect(sheet().getByLabelText('GPT-5')).toBeTruthy();
    expect(reads(relay)).toBe(1);
    agent.loading = false;
    agent.models = [...agent.models, OPUS];
    await act(async () => relay.host.modelsChanged('s-1'));
    expect(sheet().getByLabelText('GPT-5')).toBeTruthy();
    await pump();
    expect(reads(relay)).toBe(2);
    expect(sheet().getByLabelText('Opus 5')).toBeTruthy();
    expect(sheet().queryByText('Loading more models…')).toBeNull();
    await press('Close');
    await act(async () => relay.host.modelsChanged('s-1'));
    await pump();
    expect(reads(relay)).toBe(3);
  });

  it('are read again after a change that comes while they are being read', async () => {
    const { relay } = await open();
    await fireEvent.press(screen.getByLabelText(CHIP));
    await act(async () => relay.host.modelsChanged('s-1'));
    await pump();
    expect(reads(relay)).toBe(2);
  });

  it('are asked for by nobody who never read them', async () => {
    const { relay } = await open();
    await act(async () => relay.host.modelsChanged('s-1'));
    await pump();
    expect(reads(relay)).toBe(0);
  });

  it('are read again on a reconnection when the last answer wasn’t whole', async () => {
    const { relay, agent } = await open();
    agent.loading = true;
    await press(CHIP);
    await press('Close');
    agent.loading = false;
    await act(async () => relay.conn().drop('gone'));
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(reads(relay)).toBe(2);
    await press(CHIP);
    expect(sheet().queryByText('Loading more models…')).toBeNull();
  });

  it('that are missing say why, with Sign in for the one that lacks it and its command to copy', async () => {
    const { agent, signIn } = await open();
    agent.unavailable = [NOT_SIGNED_IN, LATE, { provider: 'x' }, null as never];
    await press(CHIP);
    expect(sheet().getByText('Anthropic · subscription')).toBeTruthy();
    expect(sheet().getByText(NOT_SIGNED_IN.why)).toBeTruthy();
    expect(sheet().getByText('claude auth login').props.accessibilityActions).toContainEqual({ name: 'copy', label: 'Copy' });
    expect(sheet().getByText('Gemini · subscription')).toBeTruthy();
    expect(sheet().getByText(LATE.why)).toBeTruthy();
    expect(sheet().getAllByRole('button', { name: /^Sign in/ })).toHaveLength(1);
    await press('Sign in to Anthropic · subscription');
    expect(signIn.mock.calls).toEqual([['m-1', 'claude-code']]);
    expect(screen.queryByLabelText('Model sheet')).toBeNull();
  });

  it('that are missing on a server that can’t sign in leave the command alone', async () => {
    const { agent } = await open({ login: false });
    agent.unavailable = [NOT_SIGNED_IN];
    await press(CHIP);
    expect(sheet().getByText('claude auth login')).toBeTruthy();
    expect(sheet().queryByRole('button', { name: /^Sign in/ })).toBeNull();
  });

  it('of a server from before are listed as always, with nothing about any missing', async () => {
    const { relay } = await open();
    await press(CHIP);
    expect(reads(relay)).toBe(1);
    expect(sheet().queryByText('Loading more models…')).toBeNull();
    expect(sheet().queryByRole('button', { name: /^Sign in/ })).toBeNull();
    expect(sheet().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Close', 'Claude Sonnet 4.5, current', 'Claude Opus 4.1', 'Claude Haiku 4.5', 'GPT-5', 'GPT-5 mini']);
    await act(async () => relay.conn().drop('gone'));
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(reads(relay)).toBe(1);
  });
});

describe('a change of model that takes long', () => {
  async function changing(entry: Partial<SessionEntry> = {}) {
    const env = await open(entry);
    env.agent.models = [...env.agent.models, OPUS, GEMINI];
    env.relay.host.holdsModels = true;
    await press(CHIP);
    await press('Opus 5');
    return env;
  }

  it('says it is changing until the machine answers, with no limit of our own', async () => {
    const request = jest.spyOn(jest.requireActual<typeof import('../../relay/client')>('../../relay/client').RelayClient.prototype, 'request');
    const { relay } = await changing();
    expect(request.mock.calls.find(([, command]) => command.type === 'set_model')?.[2]).toEqual({ timeout: false });
    request.mockRestore();
    expect(sheet().getByText('Changing to Opus 5…')).toBeTruthy();
    await press('Close');
    expect(screen.getByLabelText('Changing to Opus 5…')).toBeTruthy();
    expect(screen.getByText('Claude Sonnet 4.5 → Opus 5')).toBeTruthy();
    await act(async () => relay.host.settleModel('s-1'));
    await pump();
    expect(screen.getByLabelText('Model: Opus 5. Change it')).toBeTruthy();
    expect(screen.queryByText(/→/)).toBeNull();
  });

  it('says it goes on with that model when its work ends, as the list has it', async () => {
    const { relay } = await changing({ state: 'working' });
    expect(sheet().getByText('This session goes on with Opus 5 once its work ends')).toBeTruthy();
    await press('Close');
    expect(screen.getByLabelText('This session goes on with Opus 5 once its work ends')).toBeTruthy();
    await act(async () => relay.host.settleModel('s-1'));
    await pump();
    expect(screen.getByLabelText('Model: Opus 5. Change it')).toBeTruthy();
  });

  it('chosen on another device shows here too, by its id while its name isn’t known, and the new model after it', async () => {
    const { relay, agent } = await open({ state: 'working', nextModel: 'claude-code/opus' });
    expect(screen.getByLabelText('This session goes on with opus once its work ends')).toBeTruthy();
    agent.models = [...agent.models, OPUS];
    agent.model = OPUS;
    await act(async () => relay.host.setSessions([{ id: 's-1', title: 'T', state: 'idle', agent: 'claude' }]));
    await pump();
    expect(screen.getByLabelText('Model: Opus 5. Change it')).toBeTruthy();
  });

  it('that is refused shows its text, in the picker or over the composer once it closed', async () => {
    const why = "could not change its model: Claude isn't signed in";
    const { relay } = await changing();
    await act(async () => relay.host.settleModel('s-1', why));
    await pump();
    expect(sheet().getByText(why)).toBeTruthy();
    expect(sheet().queryByText(/^Changing to/)).toBeNull();
    await press('Gemini 3 Pro');
    expect(sheet().queryByText(why)).toBeNull();
    await press('Close');
    await act(async () => relay.host.settleModel('s-1', why));
    await pump();
    expect(screen.getByLabelText(CHIP)).toBeTruthy();
    await fireEvent.press(screen.getByText(why));
    expect(screen.queryByText(why)).toBeNull();
  });

  it('says it is changing, and why not, outside what scrolls', async () => {
    const { relay } = await changing();
    expect(within(screen.getByTestId('sheet-pinned')).getByText('Changing to Opus 5…')).toBeTruthy();
    await act(async () => relay.host.settleModel('s-1', 'Claude refused it'));
    await pump();
    expect(within(screen.getByTestId('sheet-pinned')).getByText('Claude refused it')).toBeTruthy();
  });

  it('lets another be chosen meanwhile: the first one’s refusal is no error, and the picker waits for the last', async () => {
    const { relay } = await changing();
    await press('Gemini 3 Pro');
    expect(relay.commands().filter((c) => c.type === 'set_model').map((c) => c.modelId)).toEqual(['opus', 'gemini-3-pro']);
    expect(sheet().getByText('Changing to Gemini 3 Pro…')).toBeTruthy();
    expect(screen.queryByText(/chosen instead/)).toBeNull();
    await act(async () => relay.host.settleModel('s-1'));
    await pump();
    expect(screen.queryByLabelText('Model sheet')).toBeNull();
    expect(screen.getByLabelText('Model: Gemini 3 Pro. Change it')).toBeTruthy();
  });

  it('replaced from another device is no error either', async () => {
    const { relay } = await changing();
    await act(async () => relay.host.settleModel('s-1', 'Another model was chosen instead'));
    await pump();
    expect(screen.queryByText(/chosen instead/)).toBeNull();
    expect(screen.queryByText(/^Changing to/)).toBeNull();
  });

  it('answered after its picker closed leaves another sheet open', async () => {
    const { relay } = await changing();
    await press('Close');
    await press('Effort: medium. Change it');
    await act(async () => relay.host.settleModel('s-1'));
    await pump();
    expect(screen.getByLabelText('Effort sheet')).toBeTruthy();
  });

  it('ends with a dropped connection, saying the outcome is unknown', async () => {
    const { relay } = await changing();
    await act(async () => relay.conn().drop('gone'));
    await pump();
    expect(sheet().getByText(/^The outcome is unknown/)).toBeTruthy();
    await act(async () => relay.host.setSessions([{ id: 's-1', title: 'T', state: 'idle' }]));
    await act(async () => relay.client.reconnectNow());
    await act(async () => void relay.client.list());
    await pump();
    expect(sheet().queryByText(/^Changing to/)).toBeNull();
  });

  it('that the machine did make, though its answer was lost, takes the notice away', async () => {
    const { relay, agent } = await changing();
    await act(async () => relay.conn().drop('gone'));
    await pump();
    expect(sheet().getByText(/^The outcome is unknown/)).toBeTruthy();
    agent.model = OPUS;
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(sheet().queryByText(/^The outcome is unknown/)).toBeNull();
  });
});
