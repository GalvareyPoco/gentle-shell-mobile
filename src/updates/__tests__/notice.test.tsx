import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { setOpenAsk } from '../../notifications/live/asks';
import { fakeBack } from '../../shell/testBack';
import { fakeKeyboard, type FakeKeyboard } from '../../ui/testKeyboard';
import { cover } from '../../ui/covers';
import { SheetHost } from '../../ui/SheetHost';
import { appLocalVoice, setAppLocalVoice } from '../../voice/local/app';
import { fakeVoice } from '../../voice/local/testing/voice';
import { AppUpdateNotice, SETTLE_MS } from '../AppUpdateNotice';
import { CHECK_EVERY_MS } from '../appUpdates';
import { fakeGithub, fakeUpdates, releaseAnswer } from '../testReleases';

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

  it('Download asks before opening the release’s page', async () => {
    await mounted();
    await wait(SETTLE_MS);
    await press('Download');
    expect(screen.getByText('Open this link?')).toBeTruthy();
    expect(screen.getByText(PAGE)).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
    await press('Open link');
    expect(openURL.mock.calls).toEqual([[PAGE]]);
  });

  it('Download hands the checked release to the installer there is', async () => {
    const download = jest.fn();
    const env = await mounted({ installer: { download } });
    await wait(SETTLE_MS);
    await press('Download');
    expect(download.mock.calls).toEqual([[env.updates.view().release, { openLink: expect.any(Function) }]]);
    expect(download.mock.calls[0][0].apk).toMatchObject({ name: 'gentle-shell-mobile-0.1.6-arm64-v8a.apk', sha256: 'a1'.repeat(32) });
    expect(screen.queryByText('Open this link?')).toBeNull();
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
