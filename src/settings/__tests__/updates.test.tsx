import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { DesktopLink } from '../../controls/desktopLink';
import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { MemoryStorage } from '../../machines/store';
import { fakeRelay, pump } from '../../testing/relayHarness';
import { fakeUpdateHost } from '../../updates/fakeUpdateHost';
import { ENGRAM_LATEST, NPM_LATEST, type Fetcher } from '../../updates/latest';
import { SKIP_KEY } from '../../updates/skip';
import { UpdatesSection } from '../UpdatesSection';

type Rec = Record<string, unknown>;

afterEach(() => resetLanguageForTest());

const INSTALLED = "Upgraded to Gentle Shell 5.4.0 with Pi 1.6.0 (from 5.3.0-1.6.0). Run 'gentle-shell upgrade --rollback' to switch back.";
const PI_OUTPUT = 'Warning: Pi 1.10.0 is newer than the verified Pi 1.6.0.\nInstalled Pi 1.10.0.';

function setup(options: { refuse?: boolean; exec?: boolean; skipped?: Record<string, string> } = {}) {
  const relay = fakeRelay({ sessions: [{ id: 's1', title: 'Fix', cwd: '/home/me/shop', state: 'idle' }] });
  if (options.refuse) relay.host.desktop.refuse.add('get_update_status');
  const link = new DesktopLink(relay.client, 's1');
  const host = fakeUpdateHost({ exec: options.exec });
  const storage = new MemoryStorage();
  if (options.skipped) void storage.setItem(SKIP_KEY, JSON.stringify(options.skipped));
  const urls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    urls.push(url);
    if (url === NPM_LATEST) return { ok: true, json: async () => ({ version: '5.4.0' }) };
    if (url === ENGRAM_LATEST) return { ok: true, json: async () => ({ tag_name: 'v3.8.0' }) };
    throw new Error('offline');
  };
  const opened: string[] = [];
  const reads = () =>
    relay
      .sent('desktop')
      .map((m) => JSON.parse(String(m.payload)) as { method: string; params: Rec })
      .filter((p) => p.method === 'get_update_status')
      .map((p) => p.params);
  const view = () => (
    <UpdatesSection link={link} machine="Workstation" machineId="m1" host={host} storage={storage} fetcher={fetcher} openUrl={(url) => opened.push(url)} />
  );
  const stop = () => {
    link.stop();
    relay.client.close();
  };
  return { relay, link, host, storage, urls, opened, reads, view, stop };
}

