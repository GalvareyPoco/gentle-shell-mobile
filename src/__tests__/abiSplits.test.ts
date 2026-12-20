/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the app config and its plugin are plain Node files */
const app = require('../../app.json') as { expo: { plugins: unknown[] } };
const { addAbiSplits } = require('../../plugins/withAbiSplits') as { addAbiSplits(gradle: string): string };
const { addReleaseSigning } = require('../../plugins/withReleaseSigning') as { addReleaseSigning(gradle: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */

// The part of Expo SDK 58's android/app/build.gradle the plugin edits.
const TEMPLATE = `apply plugin: "com.android.application"

android {
    namespace 'com.gentlemobile.app'
    defaultConfig {
        applicationId 'com.gentlemobile.app'
        versionCode 2
    }
}
`;

describe('the per-ABI APK plugin', () => {
  it('is listed in app.json', () => {
    expect(app.expo.plugins).toContain('./plugins/withAbiSplits');
  });

  it('turns on one APK per architecture for release builds only, without a universal APK', () => {
    const gradle = addAbiSplits(TEMPLATE);
    const splits = gradle.slice(gradle.indexOf('    splits {'));
    expect(splits).toMatch(/abi \{\n\s+enable gsmReleaseBuild\n\s+reset\(\)\n\s+include\(\*gsmAbis\)\n\s+universalApk false\n/);
    // Debug builds keep the single app-debug.apk that scripts and `expo run:android` install.
    expect(gradle).toContain('def gsmReleaseBuild = gradle.startParameter.taskNames.any { it.toLowerCase().contains("release") }');
    expect(gradle.indexOf('    splits {')).toBeGreaterThan(gradle.indexOf('android {'));
  });

  it('builds APKs only for the architectures the relay library is compiled for', () => {
    const gradle = addAbiSplits(TEMPLATE);
    // Expo's gradle.properties lists four architectures; an APK without the relay library would crash at start.
    expect(gradle).toContain('def gsmRelayAbis = ["arm64-v8a", "x86_64"]');
    expect(gradle).toContain('def gsmAbis = (findProperty("reactNativeArchitectures") ?: gsmRelayAbis.join(",")).split(",").collect { it.trim() }.findAll { gsmRelayAbis.contains(it) }');
  });

  it('works in either order with the release signing plugin', () => {
    const full = `apply plugin: "x"\n\nandroid {\n    defaultConfig {\n        versionCode 2\n    }\n    signingConfigs {\n        debug {\n            storeFile file('d')\n        }\n    }\n    buildTypes {\n        release {\n            signingConfig signingConfigs.debug\n        }\n    }\n}\n`;
    for (const out of [addAbiSplits(addReleaseSigning(full)), addReleaseSigning(addAbiSplits(full))]) {
      expect(out).toContain('universalApk false');
      expect(out).toContain('signingConfigs.release');
      expect(addAbiSplits(addReleaseSigning(out))).toBe(out);
    }
  });

  it('leaves the rest of the file as it was', () => {
    const gradle = addAbiSplits(TEMPLATE);
    expect(gradle).toContain("    defaultConfig {\n        applicationId 'com.gentlemobile.app'\n        versionCode 2\n    }\n");
    expect(gradle.startsWith('apply plugin: "com.android.application"\n')).toBe(true);
  });

  it('changes nothing the second time', () => {
    const once = addAbiSplits(TEMPLATE);
    expect(addAbiSplits(once)).toBe(once);
  });

  it('refuses a file without an android block instead of building one universal APK', () => {
    expect(() => addAbiSplits('apply plugin: "com.android.application"\n')).toThrow(
      'withAbiSplits: android/app/build.gradle has no android block; per-ABI APKs were not set up',
    );
  });
});
