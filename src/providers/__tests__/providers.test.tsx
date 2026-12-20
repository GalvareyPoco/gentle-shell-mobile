import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AppState, Linking } from 'react-native';

import { FakeConnection } from '../../relay/fakeTransport';
import type { RelayMessage } from '../../relay/protocol';
import { FleetProvider } from '../../state/FleetContext';
import { marksFleet } from '../../shell/testShell';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { groupProviders, parseLoginMessage, providerInitial } from '../model';
import { ProvidersPanel, ProvidersScreen, SIGN_IN_LINK_MAX_LENGTH } from '../ProvidersScreen';
import { CANCEL_DRAIN_MS, LoginSession, MIN_HELPER_GAP_MS, OPEN_LIMIT_MS, OPEN_TIMED_OUT, resetHelperLimits, type LoginPort } from '../session';
import type { Clock } from '../../relay/clock';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

const mockStored: [string, string][] = [];
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async (key: string, value: string) => void mockStored.push([key, value]),
    removeItem: async () => undefined,
  },
}));
const mockCopied: string[] = [];
const mockClipboard = { text: '' };
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async (text: string) => void mockCopied.push(text)),
  getStringAsync: jest.fn(async () => mockClipboard.text),
}));
const mockCapture: string[] = [];
const mockCaptureFails = { next: false };
jest.mock('expo-screen-capture', () => ({
  preventScreenCaptureAsync: jest.fn(async (key?: string) => {
    if (mockCaptureFails.next) {
      mockCaptureFails.next = false;
      throw new Error('FLAG_SECURE refused');
    }
    mockCapture.push(`prevent:${key}`);
  }),
  allowScreenCaptureAsync: jest.fn(async (key?: string) => void mockCapture.push(`allow:${key}`)),
}));

const KEY = 'sk-SECRET-key-0123456789';
const CODE = 'oauth-CODE-abcdef#state';

type Rec = Record<string, unknown>;

let consoleSpies: jest.SpyInstance[] = [];
let appStateListeners: ((state: string) => void)[] = [];
let sendSpy: jest.SpyInstance;

beforeEach(() => {
  // Every machine's limit on new helpers lives for the app's life: no test inherits another's.
  resetHelperLimits();
  jest.clearAllMocks();
  mockStored.length = 0;
  mockCopied.length = 0;
  mockCapture.length = 0;
  mockClipboard.text = '';
  // What really went over the wire (the fake's own history keeps only a redacted marker for an answer).
  sendSpy = jest.spyOn(FakeConnection.prototype, 'send');
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
  appStateListeners = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, fn: (state: string) => void) => {
    appStateListeners.push(fn);
    return { remove: () => (appStateListeners = appStateListeners.filter((l) => l !== fn)) };
  }) as unknown as typeof AppState.addEventListener);
});

afterEach(() => {
  jest.restoreAllMocks();
  resetLanguageForTest();
});

function setup(login = true) {
  const relay = fakeRelay({ hello: { type: 'hello', version: 1, login }, sessions: [] });
  /** Every message the phone sent as the fake recorded it, as JSON text. */
  const wire = () => relay.transport.connections.flatMap((c) => c.sent).map((m) => JSON.stringify(m));
  /** Every message the phone sent as it went out, as JSON text. */
  const sent = () => sendSpy.mock.calls.map((call) => JSON.stringify(call[0]));
  const inputs = () => relay.sent('login_input').map((m) => m.request as Rec);
  const loginId = () => String(relay.sent('login_open').slice(-1)[0]?.id);
  /** The machine sends `message` to the phone. */
  const deliver = async (message: RelayMessage) => {
    await act(async () => relay.conn().deliver(message));
    await pump();
  };
  return { relay, wire, sent, inputs, loginId, deliver };
}

