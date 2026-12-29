import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DesktopLink, WRITE_LIVE_LIMIT_MS } from '../../controls/desktopLink';
import type { Clock } from '../../relay/clock';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { GentleAiSection } from '../GentleAiSection';
import { GentleShellSection } from '../GentleShellSection';
import { ProvidersSummary } from '../ProvidersSummary';
import { statusRows, parseShellStatus, warns } from '../shellStatus';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';

type Rec = Record<string, unknown>;

afterEach(() => resetLanguageForTest());

function setup(clock?: Clock) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  const link = new DesktopLink(relay.client, 's1', clock ? { clock } : undefined);
  const desktop = () =>
    relay.sent('desktop').map((m) => {
      const { method, params } = JSON.parse(String(m.payload)) as { method: string; params: Rec };
      return { method, params };
    });
  const stop = () => {
    link.stop();
    relay.client.close();
  };
  return { relay, link, desktop, stop };
}

describe('shellStatus (shell_status.rs status_rows, warns)', () => {
  it('reads the spec example as healthy, in /gentle:status order', () => {
    const status = parseShellStatus({
      package: 'active',
      odd: 'active',
      persona: 'gentleman',
      devBinary: { state: 'inactive', sha256Prefix: null },
      assets: { delegation: { stale: 0, userOverrides: 1, activeAgentOverrides: 0 }, review: { stale: 0, userOverrides: 0, activeAgentOverrides: 0 } },
      modelConfig: { global: 'present', routing: 'valid' },
      severity: 'info',
    });
    expect(warns(status)).toBe(false);
    expect(statusRows(status)).toEqual([
      ['Persona', 'gentleman'],
      ['Dev binary', 'not overridden'],
      ['Delegation assets', '1 replaced by you'],
      ['Review assets', 'up to date'],
      ['Models', 'models.json present · routing valid'],
    ]);
  });

  it('names what drifted when it warns', () => {
    const status = parseShellStatus({
      package: 'active',
      odd: 'active',
      persona: 'neutral',
      devBinary: { state: 'active', sha256Prefix: '0123456789abcdef' },
      assets: { delegation: { stale: 2, userOverrides: 0, activeAgentOverrides: 0 }, review: { stale: 0, userOverrides: 0, activeAgentOverrides: 1 } },
      modelConfig: { global: 'missing', routing: 'invalid' },
      severity: 'warning',
    });
    expect(warns(status)).toBe(true);
    const rows = statusRows(status);
    expect(rows[1][1]).toBe('override in use (sha256 0123456789abcdef…)');
    expect(rows[2][1]).toBe('2 stale (/gentle:install-delegation --force)');
    expect(rows[3][1]).toBe('1 shadowed by your agents');
    expect(rows[4][1]).toBe('models.json missing · routing invalid');
  });

  it('refuses a malformed answer', () => {
    expect(() => parseShellStatus({ persona: 'x' })).toThrow();
    expect(() => parseShellStatus({ ...{ package: 'active', odd: 'active', persona: 'p' }, devBinary: { state: 'weird' } })).toThrow();
  });
});

describe('General › Gentle Shell', () => {
  it('shows the machine’s status from get_status, with its chip', async () => {
    const env = setup();
    await pump();
    await render(<GentleShellSection link={env.link} machine="Workstation" />);
    await pump();
    expect(env.desktop().map((d) => d.method)).toEqual(['get_status']);
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('OK')).toBeTruthy();
    expect(screen.getByLabelText('Persona: gentleman')).toBeTruthy();
    expect(screen.getByLabelText('Delegation assets: 1 replaced by you')).toBeTruthy();
    expect(screen.getByLabelText('Models: models.json present · routing valid')).toBeTruthy();
    expect(screen.getByText(/Agent dir, Config dir and Launcher/)).toBeTruthy();
    env.stop();
  });

  it('warns as the desktop does, pointing at /gentle:doctor', async () => {
    const env = setup();
    env.relay.host.desktop.status = { ...env.relay.host.desktop.status, severity: 'warning', assets: { delegation: { stale: 2, userOverrides: 0, activeAgentOverrides: 0 }, review: { stale: 0, userOverrides: 0, activeAgentOverrides: 0 } } };
    await pump();
    await render(<GentleShellSection link={env.link} machine="Workstation" />);
    await pump();
    expect(screen.getByText('Needs attention')).toBeTruthy();
    expect(screen.getByText('Run /gentle:doctor in a session to repair it.')).toBeTruthy();
    expect(screen.getByLabelText('Delegation assets: 2 stale (/gentle:install-delegation --force)')).toBeTruthy();
    env.stop();
  });

  it('says so when that Gentle Shell doesn’t report its status', async () => {
    const env = setup();
    env.relay.host.desktop.refuse.add('get_status');
    await pump();
    await render(<GentleShellSection link={env.link} machine="Workstation" />);
    await pump();
    expect(screen.getByText('Gentle Shell on Workstation doesn’t report its status.')).toBeTruthy();
    expect(screen.queryByText('OK')).toBeNull();
    env.stop();
  });
});

