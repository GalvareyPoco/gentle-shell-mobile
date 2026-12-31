import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { officialProvider, type FakeProvider } from '../../relay/fakeLogin';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { ProvidersPanel } from '../ProvidersScreen';
import { resetHelperLimits } from '../session';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => undefined), getStringAsync: jest.fn(async () => '') }));
jest.mock('expo-screen-capture', () => ({ preventScreenCaptureAsync: jest.fn(async () => undefined), allowScreenCaptureAsync: jest.fn(async () => undefined) }));

beforeEach(() => resetHelperLimits());
afterEach(() => resetLanguageForTest());

async function open(official: FakeProvider[], signIn?: string) {
  const relay = fakeRelay({ hello: { type: 'hello', version: 1, login: true }, sessions: [] });
  relay.host.login.providers.push(...official);
  await render(<ProvidersPanel client={relay.client} machine="Box" wantedRef={{ current: signIn ?? null }} />);
  await pump();
  const asked = () => relay.sent('login_input').map((m) => m.request as Record<string, unknown>);
  const helper = () => String(relay.sent('login_open').at(-1)?.id);
  return { relay, login: relay.host.login, asked, helper };
}
const row = (id: string) => within(screen.getByTestId(`provider-${id}`));
const press = async (name: string, inside: Pick<typeof screen, 'getByRole'> = screen) => {
  await act(async () => fireEvent.press(inside.getByRole('button', { name })));
  await pump();
};
const TITLE = 'Install Claude Code on Box?';
const confirm = () => press('Install', within(screen.getByLabelText(`${TITLE} sheet`)));

describe('a program the machine doesn’t have', () => {
  it('is among the subscriptions as not installed, and Install asks first, naming it and the machine', async () => {
    const { asked } = await open([officialProvider('claude-code', 'missing')]);
    expect(row('claude-code').getByText('Anthropic · subscription')).toBeTruthy();
    expect(row('claude-code').getByText('not installed')).toBeTruthy();
    expect(row('claude-code').queryByRole('button', { name: 'Sign in' })).toBeNull();
    await press('Install Claude Code', row('claude-code'));
    expect(screen.getByLabelText(`${TITLE} sheet`)).toBeTruthy();
    await press('Cancel', within(screen.getByLabelText(`${TITLE} sheet`)));
    expect(asked()).toEqual([{ type: 'list' }]);
  });

  it('is installed once it is confirmed, with its progress, and then offers to sign in', async () => {
    const { login, asked, helper } = await open([officialProvider('claude-code', 'missing')]);
    await press('Install Claude Code');
    await confirm();
    expect(asked()).toEqual([{ type: 'list' }, { type: 'install', provider: 'claude-code' }]);
    expect(screen.getByText('Install on Box')).toBeTruthy();
    expect(screen.getByText('Downloading claude…')).toBeTruthy();
    expect(screen.getByText('Installing…')).toBeTruthy();
    await act(async () => login.finishInstall(helper()));
    await pump();
    expect(screen.getByText('Installed. Now sign in.')).toBeTruthy();
    expect(asked().at(-1)).toEqual({ type: 'list' });
    await press('Back');
    expect(row('claude-code').getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(row('claude-code').queryByRole('button', { name: 'Install Claude Code' })).toBeNull();
  });

  it('whose installation fails shows why and is never tried again by itself', async () => {
    const { login, asked, helper } = await open([officialProvider('claude-code', 'missing')]);
    await press('Install Claude Code');
    await confirm();
    await act(async () => login.finishInstall(helper(), false));
    await pump();
    expect(screen.getByText("claude was installed, but it isn't on your PATH.")).toBeTruthy();
    await press('Back');
    expect(asked().filter((r) => r.type === 'install')).toHaveLength(1);
  });

  it('can be cancelled on the way', async () => {
    const { asked } = await open([officialProvider('claude-code', 'missing')]);
    await press('Install Claude Code');
    await confirm();
    await press('Cancel');
    expect(asked().at(-1)).toEqual({ type: 'cancel' });
    expect(screen.queryByText('Installing…')).toBeNull();
  });

  it('isn’t tried again when the connection drops and comes back', async () => {
    const { relay, asked } = await open([officialProvider('claude-code', 'missing')]);
    await press('Install Claude Code');
    await confirm();
    await act(async () => relay.conn().drop('gone'));
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(asked().filter((r) => r.type === 'install')).toHaveLength(1);
  });
});

describe('the rows of the subscriptions', () => {
  it('say when the machine still checks them, with nothing to press', async () => {
    await open([officialProvider('antigravity', 'checking')]);
    expect(row('antigravity').getByText('checking…')).toBeTruthy();
    expect(row('antigravity').queryAllByRole('button')).toEqual([]);
  });

  it('are named in the person’s language', async () => {
    await open([officialProvider('claude-code', 'missing'), officialProvider('antigravity', 'signedIn')]);
    await act(async () => setLanguageForTest('es'));
    expect(row('claude-code').getByText('Anthropic · suscripción')).toBeTruthy();
    expect(row('claude-code').getByText('no instalado')).toBeTruthy();
    expect(row('antigravity').getByText('Gemini · suscripción')).toBeTruthy();
  });

  it('with neither a sign-in nor an installer, or from a server before them, offer what they did', async () => {
    await open([]);
    expect(row('zai').getAllByRole('button')).toHaveLength(1);
    expect(row('zai').getByRole('button', { name: 'API key' })).toBeTruthy();
    expect(screen.queryByText('not installed')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Install/ })).toBeNull();
  });
});

describe('Providers opened to sign in to one', () => {
  it('starts that sign-in once its row can, and only once', async () => {
    const { relay, login, asked, helper } = await open([officialProvider('claude-code', 'checking')], 'claude-code');
    expect(asked()).toEqual([{ type: 'list' }]);
    login.providers = [officialProvider('claude-code', 'signedOut')];
    await act(async () => relay.conn().deliver({ type: 'login_message', id: helper(), message: { type: 'providers', providers: login.providers } }));
    await pump();
    const begun = () => asked().filter((r) => r.type === 'login');
    expect(begun()).toEqual([{ type: 'login', provider: 'claude-code', authType: 'oauth' }]);
    await act(async () => relay.conn().drop('gone'));
    await act(async () => relay.client.reconnectNow());
    await pump();
    expect(begun()).toHaveLength(1);
  });

  it('never installs it by itself', async () => {
    const { asked } = await open([officialProvider('claude-code', 'missing')], 'claude-code');
    expect(asked()).toEqual([{ type: 'list' }]);
  });
});
