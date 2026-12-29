import type { AppRelease } from '../appRelease';
import { RESUME_MS } from '../installer';
import { fakeInstaller, RELEASE } from '../../testing/updates/testInstaller';

const ORDER = 'arm64-v8a 77723605 a1a1';
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
const later = (version: string): AppRelease => ({ ...RELEASE, version });

type Env = ReturnType<typeof fakeInstaller>;
const step = ({ installer }: Env) => installer.stepOf(RELEASE);

async function ready(options: Parameters<typeof fakeInstaller>[0] = {}) {
  const env = fakeInstaller(options);
  void env.installer.download(RELEASE);
  await settle();
  env.native.end('done');
  await settle();
  env.native.calls = [];
  return env;
}
async function opened() {
  const env = await ready();
  void env.installer.install(RELEASE);
  await settle();
  return env;
}

describe('downloading', () => {
  it('says its progress, that it checks, and that it is ready', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    expect(step(env)).toEqual({ kind: 'downloading', done: 0 });
    await settle();
    expect(env.native.calls).toEqual([`download 0.1.6 ${ORDER}`]);
    env.native.progress(1000);
    expect(step(env)).toEqual({ kind: 'downloading', done: 1000 });
    env.native.progress(RELEASE.apk.size);
    expect(step(env)).toEqual({ kind: 'checking' });
    env.native.end('done');
    await settle();
    expect(step(env)).toEqual({ kind: 'ready', why: null });
    expect(env.native.listening).toBe(0);
    expect(env.native.calls).toHaveLength(1);
  });

  it('two taps download once', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    void env.installer.download(RELEASE);
    await settle();
    void env.installer.download(RELEASE);
    await settle();
    expect(env.native.calls).toEqual([`download 0.1.6 ${ORDER}`]);
  });

  it('Cancel ends it at once, and Download begins again', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    void env.installer.cancel();
    expect(step(env)).toEqual({ kind: 'none' });
    env.native.progress(1000);
    expect(step(env)).toEqual({ kind: 'none' });
    void env.installer.download(RELEASE);
    await settle();
    expect(env.native.calls).toEqual([`download 0.1.6 ${ORDER}`, 'cancel', `download 0.1.6 ${ORDER}`]);
    expect(step(env)).toEqual({ kind: 'downloading', done: 0 });
  });

  it('a file that came whole as it was cancelled is deleted', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    env.native.cancel = async () => env.native.end('done');
    await env.installer.cancel();
    await settle();
    expect(step(env)).toEqual({ kind: 'none' });
    expect(env.native.calls.at(-1)).toBe('clean');
  });

  it.each(['network', 'host', 'size', 'digest', 'space', 'storage', 'package', 'version', 'certificate', 'debuggable', 'unreadable'] as const)('says %s, and Download begins again', async (reason) => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    env.native.end(reason);
    await settle();
    expect(step(env)).toEqual({ kind: 'failed', reason, kept: false });
    void env.installer.install(RELEASE);
    await settle();
    expect(env.native.calls).toHaveLength(1);
    void env.installer.download(RELEASE);
    await settle();
    expect(env.native.calls).toHaveLength(2);
  });

  it('says that it failed when the phone answers something else, or breaks', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    env.native.end('release');
    await settle();
    expect(step(env)).toEqual({ kind: 'failed', reason: 'failed', kept: false });
    env.native.download = async () => {
      throw new Error('broken');
    };
    await env.installer.download(RELEASE);
    expect(step(env)).toEqual({ kind: 'failed', reason: 'failed', kept: false });
  });

  it('a newer version takes the place of the one under way', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    expect(env.installer.stepOf(later('0.1.7'))).toEqual({ kind: 'none' });
    void env.installer.download(later('0.1.7'));
    await settle();
    expect(env.native.calls).toEqual([`download 0.1.6 ${ORDER}`, 'cancel', `download 0.1.7 ${ORDER}`]);
    expect(step(env)).toEqual({ kind: 'none' });
    expect(env.installer.stepOf(later('0.1.7'))).toEqual({ kind: 'downloading', done: 0 });
  });
});