describe('Agents › Gentle AI: background helpers', () => {
  async function open() {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    return env;
  }
  const sets = (env: ReturnType<typeof setup>) => env.desktop().filter((d) => d.method === 'set_background_subagents');

  it('reads the policy and what decided it', async () => {
    const env = await open();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByLabelText('Background subagents: off · default')).toBeTruthy();
    expect(screen.getByLabelText('Permissions (new sessions): normal')).toBeTruthy();
    env.stop();
  });

  it('a change asks Gentle Shell, shows its confirmation exactly, and only Turn on resends with the token', async () => {
    const env = await open();
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    expect(sets(env)).toEqual([{ method: 'set_background_subagents', params: { policy: 'on' } }]);
    expect(screen.getByText('Turn background subagents on?')).toBeTruthy();
    expect(screen.getByText('Helpers launched from now on run in the background on this machine.')).toBeTruthy();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Turn on' })));
    await pump();
    expect(sets(env)).toHaveLength(2);
    expect(sets(env)[1].params).toEqual({ policy: 'on', confirmationToken: 'bg-tok-1' });
    expect(screen.getByText('Gentle Shell applied it. Helpers launched from now on use it.')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ checked: true });
    expect(screen.getByLabelText('Background subagents: on · global file')).toBeTruthy();
    env.stop();
  });

  it('Cancel sends nothing and leaves the switch as it was', async () => {
    const env = await open();
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Cancel' })));
    await pump();
    expect(sets(env)).toHaveLength(1);
    expect(screen.queryByText('Turn background subagents on?')).toBeNull();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(env.relay.host.desktop.background.effective).toBe('off');
    env.stop();
  });

  it('a refused change puts the previous value back and says why', async () => {
    const env = await open();
    env.relay.host.desktop.backgroundFailure = { code: 'write_failed', message: 'could not write background-subagents.json' };
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Turn on' })));
    await pump();
    expect(screen.getByText('Not changed: could not write background-subagents.json')).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ checked: false });
    expect(env.relay.host.desktop.background.effective).toBe('off');
    env.stop();
  });
});

describe('Agents › Gentle AI: background helpers, one change at a time (F5)', () => {
  async function open() {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    return env;
  }
  const sets = (env: ReturnType<typeof setup>) => env.desktop().filter((d) => d.method === 'set_background_subagents');

  it('Turn on pressed three times in one frame resends once', async () => {
    const env = await open();
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    const turnOn = screen.getByRole('button', { name: 'Turn on' });
    await act(async () => {
      fireEvent.press(turnOn);
      fireEvent.press(turnOn);
      fireEvent.press(turnOn);
    });
    await pump();
    expect(sets(env)).toHaveLength(2);
    env.stop();
  });

  it('a detach after sending: "the outcome is unknown", never "Not changed", and no other change until it is read again', async () => {
    const env = await open();
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    env.relay.host.desktop.swallow.add('set_background_subagents');
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Turn on' })));
    await pump();
    await act(async () => env.link.stop());
    await pump();
    expect(screen.getByText(/^The outcome is unknown: .+\. Gentle Shell may or may not have changed it; it is being read again before another change\.$/)).toBeTruthy();
    expect(screen.queryByText(/^Not changed/)).toBeNull();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ disabled: true });
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    expect(sets(env)).toHaveLength(2);
    env.stop();
  });
});

