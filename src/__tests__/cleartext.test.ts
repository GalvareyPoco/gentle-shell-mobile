/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the app config and its plugin are plain Node files */
const app = require('../../app.json') as { expo: { ios: { infoPlist: Record<string, unknown> }; android: Record<string, unknown>; plugins: unknown[] } };
const { allowCleartext } = require('../../plugins/withCleartextPages') as { allowCleartext(manifest: Manifest): Manifest };
/* eslint-enable @typescript-eslint/no-require-imports */

interface Manifest {
  manifest: { $: Record<string, string>; application?: { $?: Record<string, string> }[] };
}

describe('iOS', () => {
  it('allows arbitrary loads in web content only, and nothing else of App Transport Security', () => {
    expect(app.expo.ios.infoPlist.NSAppTransportSecurity).toEqual({ NSAllowsArbitraryLoadsInWebContent: true });
  });
});

describe('Android', () => {
  it('turns cleartext on through the local plugin, not a key of its own in app.json', () => {
    expect(app.expo.plugins).toContain('./plugins/withCleartextPages');
    expect(app.expo.android.usesCleartextTraffic).toBeUndefined();
  });

  it('sets exactly android:usesCleartextTraffic="true" on the application, keeping its other attributes', () => {
    const manifest: Manifest = { manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false' } }] } };
    const out = allowCleartext(manifest);
    expect(out.manifest.application![0].$).toEqual({ 'android:name': '.MainApplication', 'android:allowBackup': 'false', 'android:usesCleartextTraffic': 'true' });
    expect(out.manifest.$).toEqual({});
  });

  it('creates the application when the manifest has none, and runs twice to the same manifest', () => {
    const once = allowCleartext({ manifest: { $: {} } });
    expect(once.manifest.application).toEqual([{ $: { 'android:usesCleartextTraffic': 'true' } }]);
    const text = JSON.stringify(once);
    expect(JSON.stringify(allowCleartext(JSON.parse(text) as Manifest))).toBe(text);
  });
});
