import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { setOpenAsk } from '../../notifications/live/asks';
import { fakeBack } from '../../testing/shell/testBack';
import { fakeKeyboard, type FakeKeyboard } from '../../testing/ui/testKeyboard';
import { cover } from '../../ui/covers';
import { AppUpdateSection } from '../../settings/AppUpdateSection';
import { SheetHost } from '../../ui/SheetHost';
import { appLocalVoice, setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice } from '../../testing/voice/local/voice';
import { AppUpdateNotice, SETTLE_MS } from '../AppUpdateNotice';
import { CHECK_EVERY_MS } from '../appUpdates';
import { fakeGithub, fakeUpdates, releaseAnswer } from '../../testing/updates/testReleases';

const TITLE = 'Gentle Shell Mobile 0.1.6 is available';
const PAGE = 'https://github.com/GalvareyPoco/gentle-shell-mobile/releases/tag/v0.1.6';

let keyboard: FakeKeyboard;
let back: ReturnType<typeof fakeBack>;
let openURL: jest.SpyInstance;
beforeEach(() => {
  jest.useFakeTimers();
  keyboard = fakeKeyboard('android');
  back = fakeBack();
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  setAppLocalVoice(undefined);
  resetLanguageForTest();
  openURL.mockRestore();
  back.restore();
  keyboard.restore();
  jest.useRealTimers();
});

const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));
const press = (name: string) => act(async () => void fireEvent.press(screen.getByRole('button', { name })));
const shown = () => screen.queryByText(TITLE) !== null;

async function mounted(options: Parameters<typeof fakeUpdates>[0] = {}) {
  const env = fakeUpdates(options);
  const view = (busy: boolean) => (
    <SheetHost>
      <AppUpdateNotice updates={env.updates} busy={busy} />
    </SheetHost>
  );
  const { rerender } = await render(view(false));
  await act(async () => env.updates.start());
  return { ...env, busy: (busy: boolean) => rerender(view(busy)) };
}

describe('the notice of a new version', () => {
  it('waits for a quiet moment, then says the version, the installed one and the size', async () => {
    await mounted();
    expect(shown()).toBe(false);
    await wait(SETTLE_MS - 1);
    expect(shown()).toBe(false);
    await wait(1);
    expect(shown()).toBe(true);
    expect(screen.getByText('you have 0.1.5 · 78 MB')).toBeTruthy();
    for (const name of ["What's new", 'Later', 'Skip this version', 'Download']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByTestId('app-update-notice').props).toMatchObject({ accessibilityLiveRegion: 'polite' });
  });

  it('reads in Spanish', async () => {
    setLanguageForTest('es');
    await mounted();
    await wait(SETTLE_MS);
    expect(screen.getByText('Gentle Shell Mobile 0.1.6 está disponible')).toBeTruthy();
    expect(screen.getByText('tienes 0.1.5 · 78 MB')).toBeTruthy();
    for (const name of ['Novedades', 'Más tarde', 'Omitir esta versión', 'Descargar']) expect(screen.getByRole('button', { name })).toBeTruthy();
  });

  it('shows nothing without a newer version', async () => {
    await mounted({ github: fakeGithub(releaseAnswer('0.1.5')) });
    await wait(SETTLE_MS);
    expect(screen.queryByTestId('app-update-notice')).toBeNull();
  });

  it.each<[string, () => Promise<() => Promise<void> | void>]>([
    ['a sheet or a dialog is open', async () => cover()],
    [
      'a question waits',
      async () => {
        setOpenAsk('m/s', { questionId: 'q', kind: 'confirm' });
        return () => setOpenAsk('m/s', null);
      },
    ],
    [
      'the keyboard is up',
      async () => {
        await keyboard.show(300);
        return keyboard.hide;
      },
    ],
    [
      'the person dictates',
      async () => {
        const { store, dictations } = appLocalVoice()!;
        await store.select('whisper-base');
        const dictation = dictations.of('chat');
        dictation.attach({ write: () => undefined, onNoModel: () => undefined }, { key: 'chat', dictate: () => undefined });
        dictation.toggle();
        await jest.advanceTimersByTimeAsync(0);
        expect(dictation.snapshot().state).toBe('listening');
        return () => dictation.cancel();
      },
    ],
  ])('waits while %s, also once it is on screen', async (_what, begin) => {
    setAppLocalVoice(fakeVoice({ installed: ['whisper-base'] }).voice);
    let end!: () => Promise<void> | void;
    await act(async () => void (end = await begin()));
    await mounted();
    await wait(10 * SETTLE_MS);
    expect(shown()).toBe(false);
    await act(async () => void (await end()));
    await wait(SETTLE_MS);
    expect(shown()).toBe(true);
    await act(async () => void (end = await begin()));
    expect(shown()).toBe(false);
    await act(async () => void (await end()));
  });

  it('waits while the shell says something is in use, and begins to count again', async () => {
    const env = await mounted();
    await wait(SETTLE_MS - 1);
    await env.busy(true);
    await wait(10 * SETTLE_MS);
    expect(shown()).toBe(false);
    await env.busy(false);
    await wait(SETTLE_MS - 1);
    expect(shown()).toBe(false);
    await wait(1);
    expect(shown()).toBe(true);
  });
});