/** Exactly one `login_input` carried `secret` out; nothing kept it: not the fakes' histories, storage, logs or the screen. */
function expectSecretOnlyInOne(env: ReturnType<typeof setup>, secret: string) {
  expect(env.sent().filter((m) => m.includes(secret))).toHaveLength(1);
  expect(env.sent().find((m) => m.includes(secret))).toMatch(/^\{"type":"login_input"/);
  expect(env.wire().filter((m) => m.includes(secret))).toHaveLength(0);
  expect(env.relay.host.login.received.filter((r) => JSON.stringify(r).includes(secret))).toHaveLength(0);
  expect(env.relay.host.login.received.filter((r) => r.type === 'response' && r.value === '[redacted]')).toHaveLength(1);
  expect(mockStored.some(([k, v]) => k.includes(secret) || v.includes(secret))).toBe(false);
  for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
  expect(JSON.stringify(screen.toJSON())).not.toContain(secret);
}

async function mount(env = setup(), demo = false, clock?: Clock) {
  const view = await render(<ProvidersPanel client={env.relay.client} machine="Workstation" demo={demo} clock={clock} />);
  await pump();
  return { env, view };
}

describe('model (providers/list.rs, render.rs, pi-rpc login.rs)', () => {
  it('groups as the desktop does: signed in, then subscriptions first among accounts, then API keys', () => {
    const providers = [
      { id: 'zai', name: 'Z.ai', configured: false, source: null, oauth: null, apiKey: { interactive: true } },
      { id: 'gh', name: 'GitHub Copilot', configured: false, source: null, oauth: { label: 'GitHub Copilot', subscription: false }, apiKey: null },
      { id: 'anthropic', name: 'Anthropic', configured: false, source: null, oauth: { label: 'Claude Pro/Max', subscription: true }, apiKey: null },
      { id: 'openai', name: 'OpenAI', configured: true, source: 'stored', oauth: null, apiKey: { interactive: true } },
    ];
    expect(groupProviders(providers, '').map((g) => [g.id, g.providers.map((p) => p.id)])).toEqual([
      ['signed_in', ['openai']],
      ['subscriptions', ['anthropic', 'gh']],
      ['api_keys', ['zai']],
    ]);
    expect(groupProviders(providers, 'git').map((g) => g.providers.map((p) => p.id))).toEqual([['gh']]);
    expect(providerInitial('Z.ai')).toBe('Z');
    expect(providerInitial('  9router')).toBe('9');
  });

  it('reads only the helper’s known messages', () => {
    expect(parseLoginMessage({ type: 'prompt', id: 3, prompt: { type: 'secret', message: 'Key?' } })).toEqual({ type: 'prompt', id: 3, prompt: { type: 'secret', message: 'Key?', placeholder: null } });
    expect(parseLoginMessage({ type: 'event', event: { type: 'device_code', userCode: 'AB', verificationUri: 'https://x.dev/d' } })).toEqual({ type: 'event', event: { type: 'device_code', userCode: 'AB', verificationUri: 'https://x.dev/d' } });
    expect(parseLoginMessage({ type: 'event', event: { type: 'new_kind' } })).toEqual({ type: 'event', event: { type: 'other' } });
    expect(parseLoginMessage({ type: 'prompt', id: 'x', prompt: {} })).toBeNull();
    expect(parseLoginMessage({ type: 'whatever' })).toBeNull();
  });
});

describe('ProvidersPanel: the list', () => {
  it('opens the machine’s helper, asks it for its providers and lists them as the desktop does', async () => {
    const { env } = await mount();
    expect(env.relay.sent('login_open')).toHaveLength(1);
    expect(env.inputs()).toEqual([{ type: 'list' }]);
    expect(screen.getByText('Credentials go to Workstation’s Gentle Shell auth.json, like /login there.')).toBeTruthy();
    expect(screen.getByText('SIGNED IN')).toBeTruthy();
    expect(screen.getByText('SUBSCRIPTIONS')).toBeTruthy();
    expect(screen.getByText('API KEYS')).toBeTruthy();
    // The groups' names in Spanish (en.json `providers.group.*`), from the same list.
    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('CON SESIÓN INICIADA')).toBeTruthy();
    expect(screen.getByText('SUSCRIPCIONES')).toBeTruthy();
    expect(screen.getByText('CLAVES DE API')).toBeTruthy();
    expect(screen.queryByText('SIGNED IN')).toBeNull();
    await act(async () => resetLanguageForTest());
    expect(screen.getByText('SIGNED IN')).toBeTruthy();
    const openai = screen.getByTestId('provider-openai');
    expect(within(openai).getByText('O')).toBeTruthy();
    expect(within(openai).getByText('signed in')).toBeTruthy();
    expect(within(openai).getByRole('button', { name: 'API key' })).toBeTruthy();
    expect(within(screen.getByTestId('provider-google')).getByText('env')).toBeTruthy();
    const anthropic = screen.getByTestId('provider-anthropic');
    expect(within(anthropic).getByText('Anthropic (Claude Pro/Max) · api.anthropic.com')).toBeTruthy();
    expect(within(anthropic).getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(within(screen.getByTestId('provider-github-copilot')).queryByRole('button', { name: 'API key' })).toBeNull();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Search providers'), 'zzz'));
    expect(screen.getByText('No providers match')).toBeTruthy();
  });

  it('is gated by the server’s `login` capability: an older server is named and nothing is opened', async () => {
    const { env } = await mount(setup(false));
    expect(env.relay.sent('login_open')).toHaveLength(0);
    expect(screen.getByText(/Workstation’s Gentle Shell server is older and can’t sign in to providers from here/)).toBeTruthy();
  });

  it('leaving the screen closes the helper there', async () => {
    const { env, view } = await mount();
    const [open] = env.relay.sent('login_open');
    await act(async () => view.unmount());
    await pump();
    expect(env.relay.sent('login_close')).toEqual([{ type: 'login_close', id: open.id }]);
    expect(env.relay.host.login.open).toEqual([]);
  });
});

describe('ProvidersPanel: an API key', () => {
  async function askKey() {
    const ctx = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    return ctx;
  }

  it('asks for it in a masked field with no autofill, autocapitalize or suggestions', async () => {
    const { env } = await askKey();
    expect(env.inputs()[1]).toEqual({ type: 'login', provider: 'openai', authType: 'api_key' });
    expect(screen.getByText('Sign in to')).toBeTruthy();
    expect(screen.getByText('Enter your OpenAI API key')).toBeTruthy();
    const field = screen.getByLabelText('Enter your OpenAI API key');
    expect(field.props).toMatchObject({ secureTextEntry: true, autoComplete: 'off', importantForAutofill: 'no', textContentType: 'none', autoCorrect: false, autoCapitalize: 'none', spellCheck: false });
  });

  it('sends it once, only in login_input, clears it, and keeps it out of storage, logs and the screen', async () => {
    const { env } = await askKey();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    // Typed, not sent: nothing carried it yet.
    expect(env.wire().some((m) => m.includes(KEY))).toBe(false);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    // What went out (the fake's own history keeps a redacted marker instead).
    const out = sendSpy.mock.calls.map((call) => call[0] as RelayMessage).filter((m) => m.type === 'login_input' && (m.request as Rec).type === 'response');
    expect(out.map((m) => m.request)).toEqual([{ type: 'response', id: expect.any(Number), value: KEY }]);
    expect(env.inputs().filter((r) => r.type === 'response')).toEqual([{ type: 'response', id: expect.any(Number), value: '[redacted]' }]);
    expect(screen.getByText('Signed in. Tabs without a conversation reload their models now; open a new tab for the others.')).toBeTruthy();
    expect(screen.queryByLabelText('Enter your OpenAI API key')).toBeNull();
    expectSecretOnlyInOne(env, KEY);
  });

  it('a refused key shows the helper’s error, which never carries it', async () => {
    const { env } = await askKey();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), 'not-a-key-XYZ'));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expect(screen.getByText('Invalid API key')).toBeTruthy();
    expectSecretOnlyInOne(env, 'not-a-key-XYZ');
  });

  it('a key typed and never sent goes nowhere: unmounting closes the helper and clears it', async () => {
    const { env, view } = await askKey();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    await act(async () => view.unmount());
    await pump();
    expect(env.wire().some((m) => m.includes(KEY))).toBe(false);
    expect(env.relay.sent('login_close')).toHaveLength(1);
    expect(mockStored).toEqual([]);
  });

  it('going to the background clears what was typed', async () => {
    await askKey();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe(KEY);
    await act(async () => appStateListeners.forEach((l) => l('background')));
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe('');
  });

  it('Cancel stops the sign-in there and clears the field; the fresh helper starts a second after the last one', async () => {
    const time = manualClock();
    const env = setup();
    await mount(env, false, time.clock);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    await pump();
    expect(env.inputs().filter((r) => String(r.type).startsWith('cancel')).map((r) => r.type)).toEqual(['cancel_prompt', 'cancel']);
    expect(env.wire().some((m) => m.includes(KEY))).toBe(false);
    expect(screen.getByText('Stopping the previous sign-in… A new sign-in helper starts in 1 s (this phone waits longer after repeated cancels).')).toBeTruthy();
    expect(env.relay.sent('login_open')).toHaveLength(1);
    await act(async () => time.fire(MIN_HELPER_GAP_MS));
    await pump();
    expect(env.relay.sent('login_open')).toHaveLength(2);
    expect(screen.getByTestId('provider-openai')).toBeTruthy();
  });
});

