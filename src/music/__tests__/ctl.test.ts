import { RelayRequestError, type RelayClient } from '../../relay/client';
import { CONTROL_TIMEOUT_MS, MOOD_MAX, SLOW_TIMEOUT_MS, MUSIC_ACTIONS, MusicCtl, clampVolume, ctlArgv, isMusicArgv, playerCandidates, sanitizeMood, type MusicCommand, type MusicHost } from '../ctl';
import { HOME, PLAYER, STOPPED, fakeMusicHost } from '../fakeMusicHost';

describe('the allowed actions', () => {
  it('are exactly the desktop ctl actions the app drives', () => {
    expect([...MUSIC_ACTIONS]).toEqual(['start', 'status', 'toggle', 'next', 'stop', 'volume', 'mood']);
  });

  it('build the exact argv for every action (client.rs builds_exact_args_for_every_action)', () => {
    expect(ctlArgv('gentle-stream', { action: 'start' })).toEqual(['gentle-stream', 'ctl', 'start', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'status' })).toEqual(['gentle-stream', 'ctl', 'status', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'toggle' })).toEqual(['gentle-stream', 'ctl', 'toggle', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'next' })).toEqual(['gentle-stream', 'ctl', 'next', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'stop' })).toEqual(['gentle-stream', 'ctl', 'stop', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'volume', percent: 60 })).toEqual(['gentle-stream', 'ctl', 'volume', '60', '--json']);
    // The launcher precedes `ctl`, and the mood text is one argument.
    expect(ctlArgv('gentle-stream', { action: 'mood', text: 'rainy night' })).toEqual([
      'gentle-stream',
      '--gentle-shell',
      'gentle-shell',
      'ctl',
      'mood',
      'rainy night',
      '--json',
    ]);
  });

  it('refuse anything else (null: nothing to run)', () => {
    const refused: unknown[] = [
      { action: 'play' },
      { action: 'pause' },
      { action: 'daemon' },
      { action: 'setup-samples' },
      { action: 'status --json; rm -rf ~' },
      { action: 'exec', argv: ['rm', '-rf', '/'] },
      { action: 'volume', percent: '50; rm -rf ~' },
      { action: 'volume', percent: Number.NaN },
      { action: 'volume' },
      { action: 'mood', text: '' },
      { action: 'mood', text: '   ' },
      { action: 'mood', text: 42 },
      { action: 'toString' },
      { action: '__proto__' },
      'status',
      null,
      undefined,
      ['status'],
    ];
    for (const command of refused) expect(ctlArgv('gentle-stream', command)).toBeNull();
  });

  it('take nothing from the command but its action and value', () => {
    const sneaky = { action: 'status', argv: ['rm', '-rf', '/'], program: '/bin/sh', value: '--model x' } as unknown as MusicCommand;
    expect(ctlArgv('gentle-stream', sneaky)).toEqual(['gentle-stream', 'ctl', 'status', '--json']);
  });
});

describe('clampVolume', () => {
  it('is a whole percent from 0 to 100', () => {
    expect(clampVolume(60)).toBe(60);
    expect(clampVolume(42.6)).toBe(43);
    expect(clampVolume(150)).toBe(100);
    expect(clampVolume(-5)).toBe(0);
    expect(clampVolume(Infinity)).toBe(100);
    expect(clampVolume(Number.NaN)).toBeNull();
    expect(clampVolume('50' as unknown as number)).toBeNull();
  });

  it('clamps what goes out', () => {
    expect(ctlArgv('gentle-stream', { action: 'volume', percent: 250 })).toEqual(['gentle-stream', 'ctl', 'volume', '100', '--json']);
    expect(ctlArgv('gentle-stream', { action: 'volume', percent: -1 })).toEqual(['gentle-stream', 'ctl', 'volume', '0', '--json']);
  });
});

