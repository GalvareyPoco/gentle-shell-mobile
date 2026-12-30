import { MemoryStorage } from '../../machines/store';
import { APP_UPDATE_KEY, CHECK_EVERY_MS } from '../appUpdates';
import { fakeGithub, fakeUpdates, RELEASE_BUILD, releaseAnswer } from '../../testing/updates/testReleases';

const settle = async () => {
  for (let i = 0; i < 400; i++) await Promise.resolve();
};

async function started(options: Parameters<typeof fakeUpdates>[0] = {}) {
  const env = fakeUpdates(options);
  await env.updates.start();
  const front = async () => {
    env.foreground(false);
    env.foreground(true);
    await settle();
  };
  const again = async (more: Parameters<typeof fakeUpdates>[0] = {}) => {
    env.updates.stop();
    return started({ storage: env.storage, github: env.github, clock: env.clock, ...more });
  };
  return { ...env, front, again, checks: () => env.github.asked.length, offered: () => env.updates.view().offer?.version ?? null };
}

describe('when the app checks by itself', () => {
  it('checks at start and offers a newer version', async () => {
    const env = await started();
    expect(env.checks()).toBe(1);
    expect(env.offered()).toBe('0.1.6');
    expect(env.updates.view()).toMatchObject({ checking: false, outcome: null, skipping: false });
  });

  it('checks again on coming back to the front, once a day', async () => {
    const env = await started();
    await env.front();
    env.clock.now += CHECK_EVERY_MS - 1;
    await env.front();
    expect(env.checks()).toBe(1);
    env.clock.now += 1;
    await env.front();
    expect(env.checks()).toBe(2);
  });

  it('keeps the day’s limit, and what it found, over a restart', async () => {
    const env = await started();
    const next = await env.again();
    expect(next.checks()).toBe(1);
    expect(next.offered()).toBe('0.1.6');
    env.clock.now += CHECK_EVERY_MS;
    expect((await next.again()).checks()).toBe(2);
  });

  it('checks when the clock was ahead at the last check, instead of waiting for that day', async () => {
    const env = await started({ clock: { now: Date.UTC(2040, 0, 1) } });
    env.clock.now = Date.UTC(2026, 11, 28);
    await env.front();
    expect(env.checks()).toBe(2);
    await env.front();
    expect(env.checks()).toBe(2);
  });

  it('a failed check is silent and doesn’t use up the day', async () => {
    const env = await started({ github: fakeGithub(new Error('offline')) });
    expect(env.updates.view()).toMatchObject({ outcome: null, offer: null, checking: false });
    env.github.answer = releaseAnswer('0.1.6');
    await env.front();
    expect(env.checks()).toBe(2);
    expect(env.offered()).toBe('0.1.6');
  });

  it('a failed check keeps what an earlier one found', async () => {
    const env = await started();
    env.clock.now += CHECK_EVERY_MS;
    env.github.answer = new Error('offline');
    await env.front();
    expect(env.checks()).toBe(2);
    expect(env.offered()).toBe('0.1.6');
  });

  it('never runs two checks at once, and tells the one who tapped if the one under way fails', async () => {
    const github = fakeGithub();
    github.hold = true;
    const env = fakeUpdates({ github });
    const start = env.updates.start();
    await settle();
    expect(env.updates.view().checking).toBe(true);
    env.foreground(true);
    const tapped = env.updates.check();
    await settle();
    expect(github.asked).toHaveLength(1);
    github.answer = new Error('offline');
    github.release();
    await Promise.all([start, tapped]);
    expect(env.updates.view()).toMatchObject({ checking: false, outcome: 'failed' });
  });

  it('stops listening once stopped', async () => {
    const env = await started();
    env.updates.stop();
    env.clock.now += CHECK_EVERY_MS;
    await env.front();
    expect(env.checks()).toBe(1);
  });

  it.each([
    ['a debug build', { ...RELEASE_BUILD, release: false }],
    ['iOS or the demo', null],
  ])('never checks on %s, not even on a tap', async (_what, build) => {
    const release = await started();
    await release.updates.check();
    expect(release.checks()).toBe(2);
    const env = await started({ build, storage: release.storage });
    await env.front();
    await env.updates.check();
    expect(env.checks()).toBe(0);
    expect(env.updates.view()).toMatchObject({ release: null, offer: null });
  });
});

describe('the switch', () => {
  it('turns the automatic check off, kept over a restart; the button still works', async () => {
    const env = await started({ github: fakeGithub(new Error('offline')) });
    await env.updates.setAutomatic(false);
    env.github.answer = releaseAnswer('0.1.6');
    await env.front();
    const next = await env.again();
    expect(next.checks()).toBe(1);
    expect(next.updates.view().automatic).toBe(false);
    await next.updates.check();
    expect(next.checks()).toBe(2);
    expect(next.updates.view()).toMatchObject({ offer: null, release: { version: '0.1.6' } });
  });

  it('off, nothing is offered of what was already found', async () => {
    const env = await started();
    await env.updates.setAutomatic(false);
    expect(env.offered()).toBeNull();
    await env.updates.setAutomatic(true);
    expect(env.offered()).toBe('0.1.6');
  });
});