describe('ProvidersPanel: an account (a sign-in page, then a code)', () => {
  it('shows the page’s host and opens it only on a tap; the code goes once, masked', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    expect(env.inputs()[1]).toEqual({ type: 'login', provider: 'anthropic', authType: 'oauth' });
    // Nothing opened by itself.
    expect(open).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Goes to claude.ai')).toBeTruthy();
    // The full address, as the terminal's link sheet shows it, before anything opens.
    expect(screen.getByText(env.relay.host.login.authUrl)).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Open the sign-in page' })));
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(env.relay.host.login.authUrl);
    const field = screen.getByLabelText('Paste the authorization code');
    expect(field.props).toMatchObject({ secureTextEntry: true, autoComplete: 'off', importantForAutofill: 'no', textContentType: 'none' });
    await act(async () => fireEvent.changeText(field, CODE));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expect(screen.getByText(/^Signed in\./)).toBeTruthy();
    expectSecretOnlyInOne(env, CODE);
    // Back to the list: the machine lists it as signed in now.
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back' })));
    await pump();
    expect(within(screen.getByTestId('provider-anthropic')).getByText('signed in')).toBeTruthy();
  });

  it('refuses a sign-in page that fails the link check, saying why, and never opens it', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const env = setup();
    env.relay.host.login.authUrl = 'https://xn--cude-9na.ai/oauth/authorize';
    await mount(env);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    expect(screen.getByText('The link’s host is an internationalized (punycode) name, which can imitate another one.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the sign-in page' })).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('a device code is shown to copy, with its verification page behind a tap', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-github-copilot')).getByRole('button', { name: 'Sign in' })));
    await pump();
    expect(screen.getByText('Enter this code on the verification page:')).toBeTruthy();
    expect(screen.getByText('AB12-CD34')).toBeTruthy();
    expect(screen.getByLabelText('Goes to github.com')).toBeTruthy();
    expect(screen.getByText('https://github.com/login/device')).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Copy code' })));
    expect(mockCopied).toEqual(['AB12-CD34']);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Open verification page' })));
    expect(open).toHaveBeenCalledWith('https://github.com/login/device');
    await act(async () => env.relay.host.login.finishDevice(String(env.relay.sent('login_open')[0].id)));
    await pump();
    expect(screen.getByText(/^Signed in\./)).toBeTruthy();
  });
});