describe('reading the machine’s update status', () => {
  it('reads get_update_status without refresh and shows the desktop’s rows', async () => {
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    expect(env.reads()).toEqual([{}]);
    expect(screen.getByText('Gentle Shell and Engram')).toBeTruthy();
    expect(screen.getByLabelText('Versions: gentle-shell 5.3.0 · pi 1.6.0')).toBeTruthy();
    expect(screen.getByLabelText('Channel: release')).toBeTruthy();
    expect(screen.getByLabelText('Gentle Shell: 5.4.0 is available')).toBeTruthy();
    expect(screen.getByLabelText('Update command: gentle-shell upgrade')).toBeTruthy();
    expect(screen.getByLabelText('Pi: 1.10.0 is available (you have 1.6.0) · run `gentle-shell update`')).toBeTruthy();
    expect(screen.getByLabelText('Last checked: 2026-12-20 10:30 UTC')).toBeTruthy();
    expect(screen.getByText('Gentle Shell 5.4.0 is available')).toBeTruthy();
    expect(screen.getByText('you have 5.3.0')).toBeTruthy();
    // Engram comes from GitHub on the phone, and the phone only shows it.
    expect(env.urls).toEqual([ENGRAM_LATEST]);
    expect(screen.getByLabelText('Engram: 3.8.0 (latest; installed version unknown)')).toBeTruthy();
    expect(screen.getByText(/The phone can’t update Engram/)).toBeTruthy();
    expect(env.host.calls).toEqual([]);
    env.stop();
  });

  it('Check for updates asks with refresh: true, only when tapped', async () => {
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    expect(env.reads()).toEqual([{}]);
    await fireEvent.press(screen.getByRole('button', { name: 'Check for updates' }));
    await pump();
    expect(env.reads()).toEqual([{}, { refresh: true }]);
    env.stop();
  });

  it('falls back to npm and GitHub, installed versions unknown, when the machine doesn’t report it', async () => {
    const env = setup({ refuse: true });
    await pump();
    await render(env.view());
    await pump();
    expect(env.urls.sort()).toEqual([ENGRAM_LATEST, NPM_LATEST].sort());
    expect(screen.getByText(/Gentle Shell on Workstation doesn’t report its update status/)).toBeTruthy();
    expect(screen.getByLabelText('Versions: unknown')).toBeTruthy();
    expect(screen.getByLabelText('Gentle Shell: 5.4.0 (latest; installed version unknown)')).toBeTruthy();
    expect(screen.getByText('Gentle Shell 5.4.0 is available')).toBeTruthy();
    expect(screen.getByText('installed version unknown')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update Pi' })).toBeNull();
    env.stop();
  });

  it('opens the release page for Release notes', async () => {
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    const notes = screen.getAllByRole('button', { name: 'Release notes' });
    await fireEvent.press(notes[0]);
    await fireEvent.press(notes[1]);
    expect(env.opened).toEqual(['https://github.com/Gentleman-Programming/gentle-shell/releases/tag/v5.4.0', 'https://github.com/Gentleman-Programming/engram/releases/tag/v3.8.0']);
    env.stop();
  });

  it('Skip this version is kept on the phone for that machine, and hides the card', async () => {
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip this version' }));
    await pump();
    expect(JSON.parse((await env.storage.getItem(SKIP_KEY))!)).toEqual({ m1: '5.4.0' });
    expect(screen.queryByText('Gentle Shell 5.4.0 is available')).toBeNull();
    expect(env.host.calls).toEqual([]);
    env.stop();
  });

  it('shows no card for a version skipped on that machine, and the card for another machine’s skip', async () => {
    const env = setup({ skipped: { m1: '5.4.0' } });
    await pump();
    await render(env.view());
    await pump();
    expect(screen.queryByText('Gentle Shell 5.4.0 is available')).toBeNull();
    env.stop();
    const other = setup({ skipped: { m2: '5.4.0' } });
    await pump();
    await render(other.view());
    await pump();
    expect(screen.getByText('Gentle Shell 5.4.0 is available')).toBeTruthy();
    other.stop();
  });
});

describe('Update now', () => {
  it('asks first; Cancel runs nothing', async () => {
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Update now' }));
    await pump();
    expect(screen.getByText('Update Gentle Shell on Workstation?')).toBeTruthy();
    expect(env.host.calls).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await pump();
    expect(screen.queryByText('Update Gentle Shell on Workstation?')).toBeNull();
    expect(env.host.calls).toEqual([]);
    env.stop();
  });

  it('runs gentle-shell upgrade once confirmed, says Updating… meanwhile, then shows the desktop’s green card with the output', async () => {
    const env = setup();
    env.host.hold = true;
    env.host.answer = () => INSTALLED;
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Update now' }));
    await pump();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Update now' }).at(-1)!);
    await pump();
    expect(env.host.calls.map((c) => c.argv)).toEqual([['gentle-shell', 'upgrade']]);
    expect(screen.getByText('Updating…')).toBeTruthy();
    expect(screen.getByText('This can take several minutes.')).toBeTruthy();
    env.host.release();
    await pump();
    expect(screen.getByText('Gentle Shell 5.4.0 is installed')).toBeTruthy();
    expect(screen.getByText('Open agent tabs on Workstation keep the old version until they restart there; the phone can’t restart them.')).toBeTruthy();
    expect(screen.getByText(INSTALLED)).toBeTruthy();
    // The status is read again, without refresh.
    expect(env.reads()).toEqual([{}, {}]);
    env.stop();
  });

  it('a confirm pressed twice before the screen redraws runs the update once', async () => {
    const env = setup();
    env.host.hold = true;
    env.host.answer = () => INSTALLED;
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Update now' }));
    await pump();
    const confirm = screen.getAllByRole('button', { name: 'Update now' }).at(-1)!;
    await act(async () => {
      fireEvent.press(confirm);
      fireEvent.press(confirm);
    });
    await pump();
    expect(env.host.calls.map((c) => c.argv)).toEqual([['gentle-shell', 'upgrade']]);
    env.host.release();
    await pump();
    env.stop();
  });

  it('shows a failure in red with the output', async () => {
    const env = setup();
    env.host.answer = () => ({ code: 1, stdout: '', stderr: 'npm ERR! code ENOTFOUND\n', truncated: false });
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Update now' }));
    await pump();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Update now' }).at(-1)!);
    await pump();
    expect(screen.getByText("The update didn't finish")).toBeTruthy();
    expect(screen.getByText("Gentle Shell's output is below; the version you had keeps running.")).toBeTruthy();
    expect(screen.getByText('npm ERR! code ENOTFOUND')).toBeTruthy();
    env.stop();
  });

  it('Update Pi asks, runs gentle-shell update and shows its output as is', async () => {
    const env = setup();
    env.host.answer = () => PI_OUTPUT;
    await pump();
    await render(env.view());
    await pump();
    await fireEvent.press(screen.getByRole('button', { name: 'Update Pi' }));
    await pump();
    expect(screen.getByText('Update Pi on Workstation?')).toBeTruthy();
    expect(env.host.calls).toEqual([]);
    await fireEvent.press(screen.getAllByRole('button', { name: 'Update Pi' }).at(-1)!);
    await pump();
    expect(env.host.calls.map((c) => c.argv)).toEqual([['gentle-shell', 'update']]);
    expect(screen.getByText('Warning: Pi 1.10.0 is newer than the verified Pi 1.6.0.')).toBeTruthy();
    expect(screen.getByText('Installed Pi 1.10.0.')).toBeTruthy();
    env.stop();
  });

  it('offers no update on a machine that doesn’t offer exec, and says why', async () => {
    const env = setup({ exec: false });
    await pump();
    await render(env.view());
    await pump();
    expect(screen.queryByRole('button', { name: 'Update now' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Update Pi' })).toBeNull();
    expect(screen.getByText(/Workstation doesn’t let this phone run programs/)).toBeTruthy();
    env.stop();
  });

  it('reads in Spanish with the desktop’s words', async () => {
    setLanguageForTest('es');
    const env = setup();
    await pump();
    await render(env.view());
    await pump();
    expect(screen.getByText('Gentle Shell y Engram')).toBeTruthy();
    expect(screen.getByLabelText('Versiones: gentle-shell 5.3.0 · pi 1.6.0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Buscar actualizaciones' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Actualizar ahora' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Notas de la versión' }).length).toBe(2);
    expect(screen.getByRole('button', { name: 'Omitir esta versión' })).toBeTruthy();
    expect(screen.getByText('Gentle Shell 5.4.0 está disponible')).toBeTruthy();
    env.stop();
  });
});