describe('sanitizeMood', () => {
  it('folds white space and line breaks into single spaces, trimmed', () => {
    expect(sanitizeMood('  rainy\n night\t in a  café ')).toBe('rainy night in a café');
  });

  it('drops control and direction-override characters', () => {
    expect(sanitizeMood('a\u0000b\u0007c\u001b[31m')).toBe('a b c [31m');
    expect(sanitizeMood('night\u202e\u2066 rain\u2069')).toBe('night rain');
    expect(sanitizeMood('line\u2028break\u0085here')).toBe('line break here');
  });

  it('never starts with a dash, so the player never reads it as an option', () => {
    expect(sanitizeMood('--help')).toBe('help');
    expect(sanitizeMood('- -model x')).toBe('model x');
    expect(sanitizeMood('-h')).toBe('h');
    expect(sanitizeMood('a -h')).toBe('a -h');
  });

  it(`keeps at most ${MOOD_MAX} characters (the player's MOOD_MAX)`, () => {
    expect(sanitizeMood('a'.repeat(250))).toBe('a'.repeat(MOOD_MAX));
    // Characters, not UTF-16 units: an emoji counts once.
    const emoji = sanitizeMood('😀'.repeat(MOOD_MAX + 1))!;
    expect(Array.from(emoji)).toHaveLength(MOOD_MAX);
    // Cut at a space: no trailing space.
    expect(sanitizeMood(`${'a'.repeat(MOOD_MAX - 1)} b`)).toBe('a'.repeat(MOOD_MAX - 1));
  });

  it('is null when nothing is left', () => {
    expect(sanitizeMood('')).toBeNull();
    expect(sanitizeMood(' \n\t ')).toBeNull();
    expect(sanitizeMood('---')).toBeNull();
    expect(sanitizeMood('\u0000\u202e')).toBeNull();
    expect(sanitizeMood(7 as unknown as string)).toBeNull();
  });

  it('sanitizes what goes out', () => {
    expect(ctlArgv('gentle-stream', { action: 'mood', text: '--gentle-shell /bin/sh\nrain' })).toEqual([
      'gentle-stream',
      '--gentle-shell',
      'gentle-shell',
      'ctl',
      'mood',
      'gentle-shell /bin/sh rain',
      '--json',
    ]);
  });
});

describe('isMusicArgv (the last check before exec)', () => {
  it('lets through exactly what ctlArgv builds, for each player', () => {
    for (const program of playerCandidates(HOME)) {
      for (const command of [
        { action: 'start' },
        { action: 'status' },
        { action: 'toggle' },
        { action: 'next' },
        { action: 'stop' },
        { action: 'volume', percent: 0 },
        { action: 'volume', percent: 100 },
        { action: 'mood', text: 'rainy night in a small café' },
      ] as MusicCommand[]) {
        expect(isMusicArgv(ctlArgv(program, command)!, HOME)).toBe(true);
      }
    }
  });

  it('refuses any other argv', () => {
    const refused: string[][] = [
      [],
      ['rm', '-rf', '/'],
      ['sh', '-c', 'gentle-stream ctl status --json'],
      ['/tmp/gentle-stream', 'ctl', 'status', '--json'],
      [`${HOME}/../evil/gentle-stream`, 'ctl', 'status', '--json'],
      ['gentle-stream', 'ctl', 'play', '--json'],
      ['gentle-stream', 'ctl', 'status'],
      ['gentle-stream', 'ctl', 'status', '--json', '--model', 'x'],
      ['gentle-stream', 'daemon'],
      ['gentle-stream', 'setup-samples'],
      ['gentle-stream', 'ctl', 'volume', '101', '--json'],
      ['gentle-stream', 'ctl', 'volume', '050', '--json'],
      ['gentle-stream', 'ctl', 'volume', '5.5', '--json'],
      ['gentle-stream', 'ctl', 'toggle', 'x', '--json'],
      ['gentle-stream', 'ctl', 'mood', 'rain', '--json'],
      ['gentle-stream', '--gentle-shell', '/bin/sh', 'ctl', 'mood', 'rain', '--json'],
      ['gentle-stream', '--gentle-shell', 'gentle-shell', 'ctl', 'mood', '--help', '--json'],
      ['gentle-stream', '--gentle-shell', 'gentle-shell', 'ctl', 'mood', 'a\nb', '--json'],
      ['gentle-stream', '--gentle-shell', 'gentle-shell', 'ctl', 'mood', 'a'.repeat(MOOD_MAX + 1), '--json'],
      ['gentle-stream', '--gentle-shell', 'gentle-shell', 'ctl', 'status', '--json'],
      ['gentle-stream', 'ctl', 'daemon', '--json'],
      ['gentle-stream', 'ctl', 'pause', '--json'],
      ['gentle-stream', 'ctl', 'status', '--json', '--json'],
    ];
    for (const argv of refused) expect(isMusicArgv(argv, HOME)).toBe(false);
  });

  it('knows the players the desktop looks for, in its order (setup/music.rs player)', () => {
    expect(playerCandidates(HOME)).toEqual([
      `${HOME}/.local/share/gentle-shell-gpui/toolchain/music/bin/gentle-stream`,
      `${HOME}/Library/Application Support/gentle-shell-gpui/toolchain/music/bin/gentle-stream`,
      'gentle-stream',
      `${HOME}/.gentle-shell/music/bin/gentle-stream`,
    ]);
  });
});