describe('Check for updates', () => {
  it('asks whatever the day’s limit says, and uses the day', async () => {
    const env = await started();
    await env.updates.check();
    expect(env.checks()).toBe(2);
    env.clock.now += CHECK_EVERY_MS - 1;
    await env.front();
    expect(env.checks()).toBe(2);
  });

  it('says when there is none newer, and when it failed', async () => {
    const env = await started({ github: fakeGithub(releaseAnswer('0.1.5')) });
    expect(env.updates.view()).toMatchObject({ outcome: null, release: null });
    await env.updates.check();
    expect(env.updates.view()).toMatchObject({ outcome: 'latest', release: null });
    env.github.answer = '{}';
    await env.updates.check();
    expect(env.updates.view()).toMatchObject({ outcome: 'failed', release: null });
  });

  it('shows what it found there, without the notice on top until the next day', async () => {
    const env = await started({ github: fakeGithub(releaseAnswer('0.1.5')) });
    env.github.answer = releaseAnswer('0.1.6');
    await env.updates.check();
    expect(env.updates.view()).toMatchObject({ outcome: null, offer: null, release: { version: '0.1.6' } });
    env.clock.now += CHECK_EVERY_MS;
    await env.front();
    expect(env.offered()).toBe('0.1.6');
  });
});

describe('which version is offered', () => {
  it.each([
    ['0.1.5', null],
    ['0.1.4', null],
    ['0.1.10', '0.1.10'],
    ['0.2.0', '0.2.0'],
  ])('%s over 0.1.5: %s', async (version, offered) => {
    const newer = await started({ github: fakeGithub(releaseAnswer(version)) });
    expect(newer.checks()).toBe(1);
    expect(newer.offered()).toBe(offered);
  });

  it('is gone once that version is the installed one', async () => {
    const env = await started();
    const next = await env.again({ build: { ...RELEASE_BUILD, version: '0.1.6' } });
    expect(next.checks()).toBe(1);
    expect(next.updates.view()).toMatchObject({ offer: null, release: null });
  });

  it('doesn’t offer a skipped version again, but does a newer one', async () => {
    const env = await started();
    await env.updates.skip('0.1.6');
    expect(env.updates.view()).toMatchObject({ offer: null, skipping: true });
    env.clock.now += CHECK_EVERY_MS;
    const next = await env.again();
    expect(next.checks()).toBe(2);
    expect(next.offered()).toBeNull();
    env.github.answer = releaseAnswer('0.1.7');
    env.clock.now += CHECK_EVERY_MS;
    await next.front();
    expect(next.offered()).toBe('0.1.7');
    expect(next.updates.view().skipping).toBe(false);
  });

  it('shows a skipped version again to the one who asks, as the desktop, but not in the notice', async () => {
    const env = await started();
    await env.updates.skip('0.1.6');
    await env.updates.check();
    expect(env.updates.view()).toMatchObject({ skipping: false, offer: null, release: { version: '0.1.6' } });
    await env.updates.skip('0.1.6');
    expect(env.updates.view().skipping).toBe(true);
  });

  it('Later puts it off until the next day’s check, over a restart too', async () => {
    const env = await started();
    await env.updates.later('0.1.6');
    expect(env.updates.view()).toMatchObject({ offer: null, skipping: false, release: { version: '0.1.6' } });
    const next = await env.again();
    expect(next.offered()).toBeNull();
    env.clock.now += CHECK_EVERY_MS;
    await next.front();
    expect(next.offered()).toBe('0.1.6');
  });

  it('Later said while a check is under way holds', async () => {
    const env = await started();
    env.clock.now += CHECK_EVERY_MS;
    env.github.hold = true;
    env.foreground(true);
    await settle();
    await env.updates.later('0.1.6');
    env.github.release();
    await settle();
    expect(env.checks()).toBe(2);
    expect(env.offered()).toBeNull();
  });
});

describe('what is kept on the phone', () => {
  it('says a skip that couldn’t be kept, and goes on offering it', async () => {
    const storage = new MemoryStorage();
    const env = await started({ storage });
    storage.setItem = async () => {
      throw new Error('disk full');
    };
    await env.updates.skip('0.1.6');
    expect(env.updates.view()).toMatchObject({ skipError: 'Could not remember the skip: disk full', skipping: false });
    expect(env.offered()).toBe('0.1.6');
  });

  it.each([
    ['broken', '{nope'],
    ['of another shape', '[]'],
    ['with a release that isn’t one', JSON.stringify({ checkedAt: 'x', automatic: 'no', skipped: 3, release: { version: '9.9.9', apk: { name: 'evil.apk' } } })],
  ])('reads a store %s as nothing kept', async (_what, raw) => {
    const storage = new MemoryStorage();
    await storage.setItem(APP_UPDATE_KEY, raw);
    const env = await started({ storage, github: fakeGithub(new Error('offline')) });
    expect(env.checks()).toBe(1);
    expect(env.updates.view()).toMatchObject({ automatic: true, release: null, offer: null });
  });

  it('doesn’t check by itself while it can’t read whether it may', async () => {
    const storage = new MemoryStorage();
    const { getItem } = storage;
    storage.getItem = async () => {
      throw new Error('locked');
    };
    const env = await started({ storage });
    expect(env.checks()).toBe(0);
    storage.getItem = getItem;
    await env.front();
    expect(env.checks()).toBe(1);
  });
});