describe('ProvidersPanel: sign out', () => {
  it('asks first with the desktop’s words, then signs out there', async () => {
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'Sign out of OpenAI' })));
    expect(screen.getByText('Sign out of OpenAI? This removes its stored credentials on Workstation and may affect its other agents.')).toBeTruthy();
    expect(env.inputs().some((r) => r.type === 'logout')).toBe(false);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Sign out' })));
    await pump();
    expect(env.inputs()).toContainEqual({ type: 'logout', provider: 'openai' });
    expect(within(screen.getByTestId('provider-openai')).queryByText('signed in')).toBeNull();
  });
});

describe('ProvidersScreen: the machine asked for (P1)', () => {
  let stop: (() => void) | null = null;
  afterEach(async () => {
    await act(async () => stop?.());
    stop = null;
  });

  it('a requested machine that isn’t connected is named and nothing is offered, never another machine', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProvidersScreen machineId={env.deskId} />
      </FleetProvider>,
    );
    await pump();
    expect(screen.getByText('Old desk isn’t connected, so its providers can’t be signed in to from here. Open Providers again once it is.')).toBeTruthy();
    expect(screen.queryByText('Providers')).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(env.sent('login_open')).toHaveLength(0);
  });

  it('without a requested machine, the connected one is used', async () => {
    const env = await marksFleet();
    stop = env.stop;
    await render(
      <FleetProvider fleet={env.fleet}>
        <ProvidersScreen />
      </FleetProvider>,
    );
    await pump();
    // Workstation's fake server here has no sign-in helper: the panel names it, so it is the one shown.
    expect(screen.getByText(/^Workstation’s Gentle Shell server is older/)).toBeTruthy();
    expect(screen.queryByText(/isn’t connected/)).toBeNull();
  });
});

describe('ProvidersPanel: the limit on new helpers across visits', () => {
  it('leaving the screen and coming back at once opens no new helper on that machine until the gap passed', async () => {
    const time = manualClock();
    const env = setup();
    const first = await render(<ProvidersPanel client={env.relay.client} machineId="visits-machine" machine="Workstation" clock={time.clock} />);
    await pump();
    expect(env.relay.sent('login_open')).toHaveLength(1);
    await act(async () => first.unmount());
    await pump();
    await render(<ProvidersPanel client={env.relay.client} machineId="visits-machine" machine="Workstation" clock={time.clock} />);
    await pump();
    expect(env.relay.sent('login_open')).toHaveLength(1);
    await act(async () => time.fire(MIN_HELPER_GAP_MS));
    await pump();
    expect(env.relay.sent('login_open')).toHaveLength(2);
  });
});

describe('ProvidersPanel: screen capture (P2)', () => {
  it('is prevented only while a sign-in flow shows, and allowed again when it closes or the screen goes', async () => {
    const time = manualClock();
    const { env, view } = await mount(setup(), false, time.clock);
    expect(mockCapture).toEqual([]);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    expect(mockCapture).toEqual(['prevent:provider-sign-in']);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    await pump();
    expect(mockCapture).toEqual(['prevent:provider-sign-in', 'allow:provider-sign-in']);
    // The fresh helper starts once the limit on new helpers allows.
    await act(async () => time.fire(MIN_HELPER_GAP_MS));
    await pump();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    expect(mockCapture.slice(-1)).toEqual(['prevent:provider-sign-in']);
    await act(async () => view.unmount());
    await pump();
    expect(mockCapture.slice(-1)).toEqual(['allow:provider-sign-in']);
    void env;
  });
});

describe('ProvidersPanel: a host error during a flow (P3)', () => {
  it('is shown, the flow ends, and the helper is closed once', async () => {
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    await env.deliver({ type: 'error', id: env.loginId(), message: 'the sign-in helper stopped unexpectedly' });
    expect(screen.getByText('the sign-in helper stopped unexpectedly')).toBeTruthy();
    expect(screen.queryByText('Waiting for the provider…')).toBeNull();
    expect(screen.queryByLabelText('Paste the authorization code')).toBeNull();
    expect(env.relay.sent('login_close')).toEqual([{ type: 'login_close', id: env.loginId() }]);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Back' })));
    await pump();
    expect(env.relay.sent('login_close')).toHaveLength(1);
  });
});