describe('what an earlier run left', () => {
  it('is deleted once at start, before any download', async () => {
    const env = fakeInstaller();
    env.native.kept = true;
    void env.installer.begin(RELEASE);
    void env.installer.download(RELEASE);
    await settle();
    void env.installer.begin(RELEASE);
    await settle();
    expect(env.native.calls).toEqual(['clean', `download 0.1.6 ${ORDER}`]);
    expect(step(env)).toEqual({ kind: 'downloading', done: 0 });
  });

  const killedInSettings = async () => {
    const env = await ready();
    env.native.allowed = false;
    await env.installer.install(RELEASE);
    await env.installer.allow(RELEASE);
    return env;
  };

  it('stays when Android closed the app while the person gave the permission, and waits for a tap', async () => {
    const { storage, clock } = await killedInSettings();
    const next = fakeInstaller({ storage, clock });
    next.native.kept = true;
    await next.installer.begin(RELEASE);
    expect(next.native.calls).toEqual([`clean 0.1.6 ${ORDER}`]);
    expect(step(next)).toEqual({ kind: 'ready', why: null });
    const third = fakeInstaller({ storage, clock });
    await third.installer.begin(RELEASE);
    expect(third.native.calls).toEqual(['clean']);
  });

  it.each([
    ['later', RELEASE, RESUME_MS + 1],
    ['with the clock behind', RELEASE, -1],
    ['of another version', later('0.1.7'), 0],
    ['without a release', null, 0],
  ])('is deleted %s', async (_what, release, passed) => {
    const { storage, clock } = await killedInSettings();
    clock.now += passed;
    const next = fakeInstaller({ storage, clock });
    next.native.kept = true;
    await next.installer.begin(release);
    expect(next.native.calls).toEqual(['clean']);
    expect(step(next)).toEqual({ kind: 'none' });
  });
});

describe('installing', () => {
  it('checks the file again, keeps the chats’ work, and only then opens Android’s confirmation', async () => {
    const env = await opened();
    expect(env.native.calls).toEqual(['prepare 0.1.6', 'save', 'confirm']);
    expect(step(env)).toEqual({ kind: 'opening' });
  });

  it('two taps open it once', async () => {
    const env = await ready();
    void env.installer.install(RELEASE);
    expect(step(env)).toEqual({ kind: 'checking' });
    void env.installer.install(RELEASE);
    await settle();
    void env.installer.install(RELEASE);
    await settle();
    expect(env.native.calls).toEqual(['prepare 0.1.6', 'save', 'confirm']);
  });

  it('nothing opens without a tap', async () => {
    const env = await ready();
    env.foreground(true);
    await settle();
    expect(env.native.calls).toEqual([]);
  });

  it.each(['dictating', 'sending'] as const)('waits while the person is %s, and says so', async (why) => {
    const env = await ready();
    env.work[why] = true;
    await env.installer.install(RELEASE);
    expect(env.native.calls).toEqual([]);
    expect(step(env)).toEqual({ kind: 'ready', why });
    env.work[why] = false;
    const prepare = env.native.prepare;
    env.native.prepare = async (version) => {
      env.work[why] = true;
      return prepare(version);
    };
    await env.installer.install(RELEASE);
    expect(env.native.calls).toEqual(['prepare 0.1.6', 'save']);
    expect(step(env)).toEqual({ kind: 'ready', why });
  });

  it('cancelled in Android’s dialog, the download stays to try again', async () => {
    const env = await opened();
    env.native.answer('cancelled');
    await settle();
    expect(step(env)).toEqual({ kind: 'ready', why: 'cancelled' });
    void env.installer.install(RELEASE);
    await settle();
    expect(step(env)).toEqual({ kind: 'opening' });
  });

  it('waits for the phone’s answer, that always comes, whatever the app does meanwhile', async () => {
    const env = await opened();
    env.foreground(false);
    env.foreground(true);
    await settle();
    expect(step(env)).toEqual({ kind: 'opening' });
    env.native.answer('cancelled');
    await settle();
    expect(step(env)).toEqual({ kind: 'ready', why: 'cancelled' });
  });

  it('drafts that can’t be saved stop it before Android’s dialog; the file stays and Retry goes on', async () => {
    const env = await ready();
    env.work.saves = false;
    await env.installer.install(RELEASE);
    expect(env.native.calls).toEqual(['prepare 0.1.6', 'save']);
    expect(step(env)).toEqual({ kind: 'failed', reason: 'unsaved', kept: true });
    env.work.saves = true;
    await env.installer.install(RELEASE);
    expect(env.native.calls.slice(2)).toEqual(['prepare 0.1.6', 'save', 'confirm']);
  });

  it.each(['digest', 'package', 'version', 'certificate', 'debuggable', 'unreadable', 'missing'] as const)('refused by the last check for %s, nothing opens and it has to be downloaded again', async (reason) => {
    const env = await ready();
    env.native.prepared = reason;
    await env.installer.install(RELEASE);
    expect(env.native.calls).toEqual(['prepare 0.1.6']);
    expect(step(env)).toEqual({ kind: 'failed', reason, kept: false });
  });

  it.each(['conflict', 'incompatible', 'invalid'] as const)('refused by Android for %s, the file is deleted', async (reason) => {
    const env = await opened();
    env.native.answer(reason);
    await settle();
    expect(step(env)).toEqual({ kind: 'failed', reason, kept: false });
    expect(env.native.calls.at(-1)).toBe('clean');
  });

  it.each(['space', 'blocked', 'failed'] as const)('after %s the file stays, and Retry installs it', async (reason) => {
    const env = await opened();
    env.native.answer(reason);
    await settle();
    expect(step(env)).toEqual({ kind: 'failed', reason, kept: true });
    env.native.calls = [];
    void env.installer.install(RELEASE);
    await settle();
    expect(env.native.calls).toEqual(['prepare 0.1.6', 'save', 'confirm']);
  });
});

