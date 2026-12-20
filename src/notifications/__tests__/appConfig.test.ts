/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the app config and its plugin are plain Node files */
const app = require('../../../app.json') as { expo: { plugins: unknown[]; android: { blockedPermissions: string[] } } };
const { removeRemotePush, REMOVED } = require('../../../plugins/withoutRemotePush') as {
  removeRemotePush(manifest: Manifest): Manifest;
  REMOVED: { receiver: string[]; service: string[] };
};
/* eslint-enable @typescript-eslint/no-require-imports */

interface Entry {
  $: Record<string, string>;
}

/** The dictation texts (iOS NSMicrophoneUsageDescription, NSSpeechRecognitionUsageDescription). */
const MICROPHONE = 'Gentle Shell uses the microphone only while you dictate a message.';
const SPEECH = 'Gentle Shell turns your speech into text only while you dictate a message.';

/** Every permission the app blocks on Android, exactly. */
const BLOCKED = [
  'android.permission.READ_MEDIA_IMAGES',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'com.google.android.c2dm.permission.RECEIVE',
  'android.permission.READ_APP_BADGE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  'com.anddoes.launcher.permission.UPDATE_COUNT',
  'com.htc.launcher.permission.READ_SETTINGS',
  'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.huawei.android.launcher.permission.CHANGE_BADGE',
  'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS',
  'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.oppo.launcher.permission.READ_SETTINGS',
  'com.oppo.launcher.permission.WRITE_SETTINGS',
  'com.sec.android.provider.badge.permission.READ',
  'com.sec.android.provider.badge.permission.WRITE',
  'com.sonyericsson.home.permission.BROADCAST_BADGE',
  'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'me.everything.badger.permission.BADGE_COUNT_READ',
  'me.everything.badger.permission.BADGE_COUNT_WRITE',
];
interface Manifest {
  manifest: { $: Record<string, string>; application?: { $?: Record<string, string>; receiver?: Entry[]; service?: Entry[] }[] };
}

describe('app.json', () => {
  it('adds expo-notifications with remote notifications off, and the plugin that strips remote push', () => {
    expect(app.expo.plugins).toContainEqual(['expo-notifications', { enableRemoteNotifications: false, icon: './assets/notification-icon.png', color: '#F095C8' }]);
    expect(app.expo.plugins).toContain('./plugins/withoutRemotePush');
  });

  it('lists the Live Activity plugin, inert unless the build sets GENTLE_LIVE_ACTIVITY=1', () => {
    expect(app.expo.plugins).toContain('./plugins/withLiveActivity');
  });

  // Dictation lifts the microphone block, and only it: every other permission stays blocked.
  it('blocks exactly these permissions on Android: the boot receiver’s, C2DM’s and the ones blocked before, but no longer the microphone', () => {
    expect(app.expo.android.blockedPermissions).toEqual(BLOCKED);
    expect(app.expo.android.blockedPermissions).not.toContain('android.permission.RECORD_AUDIO');
  });

  it('configures dictation (expo-speech-recognition) with the app’s own microphone and speech texts', () => {
    expect(app.expo.plugins).toContainEqual(['expo-speech-recognition', { microphonePermission: MICROPHONE, speechRecognitionPermission: SPEECH }]);
  });

  it('keeps the camera without the microphone (QR scanning only)', () => {
    expect(app.expo.plugins).toContainEqual([
      'expo-camera',
      { cameraPermission: 'Gentle Shell uses the camera only to scan the QR code of a machine you add.', microphonePermission: false, recordAudioAndroid: false, barcodeScannerEnabled: true },
    ]);
  });

  it('lists expo-image-picker before expo-camera, so its microphone text is set after the camera’s plugin deletes it', () => {
    const at = (name: string) => app.expo.plugins.findIndex((p) => Array.isArray(p) && p[0] === name);
    expect(at('expo-image-picker')).toBeGreaterThanOrEqual(0);
    expect(at('expo-image-picker')).toBeLessThan(at('expo-camera'));
  });
});

