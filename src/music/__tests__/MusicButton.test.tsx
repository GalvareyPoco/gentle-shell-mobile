import { act, fireEvent, render, screen } from '@testing-library/react-native';

import { resetLanguageForTest, setLanguageForTest } from '../../i18n/store';
import { RelayRequestError } from '../../relay/client';
import { FakeClock } from '../../testing/fakeClock';
import { pump } from '../../testing/relayHarness';
import { PLAYER, SNAPSHOT, STOPPED, fakeMusicHost, type FakeMusicHost } from '../../testing/music/fakeMusicHost';
import { MusicButton } from '../MusicButton';


async function show(host: FakeMusicHost | null, clock = new FakeClock()) {
  const view = await render(<MusicButton client={host} top={0} clock={clock} />);
  await pump();
  return view;
}

describe('MusicButton', () => {
  it('shows only when the machine has a player that answers ctl --json', async () => {
    await show(fakeMusicHost());
    expect(screen.getByLabelText('Music')).toBeTruthy();
  });

  it('hides without a machine, without exec, without a player, or with an old player', async () => {
    const view = await show(null);
    expect(screen.queryByLabelText('Music')).toBeNull();
    await view.unmount();

    const noExec = fakeMusicHost({ exec: false });
    const second = await show(noExec);
    expect(screen.queryByLabelText('Music')).toBeNull();
    expect(noExec.calls).toEqual([]);
    await second.unmount();

    const none = fakeMusicHost();
    none.answer = () => new RelayRequestError('program not found', 'host');
    const third = await show(none);
    expect(screen.queryByLabelText('Music')).toBeNull();
    await third.unmount();

    const old = fakeMusicHost();
    old.answer = () => ({ code: 2, stdout: '', stderr: 'unrecognized arguments: --json', truncated: false });
    await show(old);
    expect(screen.queryByLabelText('Music')).toBeNull();
  });

  it('opens the player: the piece, its genre and mood, and the controls', async () => {
    const host = fakeMusicHost();
    await show(host);
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
    expect(screen.getByText('Cafe Rain')).toBeTruthy();
    expect(screen.getByText('jazz · \u201crainy cafe\u201d')).toBeTruthy();
    expect(screen.getByLabelText('Pause')).toBeTruthy();
    expect(screen.getByLabelText('Next piece, same mood')).toBeTruthy();
    expect(screen.getByLabelText('Stop the music')).toBeTruthy();
    expect(screen.getByLabelText('Music volume')).toBeTruthy();
    expect(screen.getByText('80%')).toBeTruthy();
    expect(screen.getByPlaceholderText('Describe a mood…')).toBeTruthy();
    expect(screen.getByText('Any language; Gentle Shell’s model reads it.')).toBeTruthy();

    await fireEvent.press(screen.getByLabelText('Next piece, same mood'));
    await pump();
    expect(host.calls.at(-1)!.argv).toEqual([PLAYER, 'ctl', 'next', '--json']);
    await fireEvent.press(screen.getByLabelText('Pause'));
    await pump();
    expect(host.calls.at(-1)!.argv).toEqual([PLAYER, 'ctl', 'toggle', '--json']);
  });

  it('sends a mood from the field and clears it', async () => {
    const host = fakeMusicHost();
    await show(host);
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
    await fireEvent.changeText(screen.getByPlaceholderText('Describe a mood…'), 'rainy night');
    await fireEvent.press(screen.getByLabelText('Send the mood'));
    await pump();
    expect(host.calls.some((c) => c.argv.join(' ') === `${PLAYER} --gentle-shell gentle-shell ctl mood rainy night --json`)).toBe(true);
    expect(screen.getByText('Now playing Cafe Rain')).toBeTruthy();
    expect(screen.getByPlaceholderText('Describe a mood…').props.value).toBe('');
  });

  it('offers Start when nothing plays', async () => {
    const host = fakeMusicHost();
    host.answer = (argv) => (argv[0] === PLAYER ? STOPPED : new RelayRequestError('program not found', 'host'));
    await show(host);
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
    expect(screen.getByText('Composed live by gentle-stream')).toBeTruthy();
    host.answer = () => SNAPSHOT;
    await fireEvent.press(screen.getByLabelText('Start music'));
    await pump();
    expect(host.calls.some((c) => c.argv.join(' ') === `${PLAYER} ctl start --json`)).toBe(true);
    expect(screen.getByText('Cafe Rain')).toBeTruthy();
  });

  it('shows the envelope’s error message', async () => {
    const host = fakeMusicHost();
    await show(host);
    await fireEvent.press(screen.getByLabelText('Music'));
    await pump();
    host.answer = () => '{"ok": false, "error": {"code": "unavailable", "message": "the player is unavailable"}}';
    await fireEvent.press(screen.getByLabelText('Next piece, same mood'));
    await pump();
    expect(screen.getByText('the player is unavailable')).toBeTruthy();
  });

  it('speaks Spanish (tú) when the app does', async () => {
    await act(async () => setLanguageForTest('es'));
    try {
      await show(fakeMusicHost());
      await fireEvent.press(screen.getByLabelText('Música'));
      await pump();
      expect(screen.getByLabelText('Otra pieza, mismo clima')).toBeTruthy();
      expect(screen.getByPlaceholderText('Describe un clima…')).toBeTruthy();
    } finally {
      await act(async () => resetLanguageForTest());
    }
  });
});
