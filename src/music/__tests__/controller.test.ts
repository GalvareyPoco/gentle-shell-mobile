import { RelayRequestError } from '../../relay/client';
import { FakeClock } from '../../testing/fakeClock';
import { flush } from '../../testing/relayHarness';
import { MusicController, nextPoll } from '../controller';
import { MusicCtl, SLOW_TIMEOUT_MS } from '../ctl';
import { PLAYER, SNAPSHOT, STOPPED, fakeMusicHost } from '../fakeMusicHost';

describe('nextPoll (mod.rs next_poll, INACTIVE_POLL)', () => {
  const base = { available: true, foreground: true, open: false, running: false };
  it('asks nothing in the background, checking back every 2 s', () => {
    expect(nextPoll({ ...base, foreground: false })).toEqual({ wait: 2000, poll: false });
    expect(nextPoll({ ...base, foreground: false, open: true, running: true })).toEqual({ wait: 2000, poll: false });
  });
  it('asks nothing without a player', () => {
    expect(nextPoll({ ...base, available: false })).toEqual({ wait: 5000, poll: false });
    expect(nextPoll({ ...base, available: null })).toEqual({ wait: 5000, poll: false });
  });
  it('polls every second while open, 1.5 s while music runs, 4 s otherwise', () => {
    expect(nextPoll({ ...base, open: true })).toEqual({ wait: 1000, poll: true });
    expect(nextPoll({ ...base, open: true, running: true })).toEqual({ wait: 1000, poll: true });
    expect(nextPoll({ ...base, running: true })).toEqual({ wait: 1500, poll: true });
    expect(nextPoll(base)).toEqual({ wait: 4000, poll: true });
  });
});

function setup() {
  const host = fakeMusicHost();
  const clock = new FakeClock();
  const controller = new MusicController(new MusicCtl(host), clock);
  const statuses = () => host.calls.filter((c) => c.argv[2] === 'status').length;
  return { host, clock, controller, statuses };
}

async function tick(clock: FakeClock, ms: number) {
  clock.advance(ms);
  await flush();
}