describe('Agents › Gentle AI: the persona store’s status and one change at a time (F1, F5)', () => {
  async function open(prepare?: (env: ReturnType<typeof setup>) => void) {
    const env = setup();
    await pump();
    prepare?.(env);
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    return env;
  }
  const writes = (env: ReturnType<typeof setup>) => env.desktop().filter((d) => d.method === 'set_config');

  it('invalid: says so and never writes the persona, whatever is pressed', async () => {
    const env = await open((e) => (e.relay.host.desktop.storeStatus.persona = 'invalid'));
    expect(screen.getByText('Gentle Shell reports its persona store as invalid, so the persona can’t be changed here. Fix or remove persona.json on Workstation, then open this page again.')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Neutral' })).toBeNull();
    for (const element of [...screen.queryAllByRole('radio'), ...screen.queryAllByRole('button')]) {
      await act(async () => fireEvent.press(element));
      await pump();
    }
    expect(writes(env)).toEqual([]);
    env.stop();
  });

  it('missing: offers the choice and writes only when one is made', async () => {
    const env = await open((e) => (e.relay.host.desktop.storeStatus.persona = 'missing'));
    expect(writes(env)).toEqual([]);
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    expect(writes(env)).toEqual([{ method: 'set_config', params: { store: 'persona', data: { mode: 'neutral' }, expectedRevision: 'w-persona-global-1' } }]);
    env.stop();
  });

  it('three taps in one frame send one set_config', async () => {
    const env = await open();
    const neutral = screen.getByRole('radio', { name: 'Neutral' });
    await act(async () => {
      fireEvent.press(neutral);
      fireEvent.press(neutral);
      fireEvent.press(neutral);
    });
    await pump();
    expect(writes(env)).toHaveLength(1);
    env.stop();
  });

  it('an answer that can’t be read: "the outcome is unknown", never "Not saved"; the persona is read again', async () => {
    const env = await open();
    env.relay.host.desktop.configAnswer = { surprise: true };
    const reads = env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'persona').length;
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    expect(screen.getByText(/^The outcome is unknown: .+\. Gentle Shell may or may not have saved the persona; it is being read again before another change\.$/)).toBeTruthy();
    expect(screen.queryByText(/^Not saved/)).toBeNull();
    expect(env.desktop().filter((d) => d.method === 'get_config' && d.params.store === 'persona').length).toBe(reads + 1);
    expect(screen.getByRole('radio', { name: 'Neutral' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(writes(env)).toHaveLength(1);
    env.stop();
  });
});

describe('Agents › Gentle AI: a change asked while another one is under way', () => {
  const WAIT = 'Wait: another change is still under way, so this one was not made.';
  const answers = async () => {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    const held: (() => void)[] = [];
    const relayed = env.relay.host as unknown as { desktopRequest(conn: unknown, message: unknown): void };
    const serve = relayed.desktopRequest.bind(env.relay.host);
    const hold = () => void (relayed.desktopRequest = (conn, message) => held.push(() => serve(conn, message)));
    const release = async () => {
      relayed.desktopRequest = serve;
      await act(async () => held.splice(0).forEach((go) => go()));
      await pump();
    };
    return { ...env, hold, release };
  };
  const twice = async (role: 'radio' | 'switch' | 'button', name: string) => {
    const target = screen.getByRole(role, { name });
    await act(async () => {
      fireEvent.press(target);
      fireEvent.press(target);
    });
    await pump();
  };
  const sent = (env: ReturnType<typeof setup>, method: string) => env.desktop().filter((d) => d.method === method);

  it('persona: says why and sends nothing; what the first one says comes after', async () => {
    const env = await answers();
    env.hold();
    await twice('radio', 'Neutral');
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(sent(env, 'set_config')).toHaveLength(1);
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(screen.getByText('Saved. Reload or start a new session for the persona to take effect.')).toBeTruthy();
    env.stop();
  });

  it('background helpers: the same, with Gentle Shell’s question and with its answer', async () => {
    const env = await answers();
    env.hold();
    await twice('switch', 'Send helpers to the background');
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(sent(env, 'set_background_subagents')).toHaveLength(1);
    expect(screen.queryByText(WAIT)).toBeNull();
    env.hold();
    await twice('button', 'Turn on');
    expect(screen.getByText(WAIT)).toBeTruthy();
    await env.release();
    expect(sent(env, 'set_background_subagents')).toHaveLength(2);
    expect(screen.queryByText(WAIT)).toBeNull();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    env.stop();
  });

  it('in Spanish', async () => {
    setLanguageForTest('es');
    const env = await answers();
    env.hold();
    await twice('radio', 'Neutral');
    expect(screen.getByText('Espera: hay otro cambio en curso, así que este no se hizo.')).toBeTruthy();
    await env.release();
    env.stop();
  });
});

describe('Agents › Gentle AI: persona', () => {
  async function open() {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    return env;
  }
  const writes = (env: ReturnType<typeof setup>) => env.desktop().filter((d) => d.method === 'set_config');

  it('reads the persona store and saves a choice with one set_config, guarded by its write revision', async () => {
    const env = await open();
    expect(screen.getByRole('radio', { name: 'Gentleman' }).props.accessibilityState).toMatchObject({ selected: true });
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    expect(writes(env)).toEqual([{ method: 'set_config', params: { store: 'persona', data: { mode: 'neutral' }, expectedRevision: 'w-persona-global-1' } }]);
    expect(env.relay.host.desktop.persona).toBe('neutral');
    expect(screen.getByText('Saved. Reload or start a new session for the persona to take effect.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Neutral' }).props.accessibilityState).toMatchObject({ selected: true });
    env.stop();
  });

  it('a conflict puts the previous choice back, re-reads, and asks to choose again', async () => {
    const env = await open();
    env.relay.host.desktop.externalEdit('persona', () => (env.relay.host.desktop.persona = 'gentleman'));
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    expect(writes(env)).toHaveLength(1);
    expect(screen.getByText('Not saved: configuration changed in Gentle Shell meanwhile. Showing the latest; choose again.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Gentleman' }).props.accessibilityState).toMatchObject({ selected: true });
    expect(env.relay.host.desktop.persona).toBe('gentleman');
    env.stop();
  });

  it('any other refusal puts the previous choice back with the reason', async () => {
    const env = await open();
    env.relay.host.desktop.configFailure = { code: 'write_failed', message: 'disk full' };
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    expect(screen.getByText('Not saved: disk full')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Gentleman' }).props.accessibilityState).toMatchObject({ selected: true });
    env.stop();
  });
});

describe('Models › Profiles & providers', () => {
  it('shows the active profile, the profiles and the sign-ins, and links to Profiles and Providers', async () => {
    const env = setup();
    await pump();
    const opened: string[] = [];
    await render(<ProvidersSummary link={env.link} machine="Workstation" onProfiles={() => opened.push('profiles')} onProviders={() => opened.push('providers')} />);
    await pump();
    expect(screen.getByText('Profiles & providers')).toBeTruthy();
    expect(screen.getByLabelText('Active profile: balanced')).toBeTruthy();
    expect(screen.getByLabelText('Profiles: balanced, deep, fast')).toBeTruthy();
    expect(screen.getByLabelText('Sign-ins: anthropic (oauth), openai (api_key)')).toBeTruthy();
    expect(screen.getByText('Model and sign-in details are read-only here. Use Profiles to edit agent routing and defaults.')).toBeTruthy();
    expect(env.desktop().every((d) => d.method.startsWith('get_'))).toBe(true);
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Manage profiles' })));
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Providers' })));
    expect(opened).toEqual(['profiles', 'providers']);
    env.stop();
  });

  it.each([
    ['providers not a list', { providers: 'anthropic', truncated: false }],
    ['a provider without its id', { providers: [{ configured: false, type: null, source: null }], truncated: false }],
    ['a type without a sign-in', { providers: [{ provider: 'openai', configured: false, type: 'api_key', source: null }], truncated: false }],
  ])('a get_auth_status answer that can’t be read (%s) says so, in both languages, and rejects nothing unhandled', async (_name, auth) => {
    const env = setup();
    env.relay.host.desktop.auth = auth;
    await pump();
    await render(<ProvidersSummary link={env.link} machine="Workstation" />);
    await pump();
    expect(screen.getByText('Gentle Shell on Workstation sent sign-ins that can’t be read.')).toBeTruthy();
    expect(screen.queryByLabelText(/^Sign-ins:/)).toBeNull();
    expect(screen.getByLabelText('Active profile: balanced')).toBeTruthy();
    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('Gentle Shell en Workstation envió inicios de sesión que no se pueden leer.')).toBeTruthy();
    await act(async () => resetLanguageForTest());
    env.stop();
  });
});

describe('Agents › Gentle AI: a background helpers answer that can’t be read', () => {
  const BAD = { effective: 'maybe', source: 'default', malformed: false };

  it('says so, in both languages, rejects nothing unhandled and still reads the permission mode', async () => {
    const env = setup();
    env.relay.host.desktop.background = BAD;
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    expect(screen.getByText('Gentle Shell on Workstation sent a background helpers setting that can’t be read.')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Send helpers to the background' })).toBeNull();
    expect(screen.getByLabelText('Permissions (new sessions): normal')).toBeTruthy();
    await act(async () => setLanguageForTest('es'));
    expect(screen.getByText('Gentle Shell en Workstation envió un ajuste de ayudantes en segundo plano que no se puede leer.')).toBeTruthy();
    await act(async () => resetLanguageForTest());
    env.stop();
  });

  it('read again after a refused change: says so and rejects nothing unhandled', async () => {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    env.relay.host.desktop.backgroundFailure = { code: 'write_failed', message: 'could not write background-subagents.json' };
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    env.relay.host.desktop.background = BAD;
    await act(async () => fireEvent.press(screen.getByRole('button', { name: 'Turn on' })));
    await pump();
    expect(screen.getByText('Not changed: could not write background-subagents.json')).toBeTruthy();
    env.stop();
  });

  it('read again after an unknown outcome (an answer to the change that can’t be read): stays waiting, rejects nothing unhandled', async () => {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    env.relay.host.desktop.background = BAD;
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    expect(screen.getByText(/^The outcome is unknown: /)).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ disabled: true });
    env.stop();
  });
});