describe('LoginSession: every message belongs to the flow that asked (P4)', () => {
  function port(clock: Clock = manualClock().clock) {
    const listeners = new Set<(m: RelayMessage) => void>();
    const out: RelayMessage[] = [];
    const p: LoginPort = { capabilities: { login: true } as LoginPort['capabilities'], send: (m) => void out.push(m), subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
    const session = new LoginSession(p, clock);
    const deliver = (m: RelayMessage) => listeners.forEach((l) => l(m));
    const say = (message: Rec) => listeners.forEach((l) => l({ type: 'login_message', id: session.id, message }));
    session.open();
    listeners.forEach((l) => l({ type: 'login_opened', id: session.id }));
    const anthropic = { id: 'anthropic', name: 'Anthropic', configured: false, source: null, oauth: { label: 'Claude', subscription: true }, apiKey: null };
    const openai = { id: 'openai', name: 'OpenAI', configured: false, source: null, oauth: null, apiKey: { interactive: true } };
    say({ type: 'providers', providers: [anthropic, openai] });
    return { session, say, deliver, out, anthropic, openai };
  }

  it('a cancelled flow’s late messages never reach the next flow: they come from a helper that is closed', () => {
    const time = manualClock();
    const { session, say, deliver, anthropic, openai } = port(time.clock);
    const first = session.id;
    session.begin(anthropic, true);
    say({ type: 'prompt', id: 1, prompt: { type: 'manual_code', message: 'Paste the code' } });
    session.cancel();
    time.fire(CANCEL_DRAIN_MS);
    const second = session.id;
    deliver({ type: 'login_opened', id: second });
    session.begin(openai, false);
    // Late, from the cancelled flow's helper.
    deliver({ type: 'login_message', id: first, message: { type: 'event', event: { type: 'auth_url', url: 'https://claude.ai/late' } } });
    deliver({ type: 'login_message', id: first, message: { type: 'prompt', id: 2, prompt: { type: 'manual_code', message: 'Paste the code again' } } });
    deliver({ type: 'login_message', id: first, message: { type: 'error', message: 'Login cancelled' } });
    deliver({ type: 'login_message', id: first, message: { type: 'done', provider: 'openai' } });
    expect(session.snapshot().flow?.authUrl).toBeNull();
    expect(session.snapshot().flow?.prompt).toBeNull();
    expect(session.snapshot().flow?.finished).toBeNull();
    // Now the new flow's own prompt.
    deliver({ type: 'login_message', id: second, message: { type: 'prompt', id: 3, prompt: { type: 'secret', message: 'Enter your OpenAI API key' } } });
    expect(session.snapshot().flow?.prompt?.id).toBe(3);
    deliver({ type: 'login_message', id: second, message: { type: 'done', provider: 'openai' } });
    expect(session.snapshot().flow?.finished).toEqual({ ok: true });
  });

  it('an answer for another flow or another prompt is not sent', () => {
    const { session, say, out, openai } = port();
    session.begin(openai, false);
    say({ type: 'prompt', id: 7, prompt: { type: 'secret', message: 'Key?' } });
    const flow = session.snapshot().flow!;
    session.answer(flow.seq + 1, 7, KEY);
    session.answer(flow.seq, 8, KEY);
    expect(out.filter((m) => JSON.stringify(m).includes(KEY))).toHaveLength(0);
    session.answer(flow.seq, 7, KEY);
    expect(out.filter((m) => JSON.stringify(m).includes(KEY))).toHaveLength(1);
  });
});

describe('ProvidersPanel: prompts (P5) and the verifier’s probes', () => {
  async function askKey() {
    const ctx = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    return ctx;
  }

  it('a new prompt with the same id but another type or message remounts the field empty and masked', async () => {
    const { env } = await askKey();
    const prompt = env.relay.host.login.received.length;
    void prompt;
    await env.deliver({ type: 'login_message', id: env.loginId(), message: { type: 'prompt', id: 50, prompt: { type: 'text', message: 'Your account name' } } });
    await act(async () => fireEvent.changeText(screen.getByLabelText('Your account name'), KEY));
    expect(screen.getByLabelText('Your account name').props.secureTextEntry).toBe(false);
    await env.deliver({ type: 'login_message', id: env.loginId(), message: { type: 'prompt', id: 50, prompt: { type: 'secret', message: 'Your account key' } } });
    const field = screen.getByLabelText('Your account key');
    expect(field.props.value).toBe('');
    expect(field.props.secureTextEntry).toBe(true);
    expect(JSON.stringify(screen.toJSON())).not.toContain(KEY);
  });

  it('a message for another helper id is ignored', async () => {
    const { env } = await askKey();
    await env.deliver({ type: 'login_message', id: 'gn-login-9999', message: { type: 'prompt', id: 51, prompt: { type: 'text', message: 'Foreign question' } } });
    expect(screen.queryByLabelText('Foreign question')).toBeNull();
    expect(screen.getByLabelText('Enter your OpenAI API key')).toBeTruthy();
  });

  it('a prompt after the screen closed sends nothing, and login_close went once', async () => {
    const { env, view } = await askKey();
    const id = env.loginId();
    await act(async () => view.unmount());
    await pump();
    const before = env.sent().length;
    await env.deliver({ type: 'login_message', id, message: { type: 'prompt', id: 52, prompt: { type: 'secret', message: 'Key again?' } } });
    await env.deliver({ type: 'login_message', id, message: { type: 'done', provider: 'openai' } });
    expect(env.sent().length).toBe(before);
    expect(env.relay.sent('login_close')).toHaveLength(1);
  });

  it('three submit triggers in one act send the answer once', async () => {
    const { env } = await askKey();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    const field = screen.getByLabelText('Enter your OpenAI API key');
    const go = screen.getByRole('button', { name: 'Continue' });
    await act(async () => {
      fireEvent.press(go);
      fireEvent(field, 'submitEditing');
      fireEvent.press(go);
    });
    await pump();
    expect(env.sent().filter((m) => m.includes(KEY))).toHaveLength(1);
  });

  it('a connection drop between typing and sending sends zero copies; once back, a new helper is opened', async () => {
    const { env } = await askKey();
    const first = env.loginId();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    await act(async () => env.relay.conn().drop('network lost'));
    await pump();
    expect(screen.queryByLabelText('Enter your OpenAI API key')).toBeNull();
    expect(screen.getByText('The connection to Workstation dropped, so the sign-in there stopped. It starts again once Workstation is back.')).toBeTruthy();
    const go = screen.queryByRole('button', { name: 'Continue' });
    if (go) await act(async () => fireEvent.press(go));
    expect(env.sent().filter((m) => m.includes(KEY))).toHaveLength(0);
    await act(async () => env.relay.client.reconnectNow());
    await pump();
    const opens = env.relay.sent('login_open');
    expect(opens).toHaveLength(2);
    expect(opens[1].id).not.toBe(first);
    expect(screen.getByTestId('provider-openai')).toBeTruthy();
    expect(env.sent().filter((m) => m.includes(KEY))).toHaveLength(0);
  });
});

describe('ProvidersPanel: the demo relay (P6)', () => {
  it('says nothing is sent or saved, and the fake keeps only a redacted marker of an answer', async () => {
    const { env } = await mount(setup(), true);
    expect(screen.getByText('Demo data: nothing is sent or saved')).toBeTruthy();
    expect(screen.queryByText(/auth\.json/)).toBeNull();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expect(env.relay.host.login.received).toContainEqual({ type: 'response', id: expect.any(Number), value: '[redacted]' });
    expect(JSON.stringify(env.relay.host.login.received)).not.toContain(KEY);
    expect(env.wire().some((m) => m.includes(KEY))).toBe(false);
  });
});

describe('ProvidersPanel: Paste (P7)', () => {
  it('the field keeps the system menu (no contextMenuHidden) and Paste fills it from the clipboard once, on a tap', async () => {
    const Clipboard = jest.requireMock('expo-clipboard') as { getStringAsync: jest.Mock };
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    const field = screen.getByLabelText('Enter your OpenAI API key');
    expect(field.props.contextMenuHidden).toBeFalsy();
    expect(Clipboard.getStringAsync).not.toHaveBeenCalled();
    mockClipboard.text = KEY;
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Paste' })));
    await pump();
    expect(Clipboard.getStringAsync).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe(KEY);
    expect(env.sent().some((m) => m.includes(KEY))).toBe(false);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expectSecretOnlyInOne(env, KEY);
  });
});


/** Timers fired by their length; firing one moves the time on by it. */
function manualClock() {
  const timers: ({ fn: () => void; ms: number } | null)[] = [];
  let now = 0;
  const clock: Clock = { now: () => now, setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1, clearTimeout: (h) => void (timers[h as number] = null) };
  const fire = (ms: number) => {
    now += ms;
    timers.forEach((t, i) => {
      if (t && t.ms === ms) {
        timers[i] = null;
        t.fn();
      }
    });
  };
  return { clock, fire };
}

describe('LoginSession: after a cancel, a fresh helper for the next flow (PS1, PS4)', () => {
  function port(clock: Clock) {
    const listeners = new Set<(m: RelayMessage) => void>();
    const out: RelayMessage[] = [];
    const p: LoginPort = { capabilities: { login: true } as LoginPort['capabilities'], send: (m) => void out.push(m), subscribe: (l) => (listeners.add(l), () => listeners.delete(l)) };
    const session = new LoginSession(p, clock);
    const deliver = (m: RelayMessage) => listeners.forEach((l) => l(m));
    const say = (id: string, message: Rec) => deliver({ type: 'login_message', id, message });
    const anthropic = { id: 'anthropic', name: 'Anthropic', configured: false, source: null, oauth: { label: 'Claude', subscription: true }, apiKey: null };
    const openai = { id: 'openai', name: 'OpenAI', configured: false, source: null, oauth: null, apiKey: { interactive: true } };
    const ready = (id: string) => {
      deliver({ type: 'login_opened', id });
      say(id, { type: 'providers', providers: [anthropic, openai] });
    };
    session.open();
    ready(session.id);
    return { session, say, deliver, ready, out, anthropic, openai };
  }

  it('the drain is bounded to a few seconds', () => {
    expect(CANCEL_DRAIN_MS).toBe(3000);
  });

  it('a cancelled flow whose end never comes: "Stopping the previous sign-in…", then the old helper is closed and a new one opened; the next flow works', () => {
    const time = manualClock();
    const { session, say, ready, out, anthropic, openai } = port(time.clock);
    const first = session.id;
    session.begin(anthropic, true);
    say(first, { type: 'prompt', id: 1, prompt: { type: 'manual_code', message: 'Paste the code' } });
    session.cancel();
    expect(session.snapshot().stopping).toBe(true);
    // Nothing can start on the helper that is stopping.
    session.begin(openai, false);
    expect(session.snapshot().flow).toBeNull();
    expect(out.filter((m) => m.type === 'login_input' && (m.request as Rec).type === 'login')).toHaveLength(1);
    // The end never comes; the bound passes.
    time.fire(CANCEL_DRAIN_MS);
    expect(out.filter((m) => m.type === 'login_close')).toEqual([{ type: 'login_close', id: first }]);
    const second = session.id;
    expect(second).not.toBe(first);
    expect(out.filter((m) => m.type === 'login_open').map((m) => m.id)).toEqual([first, second]);
    ready(second);
    expect(session.snapshot().stopping).toBe(false);
    session.begin(openai, false);
    // A late prompt of the old helper never reaches the new flow; the new helper's does (its global counter goes on).
    say(first, { type: 'prompt', id: 2, prompt: { type: 'secret', message: 'Old helper' } });
    expect(session.snapshot().flow?.prompt).toBeNull();
    say(second, { type: 'prompt', id: 3, prompt: { type: 'secret', message: 'Enter your OpenAI API key' } });
    expect(session.snapshot().flow?.prompt?.id).toBe(3);
  });

  it('the cancelled flow’s end arriving: the old helper is closed at once, no wait', () => {
    const time = manualClock();
    const { session, say, out, anthropic } = port(time.clock);
    const first = session.id;
    session.begin(anthropic, true);
    session.cancel();
    say(first, { type: 'error', message: 'Login cancelled' });
    expect(out.filter((m) => m.type === 'login_close')).toEqual([{ type: 'login_close', id: first }]);
    expect(session.id).not.toBe(first);
  });

  it('PS4: the next flow’s own failure is its own, and a late "Login cancelled" from the old helper changes nothing', () => {
    const time = manualClock();
    const { session, say, ready, anthropic, openai } = port(time.clock);
    const first = session.id;
    session.begin(anthropic, true);
    session.cancel();
    time.fire(CANCEL_DRAIN_MS);
    const second = session.id;
    ready(second);
    session.begin(openai, false);
    say(second, { type: 'error', message: 'Invalid API key' });
    expect(session.snapshot().flow?.finished).toEqual({ ok: false, error: 'Invalid API key' });
    say(first, { type: 'error', message: 'Login cancelled' });
    expect(session.snapshot().flow?.finished).toEqual({ ok: false, error: 'Invalid API key' });
    expect(session.snapshot().error).toBeNull();
  });

  it('login_opened after login_closed does not reopen the session', () => {
    const time = manualClock();
    const { session, deliver } = port(time.clock);
    const id = session.id;
    deliver({ type: 'login_closed', id });
    expect(session.snapshot().phase).toBe('closed');
    deliver({ type: 'login_opened', id });
    expect(session.snapshot().phase).toBe('closed');
  });

  it('PS5: an answer that can’t be sent ends the flow with the error shown, and the secret is kept nowhere', () => {
    const time = manualClock();
    const listeners = new Set<(m: RelayMessage) => void>();
    let broken = false;
    const p: LoginPort = {
      capabilities: { login: true } as LoginPort['capabilities'],
      send: () => {
        if (broken) throw new Error('socket closed');
      },
      subscribe: (l) => (listeners.add(l), () => listeners.delete(l)),
    };
    const session = new LoginSession(p, time.clock);
    session.open();
    listeners.forEach((l) => l({ type: 'login_opened', id: session.id }));
    const openai = { id: 'openai', name: 'OpenAI', configured: false, source: null, oauth: null, apiKey: { interactive: true } };
    listeners.forEach((l) => l({ type: 'login_message', id: session.id, message: { type: 'providers', providers: [openai] } }));
    session.begin(openai, false);
    listeners.forEach((l) => l({ type: 'login_message', id: session.id, message: { type: 'prompt', id: 9, prompt: { type: 'secret', message: 'Key?' } } }));
    broken = true;
    session.answer(session.snapshot().flow!.seq, 9, KEY);
    expect(session.snapshot().flow?.finished).toEqual({ ok: false, error: 'The answer could not be sent: the machine isn’t connected. Nothing was sent; start the sign-in again once it is.' });
    expect(JSON.stringify(session.snapshot())).not.toContain(KEY);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
  });
});

describe('ProvidersPanel: a cancelled flow whose end never comes (PS1)', () => {
  it('shows "Stopping the previous sign-in…", then a fresh helper lists the providers and the next sign-in works', async () => {
    const time = manualClock();
    const env = setup();
    env.relay.host.login.ignoreCancel = true;
    await mount(env, false, time.clock);
    const first = env.loginId();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    await pump();
    expect(screen.getByText('Stopping the previous sign-in…')).toBeTruthy();
    expect(screen.queryByTestId('provider-openai')).toBeNull();
    await act(async () => time.fire(CANCEL_DRAIN_MS));
    await pump();
    expect(env.relay.sent('login_close').map((m) => m.id)).toEqual([first]);
    expect(env.loginId()).not.toBe(first);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expect(screen.getByText(/^Signed in\./)).toBeTruthy();
  });
});

describe('ProvidersPanel: an answer that can’t be sent (PS5)', () => {
  it('shows the error and ends the flow: no spinner forever', async () => {
    const { env } = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY));
    jest.spyOn(env.relay.client, 'send').mockImplementation(() => {
      throw new Error('not connected');
    });
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Continue' })));
    await pump();
    expect(screen.getByText('The answer could not be sent: the machine isn’t connected. Nothing was sent; start the sign-in again once it is.')).toBeTruthy();
    expect(screen.queryByText('Waiting for the provider…')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toContain(KEY);
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY);
  });
});