describe('MusicController', () => {
  it('finds the player and shows what plays', async () => {
    const { controller } = setup();
    expect(controller.view.available).toBeNull();
    controller.start();
    await flush();
    expect(controller.view.available).toBe(true);
    expect(controller.view.music).toEqual({ playing: true, volume: 80, name: 'Cafe Rain', genre: 'jazz', mood: 'rainy cafe' });
    expect(controller.view.volume).toBe(80);
  });

  it('polls status on the desktop’s cadence: closed, open, stopped, background', async () => {
    const { host, clock, controller, statuses } = setup();
    controller.start();
    await flush();
    expect(statuses()).toBe(1); // the detection
    // Music runs, popover closed: every 1.5 s.
    await tick(clock, 1499);
    expect(statuses()).toBe(1);
    await tick(clock, 1);
    expect(statuses()).toBe(2);
    // Open: every second, from now.
    controller.setOpen(true);
    await tick(clock, 1000);
    expect(statuses()).toBe(3);
    await tick(clock, 1000);
    expect(statuses()).toBe(4);
    // Stopped and closed: every 4 s.
    host.answer = () => STOPPED;
    await tick(clock, 1000);
    expect(statuses()).toBe(5);
    expect(controller.view.music).toBeNull();
    controller.setOpen(false);
    await tick(clock, 3999);
    expect(statuses()).toBe(5);
    await tick(clock, 1);
    expect(statuses()).toBe(6);
    // In the background nothing is asked, however long.
    controller.setForeground(false);
    await tick(clock, 60000);
    expect(statuses()).toBe(6);
    // Back: the cadence again.
    controller.setForeground(true);
    await tick(clock, 4000);
    expect(statuses()).toBe(7);
  });

  it('never runs two polls at once, and stops when disposed', async () => {
    const { host, clock, controller, statuses } = setup();
    controller.start();
    await flush();
    host.hold = true;
    await tick(clock, 1500);
    expect(host.waiting()).toBe(1);
    await tick(clock, 10000);
    expect(host.waiting()).toBe(1);
    host.hold = false;
    host.release();
    await flush();
    controller.dispose();
    const before = statuses();
    await tick(clock, 60000);
    expect(statuses()).toBe(before);
  });

  it('follows the player again when started after dispose (an effect run twice)', async () => {
    const { clock, controller, statuses } = setup();
    controller.start();
    controller.dispose();
    controller.start();
    await flush();
    expect(controller.view.available).toBe(true);
    const before = statuses();
    await tick(clock, 1500);
    expect(statuses()).toBe(before + 1);
  });

  it('shows no player and polls nothing when there is none', async () => {
    const { host, clock, controller } = setup();
    host.answer = () => new RelayRequestError('program not found', 'host');
    controller.start();
    await flush();
    expect(controller.view.available).toBe(false);
    const before = host.calls.length;
    await tick(clock, 60000);
    expect(host.calls.length).toBe(before);
  });

  it('shows an error with the envelope’s message until Stop (mod.rs apply, stop)', async () => {
    const { host, clock, controller } = setup();
    controller.start();
    await flush();
    host.answer = () => '{"ok": false, "error": {"code": "unavailable", "message": "the player is unavailable"}}';
    await tick(clock, 1500);
    expect(controller.view.note).toEqual({ kind: 'error', message: 'the player is unavailable' });
    host.answer = () => SNAPSHOT;
    await tick(clock, 1500);
    expect(controller.view.note).toEqual({ kind: 'error', message: 'the player is unavailable' });
    controller.stop();
    await flush();
    expect(controller.view.note).toBeNull();
  });

  it('sends the controls as their ctl actions and shows the answer', async () => {
    const { host, controller } = setup();
    controller.start();
    await flush();
    host.answer = () => SNAPSHOT.replace('"playing": true', '"playing": false');
    controller.toggle();
    await flush();
    expect(host.calls.at(-1)!.argv).toEqual([PLAYER, 'ctl', 'toggle', '--json']);
    expect(controller.view.music?.playing).toBe(false);
    controller.next();
    await flush();
    expect(host.calls.at(-1)!.argv).toEqual([PLAYER, 'ctl', 'next', '--json']);
    host.answer = () => STOPPED;
    controller.stop();
    await flush();
    expect(host.calls.at(-1)!.argv).toEqual([PLAYER, 'ctl', 'stop', '--json']);
    expect(controller.view.music).toBeNull();
  });

  it('sends one volume at a time, then only the latest (mod.rs set_volume)', async () => {
    const { host, clock, controller } = setup();
    controller.start();
    await flush();
    host.hold = true;
    controller.setVolume(10);
    controller.setVolume(20);
    controller.setVolume(130);
    expect(controller.view.volume).toBe(100);
    const volumes = () => host.calls.filter((c) => c.argv[2] === 'volume').map((c) => c.argv[3]);
    expect(volumes()).toEqual(['10']);
    host.release();
    await flush();
    expect(volumes()).toEqual(['10', '100']);
    host.hold = false;
    host.release();
    await flush();
    // A poll answering the old volume right after does not move the slider back.
    await tick(clock, 1000);
    expect(controller.view.volume).toBe(100);
    // Once settled, the player's volume shows again.
    await tick(clock, 3000);
    expect(controller.view.volume).toBe(80);
  });

  it('starts the player, then reads the mood, with the slow timeout (mod.rs set_mood)', async () => {
    const { host, controller } = setup();
    host.answer = (argv) => (argv[0] !== PLAYER ? new RelayRequestError('program not found', 'host') : STOPPED);
    controller.start();
    await flush();
    expect(controller.view.music).toBeNull();
    host.hold = true;
    host.answer = () => SNAPSHOT.replace('Cafe Rain', 'Summer Storm');
    expect(controller.submitMood('  rainy\nnight ')).toBe(true);
    expect(controller.view.job).toEqual({ kind: 'composing', mood: 'rainy night' });
    // A second mood while one runs is not taken.
    expect(controller.submitMood('sunny')).toBe(false);
    host.release();
    await flush();
    host.release();
    await flush();
    host.hold = false;
    host.release();
    await flush();
    const sent = host.calls.slice(-3);
    expect(sent[0]).toMatchObject({ argv: [PLAYER, 'ctl', 'start', '--json'], timeoutMs: SLOW_TIMEOUT_MS });
    expect(sent[1]).toMatchObject({ argv: [PLAYER, '--gentle-shell', 'gentle-shell', 'ctl', 'mood', 'rainy night', '--json'], timeoutMs: SLOW_TIMEOUT_MS });
    expect(sent[2].argv).toEqual([PLAYER, 'ctl', 'status', '--json']);
    expect(controller.view.job).toBeNull();
    expect(controller.view.note).toEqual({ kind: 'playing', name: 'Summer Storm' });
  });

  it('takes no empty mood', async () => {
    const { host, controller } = setup();
    controller.start();
    await flush();
    const before = host.calls.length;
    expect(controller.submitMood(' -- ')).toBe(false);
    await flush();
    expect(host.calls.length).toBe(before);
    expect(controller.view.job).toBeNull();
  });

  it('says the machine is still working when a slow job outlives the relay’s wait', async () => {
    const { host, controller } = setup();
    controller.start();
    await flush();
    host.answer = (argv) => (argv.includes('mood') ? new RelayRequestError('exec timed out', 'timeout') : SNAPSHOT);
    controller.submitMood('rain');
    await flush();
    expect(controller.view.job).toBeNull();
    expect(controller.view.note).toEqual({ kind: 'waiting' });
  });

  it('stops a job’s error at the first failing step', async () => {
    const { host, controller } = setup();
    host.answer = (argv) => (argv[0] !== PLAYER ? new RelayRequestError('program not found', 'host') : STOPPED);
    controller.start();
    await flush();
    host.answer = () => '{"ok": false, "error": {"code": "unavailable", "message": "the player is unavailable"}}';
    controller.startPlayer();
    await flush();
    expect(host.calls.filter((c) => c.argv.includes('mood'))).toEqual([]);
    expect(controller.view.note).toEqual({ kind: 'error', message: 'the player is unavailable' });
  });

  it('tells its listeners about changes', async () => {
    const { controller } = setup();
    const heard = jest.fn();
    const off = controller.subscribe(heard);
    controller.start();
    await flush();
    expect(heard).toHaveBeenCalled();
    off();
    heard.mockClear();
    controller.setOpen(true);
    expect(heard).not.toHaveBeenCalled();
  });
});