describe('Agents › Gentle AI: a change never waits on a link that is not live', () => {
  function manualClock() {
    const timers: ({ fn: () => void; ms: number } | null)[] = [];
    const clock: Clock = { now: () => 0, setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1, clearTimeout: (h) => void (timers[h as number] = null) };
    const fire = async (ms: number) => {
      await act(async () => {
        timers.forEach((t, i) => {
          if (t && t.ms === ms) {
            timers[i] = null;
            t.fn();
          }
        });
      });
      await pump();
    };
    return { clock, fire };
  }
  const setStatus = async (link: DesktopLink, status: string) => {
    await act(async () => (link.conversation as unknown as { update(p: object): void }).update({ status }));
  };

  it('persona: past the limit nothing is sent, the previous choice comes back and it says the machine is not reachable', async () => {
    const time = manualClock();
    const env = setup(time.clock);
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    await setStatus(env.link, 'reconnecting');
    await act(async () => fireEvent.press(screen.getByRole('radio', { name: 'Neutral' })));
    await pump();
    await time.fire(WRITE_LIVE_LIMIT_MS);
    expect(screen.getByText('Not saved: Workstation is not reachable right now (its session was not ready within 5 seconds), so nothing was sent.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Gentleman' }).props.accessibilityState).toMatchObject({ selected: true });
    await setStatus(env.link, 'live');
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_config')).toEqual([]);
    env.stop();
  });

  it('background helpers: the same bound, the switch back as it was', async () => {
    const time = manualClock();
    const env = setup(time.clock);
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    await setStatus(env.link, 'attaching');
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    await time.fire(WRITE_LIVE_LIMIT_MS);
    expect(screen.getByText('Not changed: Workstation is not reachable right now (its session was not ready within 5 seconds), so nothing was sent.')).toBeTruthy();
    await setStatus(env.link, 'live');
    await pump();
    expect(env.desktop().filter((d) => d.method === 'set_background_subagents')).toEqual([]);
    env.stop();
  });
});