/** Every host node's label, hint, test id, placeholder and text, while it is on screen. */
function visibleStrings(): string[] {
  const found: string[] = [];
  const walk = (node: unknown) => {
    if (node === null || node === undefined) return;
    if (typeof node === 'string') return void found.push(node);
    if (Array.isArray(node)) return node.forEach(walk);
    const n = node as { props?: Rec; children?: unknown[] };
    for (const key of ['accessibilityLabel', 'accessibilityHint', 'testID', 'placeholder', 'aria-label', 'nativeID']) {
      const v = n.props?.[key];
      if (typeof v === 'string') found.push(v);
    }
    (n.children ?? []).forEach(walk);
  };
  walk(screen.toJSON());
  return found;
}

describe('ProvidersPanel: a secret while it is typed (leak checks)', () => {
  it('no label, hint, test id, placeholder or text carries it while typing, character by character', async () => {
    await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    for (let i = 1; i <= KEY.length; i++) {
      await act(async () => fireEvent.changeText(screen.getByLabelText('Enter your OpenAI API key'), KEY.slice(0, i)));
      if (i >= 6) for (const s of visibleStrings()) expect(s).not.toContain(KEY.slice(0, i));
    }
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe(KEY);
  });
});

describe('ProvidersPanel: Paste is capped and never late', () => {
  async function askKey() {
    const ctx = await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    return ctx;
  }
  const Clipboard = () => jest.requireMock('expo-clipboard') as { getStringAsync: jest.Mock };

  it('keeps at most 65536 characters', async () => {
    await askKey();
    mockClipboard.text = 'k'.repeat(70000);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Paste' })));
    await pump();
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toHaveLength(65536);
  });

  it('a read that comes back after the app went to the background is ignored', async () => {
    await askKey();
    let resolve: (text: string) => void = () => undefined;
    Clipboard().getStringAsync.mockImplementationOnce(() => new Promise<string>((r) => (resolve = r)));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Paste' })));
    await act(async () => appStateListeners.forEach((l) => l('background')));
    await act(async () => appStateListeners.forEach((l) => l('active')));
    await act(async () => resolve(KEY));
    await pump();
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe('');
  });

  it('a read that comes back while the app is not active is ignored', async () => {
    await askKey();
    let resolve: (text: string) => void = () => undefined;
    Clipboard().getStringAsync.mockImplementationOnce(() => new Promise<string>((r) => (resolve = r)));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Paste' })));
    await act(async () => appStateListeners.forEach((l) => l('inactive')));
    await act(async () => resolve(KEY));
    await pump();
    expect(screen.getByLabelText('Enter your OpenAI API key').props.value).toBe('');
  });

  it('a read that comes back after the field was cleared (sent) or unmounted is ignored', async () => {
    const { env, view } = await askKey();
    let resolve: (text: string) => void = () => undefined;
    Clipboard().getStringAsync.mockImplementationOnce(() => new Promise<string>((r) => (resolve = r)));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Paste' })));
    await act(async () => view.unmount());
    await act(async () => resolve(KEY));
    await pump();
    expect(env.sent().some((m) => m.includes(KEY))).toBe(false);
  });
});