describe('app.json on iOS', () => {
  const appIos = require('../../../app.json') as {
    expo: { ios: { entitlements?: Record<string, unknown>; infoPlist?: Record<string, unknown> }; plugins: unknown[] };
  };

  it('sets no remote-push entitlement or background mode of its own', () => {
    expect(appIos.expo.ios.entitlements?.['aps-environment']).toBeUndefined();
    expect(appIos.expo.ios.infoPlist?.UIBackgroundModes).toBeUndefined();
    const notifications = appIos.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-notifications') as [string, Record<string, unknown>];
    expect(notifications[1]).toMatchObject({ enableRemoteNotifications: false });
  });

  it('gives expo-image-picker the app’s own photo library text, and the dictation microphone text (its `false` would block RECORD_AUDIO)', () => {
    expect(appIos.expo.plugins).toContainEqual([
      'expo-image-picker',
      { photosPermission: 'Gentle Shell opens your photos only when you pick images to attach to a message.', microphonePermission: MICROPHONE },
    ]);
  });

  it('overrides neither the local network text nor the Bonjour services (the dev launcher strips its own from Release)', () => {
    expect(appIos.expo.ios.infoPlist?.NSLocalNetworkUsageDescription).toBeUndefined();
    expect(appIos.expo.ios.infoPlist?.NSBonjourServices).toBeUndefined();
  });
});

describe('the iOS config after every plugin (prebuild, introspected)', () => {
  // What `expo prebuild --platform ios` writes, read without writing it.
  const node = require as unknown as { (id: string): unknown; resolve(id: string, options?: { paths: string[] }): string };
  const root = node.resolve('../../../app.json').replace(/[\\/]app\.json$/, '');
  async function introspect() {
    const expoPkg = node.resolve('expo/package.json', { paths: [root] });
    const { getPrebuildConfigAsync } = node(node.resolve('@expo/prebuild-config', { paths: [expoPkg] })) as {
      getPrebuildConfigAsync(root: string, options: { platforms: string[] }): Promise<{ exp: object }>;
    };
    const { compileModsAsync } = node(node.resolve('@expo/config-plugins', { paths: [expoPkg] })) as {
      compileModsAsync(config: object, options: object): Promise<{ _internal: { modResults: { ios: { entitlements: Record<string, unknown>; infoPlist: Record<string, unknown> } } } }>;
    };
    // Prebuild's advice (expo-system-ui for ios.backgroundColor) is not under test.
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { exp } = await getPrebuildConfigAsync(root, { platforms: ['ios'] });
      const out = await compileModsAsync(exp, { projectRoot: root, platforms: ['ios'], introspect: true, assertMissingModProviders: false });
      return out._internal.modResults.ios;
    } finally {
      warn.mockRestore();
    }
  }

  it('has no aps-environment, no remote-notification mode, and the app’s own camera and photo texts', async () => {
    const ios = await introspect();
    expect(ios.entitlements['aps-environment']).toBeUndefined();
    expect(ios.infoPlist.UIBackgroundModes ?? []).not.toContain('remote-notification');
    expect(ios.infoPlist.NSPhotoLibraryUsageDescription).toBe('Gentle Shell opens your photos only when you pick images to attach to a message.');
    expect(ios.infoPlist.NSCameraUsageDescription).toBe('Gentle Shell uses the camera only to scan the QR code of a machine you add.');
    expect(ios.infoPlist.NSMicrophoneUsageDescription).toBe(MICROPHONE);
    expect(ios.infoPlist.NSSpeechRecognitionUsageDescription).toBe(SPEECH);
    // expo-dev-launcher's Release phase deletes the description only when it is its own text.
    expect(ios.infoPlist.NSLocalNetworkUsageDescription).toMatch(/^Expo Dev Launcher /);
    expect(ios.infoPlist.NSBonjourServices).toEqual(['_expo._tcp']);
  }, 30_000);

  it('on Android, the app asks for exactly INTERNET, VIBRATE, CAMERA and RECORD_AUDIO, and removes every blocked one', async () => {
    const expoPkg = node.resolve('expo/package.json', { paths: [root] });
    const { getPrebuildConfigAsync } = node(node.resolve('@expo/prebuild-config', { paths: [expoPkg] })) as {
      getPrebuildConfigAsync(root: string, options: { platforms: string[] }): Promise<{ exp: object }>;
    };
    const { compileModsAsync } = node(node.resolve('@expo/config-plugins', { paths: [expoPkg] })) as {
      compileModsAsync(config: object, options: object): Promise<{ _internal: { modResults: { android: { manifest: { manifest: { 'uses-permission': Entry[] } } } } } }>;
    };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { exp } = await getPrebuildConfigAsync(root, { platforms: ['android'] });
      const out = await compileModsAsync(exp, { projectRoot: root, platforms: ['android'], introspect: true, assertMissingModProviders: false });
      const uses = out._internal.modResults.android.manifest.manifest['uses-permission'];
      const asked = uses.filter((u) => u.$['tools:node'] !== 'remove').map((u) => u.$['android:name']);
      const removed = uses.filter((u) => u.$['tools:node'] === 'remove').map((u) => u.$['android:name']);
      expect([...asked].sort()).toEqual(['android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.RECORD_AUDIO', 'android.permission.VIBRATE']);
      expect([...removed].sort()).toEqual([...BLOCKED].sort());
    } finally {
      warn.mockRestore();
    }
  }, 30_000);
});