describe('Agents › Gentle AI: replies after the section is gone set nothing', () => {
  function watchState() {
    const react = jest.requireActual<typeof import('react')>('react');
    const realUseState = react.useState;
    const late: unknown[] = [];
    let gone = false;
    const spy = jest.spyOn(react, 'useState').mockImplementation(((initial: unknown) => {
      const [value, set] = realUseState(initial);
      return [value, (next: unknown) => {
        if (gone) late.push(next);
        set(next as never);
      }];
    }) as typeof react.useState);
    return { late, leave: () => (gone = true), restore: () => spy.mockRestore() };
  }
  function hold(link: DesktopLink, method: string) {
    const request = link.request.bind(link);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(link, 'request').mockImplementation(async (m, params) => {
      const answer = await request(m, params);
      if (m === method) await gate;
      return answer;
    });
    return () => release();
  }

  it.each(['get_config', 'get_background_subagents', 'get_permission_mode'])('the first read’s %s answer arrives after unmount: no state update, no warning', async (method) => {
    const errors = jest.spyOn(console, 'error');
    const watch = watchState();
    try {
      const env = setup();
      await pump();
      const release = hold(env.link, method);
      const view = await render(<GentleAiSection link={env.link} machine="Workstation" />);
      await pump();
      expect(env.desktop().map((d) => d.method)).toContain(method);
      watch.leave();
      await act(async () => view.unmount());
      release();
      await pump();
      expect(watch.late).toEqual([]);
      expect(errors).not.toHaveBeenCalled();
      env.stop();
    } finally {
      watch.restore();
      errors.mockRestore();
    }
  });

  it('the re-read after an unknown outcome answers after unmount: no state update, no warning', async () => {
    const errors = jest.spyOn(console, 'error');
    const watch = watchState();
    try {
      const env = setup();
      await pump();
      const view = await render(<GentleAiSection link={env.link} machine="Workstation" />);
      await pump();
      const write = env.link.write.bind(env.link);
      jest.spyOn(env.link, 'write').mockImplementationOnce(async (m, params) => {
        await write(m, params);
        return { surprise: true };
      });
      const release = hold(env.link, 'get_background_subagents');
      await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
      await pump();
      expect(screen.getByText(/^The outcome is unknown: /)).toBeTruthy();
      watch.leave();
      await act(async () => view.unmount());
      release();
      await pump();
      expect(watch.late).toEqual([]);
      expect(errors).not.toHaveBeenCalled();
      env.stop();
    } finally {
      watch.restore();
      errors.mockRestore();
    }
  });
});