describe('its buttons', () => {
  it('Skip this version takes it away; a newer one comes', async () => {
    const env = await mounted();
    await wait(SETTLE_MS);
    await press('Skip this version');
    await wait(SETTLE_MS);
    expect(shown()).toBe(false);
    env.clock.now += CHECK_EVERY_MS;
    env.github.answer = releaseAnswer('0.1.7');
    await act(async () => env.foreground(true));
    await wait(SETTLE_MS);
    expect(screen.getByText('Gentle Shell Mobile 0.1.7 is available')).toBeTruthy();
  });

  it('Later takes it away until the next day', async () => {
    const env = await mounted();
    await wait(SETTLE_MS);
    await press('Later');
    await wait(SETTLE_MS);
    expect(shown()).toBe(false);
    env.clock.now += CHECK_EVERY_MS;
    await act(async () => env.foreground(true));
    await wait(SETTLE_MS);
    expect(shown()).toBe(true);
  });

  it('Open in GitHub asks before opening the release’s page', async () => {
    await mounted();
    await wait(SETTLE_MS);
    await press('Open in GitHub');
    expect(screen.getByText('Open this link?')).toBeTruthy();
    expect(screen.getByText(PAGE)).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
    await press('Open link');
    expect(openURL.mock.calls).toEqual([[PAGE]]);
  });

  it('Later on what was downloaded hides it, and Skip deletes it', async () => {
    const env = await mounted();
    await wait(SETTLE_MS);
    await press('Download');
    await act(async () => env.phone.native.end('done'));
    await press('Later');
    await wait(SETTLE_MS);
    expect(shown()).toBe(false);
    expect(env.phone.native.calls.at(-1)).toMatch(/^download/);
    await act(async () => env.updates.skip('0.1.6'));
    expect(env.phone.native.calls.at(-1)).toBe('clean');
  });
});