describe('withoutRemotePush', () => {
  it('names Firebase Messaging’s receiver and both messaging services', () => {
    expect(REMOVED).toEqual({
      receiver: ['com.google.firebase.iid.FirebaseInstanceIdReceiver'],
      service: ['com.google.firebase.messaging.FirebaseMessagingService', 'expo.modules.notifications.service.ExpoFirebaseMessagingService'],
    });
  });

  it('marks each for removal (tools:node="remove") in the app’s manifest, with the tools namespace', () => {
    const manifest: Manifest = {
      manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, application: [{ $: { 'android:name': '.MainApplication' }, service: [{ $: { 'android:name': 'keep.Me' } }] }] },
    };
    const out = removeRemotePush(manifest);
    expect(out.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    const app0 = out.manifest.application![0];
    expect(app0.receiver).toEqual([{ $: { 'android:name': 'com.google.firebase.iid.FirebaseInstanceIdReceiver', 'tools:node': 'remove' } }]);
    expect(app0.service).toEqual([
      { $: { 'android:name': 'keep.Me' } },
      { $: { 'android:name': 'com.google.firebase.messaging.FirebaseMessagingService', 'tools:node': 'remove' } },
      { $: { 'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService', 'tools:node': 'remove' } },
    ]);
  });

  it('runs twice to the same manifest', () => {
    const manifest: Manifest = { manifest: { $: {}, application: [{}] } };
    const once = JSON.stringify(removeRemotePush(manifest));
    expect(JSON.stringify(removeRemotePush(JSON.parse(once) as Manifest))).toBe(once);
  });
});

describe('permissions the notifications library brings and the app never uses', () => {
  // Seen in build w's merged manifest.
  const appJson = require('../../../app.json') as { expo: { android: { blockedPermissions: string[] } } };
  const blocked = new Set(appJson.expo.android.blockedPermissions);
  it.each([
    'android.permission.READ_APP_BADGE',
    'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
    'com.sec.android.provider.badge.permission.WRITE',
    'com.huawei.android.launcher.permission.CHANGE_BADGE',
    'me.everything.badger.permission.BADGE_COUNT_WRITE',
  ])('blocks %s', (name) => {
    expect(blocked.has(name)).toBe(true);
  });
});