describe('Agents › Gentle AI: the re-read after a change answered in a way that can’t be read', () => {
  async function changeWithUnreadableAnswer(prepare: (env: ReturnType<typeof setup>) => void) {
    const env = setup();
    await pump();
    await render(<GentleAiSection link={env.link} machine="Workstation" />);
    await pump();
    const write = env.link.write.bind(env.link);
    jest.spyOn(env.link, 'write').mockImplementationOnce(async (m, params) => {
      await write(m, params);
      return { surprise: true };
    });
    prepare(env);
    await act(async () => fireEvent.press(screen.getByRole('switch', { name: 'Send helpers to the background' })));
    await pump();
    return env;
  }
  const sets = (env: ReturnType<typeof setup>) => env.desktop().filter((d) => d.method === 'set_background_subagents');

  it('a refused re-read keeps the switch disabled; set_background_subagents was sent once', async () => {
    const env = await changeWithUnreadableAnswer((e) => e.relay.host.desktop.refuse.add('get_background_subagents'));
    expect(screen.getByText(/^The outcome is unknown: /)).toBeTruthy();
    const toggle = screen.getByRole('switch', { name: 'Send helpers to the background' });
    expect(toggle.props.accessibilityState).toMatchObject({ disabled: true, checked: false });
    await act(async () => fireEvent.press(toggle));
    await pump();
    expect(sets(env)).toEqual([{ method: 'set_background_subagents', params: { policy: 'on' } }]);
    env.stop();
  });

  it('a good re-read enables the switch with the value read', async () => {
    const env = await changeWithUnreadableAnswer((e) => (e.relay.host.desktop.background = { ...e.relay.host.desktop.background, effective: 'on', source: 'global' }));
    expect(screen.getByText(/^The outcome is unknown: /)).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Send helpers to the background' }).props.accessibilityState).toMatchObject({ disabled: false, checked: true });
    expect(screen.getByLabelText('Background subagents: on · global file')).toBeTruthy();
    expect(sets(env)).toHaveLength(1);
    env.stop();
  });
});
