import app from '../../../app.json';
import { ANSWER_LIMIT, APK_LIMIT, APP_LATEST, apkName, fetchAppRelease, NOTES_LIMIT, releasePage } from '../appRelease';
import { fakeGithub, releaseAnswer } from '../../testing/updates/testReleases';

/* eslint-disable @typescript-eslint/no-require-imports -- plain files read only by this test */
const fs = require('fs') as { readFileSync(p: string, encoding: 'utf8'): string };
const path = require('path') as { resolve(...parts: string[]): string };
const { addAbiSplits } = require('../../../plugins/withAbiSplits') as { addAbiSplits(gradle: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const PHONE = ['arm64-v8a', 'armeabi-v7a'];
const read = (answer: Parameters<typeof fakeGithub>[0], abis: readonly string[] = PHONE) => fetchAppRelease(fakeGithub(answer).fetcher, abis);
const asset = (version: string, fields: Record<string, unknown> = {}) => ({ name: `gentle-shell-mobile-${version}-arm64-v8a.apk`, digest: `sha256:${'0f'.repeat(32)}`, size: 1000, ...fields });

describe('asking GitHub for the app’s latest release', () => {
  it('reads the version, the notes and this phone’s APK', async () => {
    const github = fakeGithub();
    await expect(fetchAppRelease(github.fetcher, PHONE)).resolves.toEqual({
      version: '0.1.6',
      notes: 'Faster lists.',
      notesCut: false,
      apk: { abi: 'arm64-v8a', name: 'gentle-shell-mobile-0.1.6-arm64-v8a.apk', sha256: 'a1'.repeat(32), size: 77723605 },
    });
    expect(APP_LATEST).toBe('https://api.github.com/repos/GalvareyPoco/gentle-shell-mobile/releases/latest');
    expect(github.asked.map(({ url }) => url)).toEqual([APP_LATEST]);
  });

  it('sends nothing but what it accepts: no cookies, no name, no version', async () => {
    const github = fakeGithub();
    await fetchAppRelease(github.fetcher, PHONE);
    const { signal, ...init } = github.asked[0].init;
    expect(signal).toBeDefined();
    expect(init).toEqual({ headers: { Accept: 'application/vnd.github+json' }, credentials: 'omit' });
  });

  it('takes the APK of the phone’s first architecture', async () => {
    await expect(read(releaseAnswer('0.1.6'), ['x86_64', 'arm64-v8a'])).resolves.toMatchObject({ apk: { name: 'gentle-shell-mobile-0.1.6-x86_64.apk', size: 79397370 } });
  });

  it.each([
    ['a draft', releaseAnswer('0.1.6', { draft: true })],
    ['a pre-release', releaseAnswer('0.1.6', { prerelease: true })],
    ['one that doesn’t say whether it is a draft', releaseAnswer('0.1.6', { draft: undefined })],
    ['a tag without its v', releaseAnswer('0.1.6', { tag_name: '0.1.6' })],
    ['a tag with another letter', releaseAnswer('0.1.6', { tag_name: 'x0.1.6' })],
    ['a tag that isn’t a stable version', releaseAnswer('0.1.6-rc.1')],
    ['a tag with a path in it', releaseAnswer('0.1.6/../../x')],
    ['a tag of endless digits', releaseAnswer(`0.1.${'9'.repeat(40)}`)],
    ['no assets', releaseAnswer('0.1.6', { assets: [] })],
    ['assets that aren’t a list', releaseAnswer('0.1.6', { assets: { length: 1 } })],
    ['another version’s APK', releaseAnswer('0.1.6', { assets: [asset('0.1.5')] })],
    ['an APK of another name', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { name: 'x-gentle-shell-mobile-0.1.6-arm64-v8a.apk' })] })],
    ['two APKs of the same name', releaseAnswer('0.1.6', { assets: [asset('0.1.6'), asset('0.1.6', { size: 2 })] })],
    ['no digest', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { digest: null })] })],
    ['a short digest', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { digest: 'sha256:0f0f' })] })],
    ['a digest that isn’t hexadecimal', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { digest: `sha256:${'zz'.repeat(32)}` })] })],
    ['a digest of another kind', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { digest: `sha512:${'0f'.repeat(32)}` })] })],
    ['a digest with a line after it', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { digest: `sha256:${'0f'.repeat(32)}\n` })] })],
    ['a size of nothing', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { size: 0 })] })],
    ['a size in words', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { size: '1000' })] })],
    ['a size past the limit', releaseAnswer('0.1.6', { assets: [asset('0.1.6', { size: APK_LIMIT + 1 })] })],
    ['notes that aren’t text', releaseAnswer('0.1.6', { body: ['x'] })],
    ['a list', '[]'],
    ['what isn’t JSON', '<html>'],
    ['no network', new Error('offline')],
  ])('refuses %s', async (_what, answer) => {
    await expect(read(answer)).resolves.toBeNull();
  });

  it('refuses a phone without an APK of its own', async () => {
    await expect(read(releaseAnswer('0.1.6'), ['armeabi-v7a'])).resolves.toBeNull();
  });

  it('is null when GitHub refuses', async () => {
    await expect(fetchAppRelease(async () => ({ ok: false, body: null }), PHONE)).resolves.toBeNull();
  });

  it('stops reading an answer past its limit', async () => {
    const github = fakeGithub(releaseAnswer('0.1.6', { filler: 'x'.repeat(4 * ANSWER_LIMIT) }));
    await expect(fetchAppRelease(github.fetcher, PHONE)).resolves.toBeNull();
    expect(github.chunks).toBe(Math.floor(ANSWER_LIMIT / 1021) + 1);
    expect(github.asked[0].init.signal?.aborted).toBe(true);
  });

  it('gives up on an answer that never ends', async () => {
    jest.useFakeTimers();
    try {
      const asked = fetchAppRelease((_url, { signal }) => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted')))), PHONE);
      await jest.advanceTimersByTimeAsync(5000);
      await expect(asked).resolves.toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps notes up to their limit, without hidden characters, and says they were cut', async () => {
    await expect(read(releaseAnswer('0.1.6', { body: 'a\u202eb\u0007\r\nc' }))).resolves.toMatchObject({ notes: 'ab\nc', notesCut: false });
    await expect(read(releaseAnswer('0.1.6', { body: null }))).resolves.toMatchObject({ notes: '', notesCut: false });
    const long = await read(releaseAnswer('0.1.6', { body: '🌹'.repeat(NOTES_LIMIT + 1) }));
    expect(long).toMatchObject({ notes: '🌹'.repeat(NOTES_LIMIT), notesCut: true });
  });
});

describe('the names a release has to have (docs/publishing.md)', () => {
  const guide = fs.readFileSync(path.resolve(__dirname, '../../../docs/publishing.md'), 'utf8');
  const built = /def gsmRelayAbis = (\[[^\]]+\])/.exec(addAbiSplits('android {\n}\n'))![1];

  it.each(JSON.parse(built) as string[])('publishes the %s APK under the name the app looks for', async (abi) => {
    const named = guide.split('`').find((name) => name === `gentle-shell-mobile-<version>-${abi}.apk`);
    expect(named?.replace('<version>', app.expo.version)).toBe(apkName(app.expo.version, abi));
    await expect(read(releaseAnswer('0.1.6'), [abi])).resolves.toMatchObject({ apk: { name: apkName('0.1.6', abi) } });
  });

  it('opens the page of the tag it publishes', () => {
    expect(guide).toContain('`v<version>`');
    expect(releasePage('0.1.6')).toBe('https://github.com/GalvareyPoco/gentle-shell-mobile/releases/tag/v0.1.6');
  });
});