describe('MusicCtl', () => {
  it('runs over the relay client as it is (no relay change needed)', () => {
    // A compile-time check: RelayClient is a MusicHost.
    const fits = (client: RelayClient): MusicHost => client;
    expect(typeof fits).toBe('function');
  });

  it('finds the player with `ctl status --json` in the home folder, and runs controls there', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    expect(await ctl.detect()).toBe(true);
    expect(host.browsed).toEqual(['~']);
    expect(host.calls.map((c) => c.argv)).toEqual([[PLAYER, 'ctl', 'status', '--json']]);
    expect(host.calls[0]).toMatchObject({ cwd: HOME });
    expect(ctl.program).toBe(PLAYER);
    const outcome = await ctl.run({ action: 'next' });
    expect(outcome).toEqual({ ok: true, state: { playing: true, volume: 80, name: 'Cafe Rain', genre: 'jazz', mood: 'rainy cafe' } });
    expect(host.calls[1]).toEqual({ cwd: HOME, argv: [PLAYER, 'ctl', 'next', '--json'], timeoutMs: CONTROL_TIMEOUT_MS });
  });

  it('tries the players in order and takes the first that runs', async () => {
    const host = fakeMusicHost();
    host.answer = (argv) => (argv[0] === 'gentle-stream' ? STOPPED : new RelayRequestError('program not found', 'host'));
    const ctl = new MusicCtl(host);
    expect(await ctl.detect()).toBe(true);
    expect(ctl.program).toBe('gentle-stream');
    expect(host.calls.map((c) => c.argv[0])).toEqual(playerCandidates(HOME).slice(0, 3));
  });

  it('counts an idle player answering nothing_playing as one', async () => {
    const host = fakeMusicHost();
    host.answer = () => '{"ok": false, "error": {"code": "nothing_playing", "message": "nothing is playing"}}';
    expect(await new MusicCtl(host).detect()).toBe(true);
  });

  it('has no player without exec, without one installed, on Windows, or with an old plain-text ctl', async () => {
    const noExec = fakeMusicHost({ exec: false });
    expect(await new MusicCtl(noExec).detect()).toBe(false);
    expect(noExec.calls).toEqual([]);
    expect(noExec.browsed).toEqual([]);

    const none = fakeMusicHost();
    none.answer = () => new RelayRequestError('program not found', 'host');
    expect(await new MusicCtl(none).detect()).toBe(false);
    expect(none.calls).toHaveLength(playerCandidates(HOME).length);

    const windows = fakeMusicHost({ home: 'C:\\Users\\me' });
    expect(await new MusicCtl(windows).detect()).toBe(false);
    expect(windows.calls).toEqual([]);

    const old = fakeMusicHost();
    old.answer = () => ({ code: 2, stdout: '', stderr: 'gentle-stream: error: unrecognized arguments: --json', truncated: false });
    expect(await new MusicCtl(old).detect()).toBe(false);
  });

  it('runs nothing it may not: a refused command never reaches exec', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.calls.length = 0;
    for (const command of [{ action: 'play' }, { action: 'exec', argv: ['rm'] }, { action: 'mood', text: '---' }, { action: 'volume', percent: 'x' }]) {
      const outcome = await ctl.run(command);
      expect(outcome).toEqual({ ok: false, message: 'Only the music player’s own controls can be sent.' });
    }
    expect(host.calls).toEqual([]);
  });

  it('runs nothing before a player is found', async () => {
    const host = fakeMusicHost();
    expect(await new MusicCtl(host).run({ action: 'status' })).toEqual({ ok: true, state: null });
    expect(host.calls).toEqual([]);
  });

  it('maps the envelope: stopped, nothing playing, errors with their message', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.answer = () => STOPPED;
    expect(await ctl.run({ action: 'stop' })).toEqual({ ok: true, state: null });
    host.answer = () => '{"ok": false, "error": {"code": "nothing_playing", "message": "nothing is playing"}}';
    expect(await ctl.run({ action: 'toggle' })).toEqual({ ok: true, state: null });
    host.answer = () => ({ code: 1, stdout: '{"ok": false, "error": {"code": "unavailable", "message": "mood interpretation is unavailable"}}', stderr: '', truncated: false });
    expect(await ctl.run({ action: 'mood', text: 'rain' })).toEqual({ ok: false, message: 'mood interpretation is unavailable' });
    host.answer = () => '{"ok": false, "error": {"code": "invalid_request", "message": "volume must be a whole number from 0 to 100"}}';
    expect(await ctl.run({ action: 'volume', percent: 5 })).toEqual({ ok: false, message: 'volume must be a whole number from 0 to 100' });
  });

  it('falls back to the last stderr line, then to the desktop’s words, when the output is no envelope', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.answer = () => ({ code: 1, stdout: 'not json', stderr: 'boom\n\n', truncated: false });
    expect(await ctl.run({ action: 'status' })).toEqual({ ok: false, message: 'boom' });
    host.answer = () => ({ code: 0, stdout: '', stderr: '', truncated: false });
    expect(await ctl.run({ action: 'status' })).toEqual({ ok: false, message: 'gentle-stream didn’t answer' });
    host.answer = () => ({ code: 1, stdout: '', stderr: '', truncated: false });
    expect(await ctl.run({ action: 'status' })).toEqual({ ok: false, message: 'gentle-stream failed' });
  });

  it('reports a relay failure with its message, and whether it timed out', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.answer = () => new RelayRequestError('exec timed out after 15000 ms', 'timeout');
    expect(await ctl.run({ action: 'start' }, 120000)).toEqual({ ok: false, message: 'exec timed out after 15000 ms', timeout: true });
    expect(host.calls.at(-1)).toMatchObject({ argv: [PLAYER, 'ctl', 'start', '--json'], timeoutMs: 120000 });
    host.answer = () => new RelayRequestError('not connected', 'not-connected');
    expect(await ctl.run({ action: 'status' })).toEqual({ ok: false, message: 'not connected' });
  });

  it('sends an adversarial mood with no leading dash and at most MOOD_MAX code points', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.calls.length = 0;
    for (const [text, sent] of [
      ['\u00a0--help', 'help'],
      ['  - --version', 'version'],
      ['x'.repeat(10000), 'x'.repeat(MOOD_MAX)],
    ] as const) {
      await ctl.run({ action: 'mood', text });
      const argv = host.calls.at(-1)!.argv;
      expect(argv[5]).toBe(sent);
      expect(argv[5].startsWith('-')).toBe(false);
      expect(Array.from(argv[5]).length).toBeLessThanOrEqual(MOOD_MAX);
    }
    expect(host.calls).toHaveLength(3);
  });

  it('sends volume Infinity as 100, and nothing for NaN', async () => {
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.calls.length = 0;
    await ctl.run({ action: 'volume', percent: Infinity });
    expect(host.calls.map((c) => c.argv)).toEqual([[PLAYER, 'ctl', 'volume', '100', '--json']]);
    expect(await ctl.run({ action: 'volume', percent: Number.NaN })).toEqual({ ok: false, message: 'Only the music player’s own controls can be sent.' });
    expect(host.calls).toHaveLength(1);
  });

  it('waits a finite, positive time of at most SLOW_TIMEOUT_MS, else the default', async () => {
    expect(SLOW_TIMEOUT_MS).toBe(120000);
    const host = fakeMusicHost();
    const ctl = new MusicCtl(host);
    await ctl.detect();
    host.calls.length = 0;
    const sent = async (timeout: unknown) => {
      await ctl.run({ action: 'status' }, timeout as number);
      return host.calls.at(-1)!.timeoutMs;
    };
    expect(await sent(undefined)).toBe(CONTROL_TIMEOUT_MS);
    expect(await sent(5000)).toBe(5000);
    expect(await sent(120000)).toBe(120000);
    expect(await sent(120001)).toBe(120000);
    expect(await sent(1e12)).toBe(120000);
    for (const bad of [0, -1, Number.NaN, Infinity, -Infinity, '5000', null]) expect(await sent(bad)).toBe(CONTROL_TIMEOUT_MS);
  });

});