describe('Android’s permission to install', () => {
  const asked = async () => {
    const env = await ready();
    env.native.allowed = false;
    await env.installer.install(RELEASE);
    return env;
  };

  it('is explained before its settings open', async () => {
    const env = await asked();
    expect(step(env)).toEqual({ kind: 'permission', refused: false });
    expect(env.native.calls).toEqual([]);
    void env.installer.allow(RELEASE);
    void env.installer.allow(RELEASE);
    await settle();
    expect(env.native.calls).toEqual(['askToAllow']);
  });

  it('given, it goes on when the person comes back', async () => {
    const env = await asked();
    await env.installer.allow(RELEASE);
    env.foreground(false);
    env.native.allowed = true;
    env.foreground(true);
    await settle();
    expect(env.native.calls).toEqual(['askToAllow', 'prepare 0.1.6', 'save', 'confirm']);
  });

  it('refused, it says so, opens nothing and can be asked again', async () => {
    const env = await asked();
    await env.installer.allow(RELEASE);
    env.foreground(false);
    env.foreground(true);
    await settle();
    expect(step(env)).toEqual({ kind: 'permission', refused: true });
    expect(env.native.calls).toEqual(['askToAllow']);
    env.native.allowed = true;
    env.foreground(true);
    await settle();
    expect(env.native.calls).toEqual(['askToAllow']);
    await env.installer.allow(RELEASE);
    expect(env.native.calls).toEqual(['askToAllow', 'askToAllow']);
  });

  it('says so when the phone has no such settings, or takes the permission back at the end', async () => {
    const env = await asked();
    env.native.opensSettings = false;
    await env.installer.allow(RELEASE);
    expect(step(env)).toEqual({ kind: 'permission', refused: true });
    const other = await opened();
    other.native.answer('permission');
    await settle();
    expect(step(other)).toEqual({ kind: 'permission', refused: false });
  });
});

it('discard cancels and deletes', async () => {
  const env = await ready();
  await env.installer.discard();
  expect(step(env)).toEqual({ kind: 'none' });
  expect(env.native.calls.at(-1)).toBe('clean');
});

describe('a release that another takes the place of', () => {
  it('ends its download and deletes what came', async () => {
    const env = fakeInstaller();
    void env.installer.download(RELEASE);
    await settle();
    await env.installer.keepOnly('0.1.6');
    expect(step(env)).toEqual({ kind: 'downloading', done: 0 });
    await env.installer.keepOnly('0.1.7');
    expect(step(env)).toEqual({ kind: 'none' });
    expect(env.native.calls).toEqual([`download 0.1.6 ${ORDER}`, 'cancel', 'clean']);
  });

  it('deletes a file that was ready, and does nothing when there is none', async () => {
    const env = await ready();
    await env.installer.keepOnly(null);
    expect(env.native.calls).toEqual(['clean']);
    await env.installer.keepOnly(null);
    expect(env.native.calls).toEqual(['clean']);
  });
});