describe('ProvidersPanel: when the screen can’t be protected from capture', () => {
  it('says plainly that this screen can be captured, and sign-in goes on', async () => {
    mockCaptureFails.next = true;
    await mount();
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-openai')).getByRole('button', { name: 'API key' })));
    await pump();
    expect(screen.getByText('This screen can be captured: the phone did not let Gentle Native block screenshots and recordings here, so what it shows may appear in them.')).toBeTruthy();
    expect(screen.getByLabelText('Enter your OpenAI API key')).toBeTruthy();
  });
});

describe('ProvidersPanel: a long sign-in address', () => {
  it('up to 8192 characters opens past the link check, shown whole in a scrollable, selectable box', async () => {
    expect(SIGN_IN_LINK_MAX_LENGTH).toBe(8192);
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const env = setup();
    const url = `https://claude.ai/oauth/authorize?state=${'a'.repeat(5000)}`;
    env.relay.host.login.authUrl = url;
    await mount(env);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    const box = screen.getByLabelText('Full address');
    const text = within(box).getByText(url);
    expect(text.props.selectable).toBe(true);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Open the sign-in page' })));
    expect(open).toHaveBeenCalledWith(url);
  });

  it('past 8192 characters it is refused with the reason', async () => {
    const env = setup();
    env.relay.host.login.authUrl = `https://claude.ai/oauth/authorize?state=${'a'.repeat(8200)}`;
    await mount(env);
    await act(async () => fireEvent.press(within(screen.getByTestId('provider-anthropic')).getByRole('button', { name: 'Sign in' })));
    await pump();
    expect(screen.getByText('The link is longer than 8192 characters.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the sign-in page' })).toBeNull();
  });
});

describe('ProvidersPanel: a helper that never starts', () => {
  it('ends with the error and "Try again", which opens a fresh helper that works', async () => {
    const time = manualClock();
    const env = setup();
    env.relay.host.login.ignoreOpen = true;
    await mount(env, false, time.clock);
    const first = env.loginId();
    expect(screen.getByText('Loading providers…')).toBeTruthy();
    await act(async () => time.fire(OPEN_LIMIT_MS));
    await pump();
    expect(screen.getByText(OPEN_TIMED_OUT)).toBeTruthy();
    expect(env.relay.sent('login_close').map((m) => m.id)).toEqual([first]);
    env.relay.host.login.ignoreOpen = false;
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Try again' })));
    await pump();
    expect(env.loginId()).not.toBe(first);
    expect(screen.queryByText(OPEN_TIMED_OUT)).toBeNull();
    expect(screen.getByTestId('provider-openai')).toBeTruthy();
  });
});