describe('downloading and installing from it', () => {
  const begun = async () => {
    const env = await mounted();
    await wait(SETTLE_MS);
    expect(screen.getByText('you have 0.1.5 · 78 MB')).toBeTruthy();
    await press('Download');
    return env;
  };
  const github = () => screen.getByRole('button', { name: 'Open in GitHub' });
  const only = (...names: string[]) => {
    for (const name of ['Later', 'Skip this version', 'Download', 'Cancel', 'Install', 'Retry']) expect([name, screen.queryByRole('button', { name }) !== null]).toEqual([name, names.includes(name)]);
    expect(github()).toBeTruthy();
  };

  it('shows the progress with Cancel, checks, and offers to install', async () => {
    const env = await begun();
    expect(screen.getByText('Downloading 0.1.6: 0% of 78 MB')).toBeTruthy();
    only('Cancel');
    await act(async () => env.phone.native.progress(77723605 / 2));
    expect(screen.getByText('Downloading 0.1.6: 50% of 78 MB')).toBeTruthy();
    expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ min: 0, max: 100, now: 50 });
    expect(screen.getByTestId('app-update-notice').props.accessibilityLiveRegion).toBe('none');
    await act(async () => env.phone.native.progress(77723605));
    expect(screen.getByText('Checking the download…')).toBeTruthy();
    only();
    await act(async () => env.phone.native.end('done'));
    expect(screen.getByText(/^Downloaded and checked\. Android asks you to confirm/)).toBeTruthy();
    only('Install', 'Later', 'Skip this version');
    await press('Install');
    expect(screen.getByText('Waiting for Android’s confirmation…')).toBeTruthy();
    expect(env.phone.native.calls.slice(-3)).toEqual(['prepare 0.1.6', 'save', 'confirm']);
    only();
  });

  it('Cancel goes back to the offer', async () => {
    const env = await begun();
    await press('Cancel');
    expect(env.phone.native.calls.at(-1)).toBe('cancel');
    only('Later', 'Skip this version', 'Download');
  });

  it('goes on while the notice is hidden, in Settings too, without beginning again', async () => {
    const env = await begun();
    await env.busy(true);
    expect(shown()).toBe(false);
    await act(async () => env.phone.native.progress(77723605 / 4));
    await env.busy(false);
    await wait(SETTLE_MS);
    expect(screen.getByText('Downloading 0.1.6: 25% of 78 MB')).toBeTruthy();
    await act(async () => screen.unmount());
    await render(<AppUpdateSection updates={env.updates} />);
    expect(screen.getByText('Downloading 0.1.6: 25% of 78 MB')).toBeTruthy();
    expect(env.phone.native.calls.filter((call) => call.startsWith('download'))).toHaveLength(1);
  });

  it('shows in the notice what was begun in Settings, also with the automatic check off', async () => {
    const env = await mounted();
    await act(async () => env.updates.setAutomatic(false));
    await act(async () => env.updates.later('0.1.6'));
    await wait(SETTLE_MS);
    expect(shown()).toBe(false);
    await act(async () => env.updates.download(env.updates.view().release!));
    await wait(SETTLE_MS);
    expect(screen.getByText('Downloading 0.1.6: 0% of 78 MB')).toBeTruthy();
  });

  it('says why it failed, with Retry', async () => {
    const env = await begun();
    await act(async () => env.phone.native.end('digest'));
    expect(screen.getByRole('alert')).toHaveTextContent('The file doesn’t match the release’s SHA-256, so it was deleted.');
    only('Retry', 'Later', 'Skip this version');
    await press('Retry');
    expect(screen.getByText('Downloading 0.1.6: 0% of 78 MB')).toBeTruthy();
    await act(async () => env.phone.native.end('done'));
    env.phone.native.prepared = 'space';
    await press('Install');
    expect(screen.getByRole('alert')).toHaveTextContent('There isn’t enough free space on this phone for the update.');
    env.phone.native.prepared = 'ready';
    await press('Retry');
    expect(env.phone.native.calls.at(-1)).toBe('confirm');
  });

  it('says that the drafts couldn’t be saved, with Retry', async () => {
    const env = await begun();
    await act(async () => env.phone.native.end('done'));
    env.phone.work.saves = false;
    await press('Install');
    expect(screen.getByRole('alert')).toHaveTextContent('Your drafts couldn’t be saved, so the update wasn’t opened. The download is still on this phone.');
    only('Retry', 'Later', 'Skip this version');
  });

  it('a newer version found meanwhile ends the download it hides', async () => {
    const env = await begun();
    env.github.answer = releaseAnswer('0.1.7');
    await act(async () => env.updates.check());
    expect(env.phone.native.calls.slice(-2)).toEqual(['cancel', 'clean']);
    expect(env.phone.installer.view().step).toEqual({ kind: 'none' });
    await act(async () => screen.unmount());
    await render(<AppUpdateSection updates={env.updates} />);
    expect(screen.getByText('Gentle Shell Mobile 0.1.7 is available')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download' })).toBeTruthy();
  });

  it('checking again and finding the same version leaves the download alone', async () => {
    const env = await begun();
    await act(async () => env.updates.check());
    env.github.answer = new Error('offline');
    await act(async () => env.updates.check());
    expect(env.phone.native.calls.filter((call) => /cancel|^clean$/.test(call))).toEqual(['clean']);
    expect(env.phone.installer.view().step).toEqual({ kind: 'downloading', done: 0 });
  });

  it('explains Android’s permission before its settings, and says when it wasn’t given', async () => {
    const env = await begun();
    env.phone.native.allowed = false;
    await act(async () => env.phone.native.end('done'));
    await press('Install');
    expect(screen.getByText(/^Android needs you to allow this app/)).toBeTruthy();
    expect(env.phone.native.calls).not.toContain('askToAllow');
    await press('Open Android’s settings');
    expect(env.phone.native.calls.at(-1)).toBe('askToAllow');
    await act(async () => env.foreground(true));
    expect(screen.getByText(/^Android still doesn’t let this app/)).toBeTruthy();
    expect(github()).toBeTruthy();
  });

  it('says that a dictation or a message comes first', async () => {
    const env = await begun();
    await act(async () => env.phone.native.end('done'));
    env.phone.work.sending = true;
    await press('Install');
    expect(screen.getByText('A message is on its way. Install once it’s sent.')).toBeTruthy();
    env.phone.work.sending = false;
    env.phone.work.dictating = true;
    await press('Install');
    expect(screen.getByText('A dictation is under way. Install when it ends.')).toBeTruthy();
    expect(env.phone.native.calls.at(-1)).toMatch(/^download/);
  });
});

describe('What’s new', () => {
  const notes = async (body: string | null) => {
    const env = await mounted({ github: fakeGithub(releaseAnswer('0.1.6', { body })) });
    await wait(SETTLE_MS);
    await press("What's new");
    return env;
  };

  it('shows the notes as Markdown in a sheet, with the notice still there behind and after it', async () => {
    await notes('## Lists\n\n- **Faster** scrolling');
    expect(screen.getByRole('header', { name: 'Lists' })).toBeTruthy();
    expect(screen.getByText('Faster')).toBeTruthy();
    expect(shown()).toBe(true);
    await press('Close');
    expect(screen.queryByText('Faster')).toBeNull();
    expect(shown()).toBe(true);
  });

  it('a link asks first, over the notes; one that could deceive doesn’t open', async () => {
    await notes('[the guide](https://example.com/guide) and [this](https://user@example.com/)');
    await act(async () => void fireEvent.press(screen.getByRole('link', { name: 'the guide' })));
    expect(openURL).not.toHaveBeenCalled();
    expect(screen.getByText('https://example.com/guide')).toBeTruthy();
    await press('Cancel');
    await act(async () => void fireEvent.press(screen.getByRole('link', { name: 'this' })));
    expect(screen.getByText('Link not opened')).toBeTruthy();
    expect(screen.getByText('The release notes had this link:')).toBeTruthy();
    await press('OK');
    expect(openURL).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'the guide' })).toBeTruthy();
  });

  it('loads no image: it is a link with its words', async () => {
    await notes('![a screenshot](https://example.com/shot.png)');
    expect(screen.getByRole('link', { name: 'a screenshot' })).toBeTruthy();
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn).toContain('a screenshot');
    expect(drawn).not.toContain('shot.png');
    expect(drawn).not.toContain('"type":"Image"');
  });

  it('says when they were cut, and when there are none', async () => {
    await notes('x'.repeat(9000));
    expect(screen.getByText(/Read the complete notes at the source/)).toBeTruthy();
    await press('Close');
    await act(async () => screen.unmount());
    await notes(null);
    expect(screen.getByText('No description published.')).toBeTruthy();
  });
});
