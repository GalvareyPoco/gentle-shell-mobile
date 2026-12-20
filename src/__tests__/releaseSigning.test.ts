/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the app config and its plugin are plain Node files */
const app = require('../../app.json') as { expo: { plugins: unknown[] } };
const { addReleaseSigning } = require('../../plugins/withReleaseSigning') as { addReleaseSigning(gradle: string): string };
/* eslint-enable @typescript-eslint/no-require-imports */

// The part of Expo SDK 58's android/app/build.gradle the plugin edits.
const TEMPLATE = `apply plugin: "com.android.application"

def enableMinifyInReleaseBuilds = (findProperty('android.enableMinifyInReleaseBuilds') ?: false).toBoolean()

android {
    namespace 'com.gentlemobile.app'
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            def enableShrinkResources = findProperty('android.enableShrinkResourcesInReleaseBuilds') ?: 'false'
            shrinkResources enableShrinkResources.toBoolean()
        }
    }
}
`;

const releaseBlock = (gradle: string) => gradle.slice(gradle.indexOf('        release {', gradle.indexOf('buildTypes {')));
const debugBuildType = (gradle: string) => {
  const start = gradle.indexOf('        debug {', gradle.indexOf('buildTypes {'));
  return gradle.slice(start, gradle.indexOf('}', start) + 1);
};

it('is listed in app.json', () => {
  expect(app.expo.plugins).toContain('./plugins/withReleaseSigning');
});

it('reads the keystore and its password from ~/.config/gentle-shell-mobile, with the alias gentle-shell-mobile', () => {
  const out = addReleaseSigning(TEMPLATE);
  expect(out).toContain('new File(System.getProperty("user.home"), ".config/gentle-shell-mobile")');
  expect(out).toContain('new File(gsmSigningDir, "release.keystore")');
  expect(out).toContain('new File(gsmSigningDir, "keystore.password")');
  expect(out).toContain('keyAlias "gentle-shell-mobile"');
  expect(out).toMatch(/storePassword gsmReleasePassword\b/);
  expect(out).toMatch(/keyPassword gsmReleasePassword\b/);
});

it('defines signingConfigs.release only when both files exist, keeping the debug config', () => {
  const out = addReleaseSigning(TEMPLATE);
  expect(out).toContain('def gsmReleaseSigning = gsmReleaseKeystore.isFile() && gsmReleasePasswordFile.isFile()');
  const configs = out.slice(out.indexOf('signingConfigs {'), out.indexOf('buildTypes {'));
  expect(configs).toContain("keyAlias 'androiddebugkey'");
  expect(configs.indexOf('if (gsmReleaseSigning) {')).toBeLessThan(configs.indexOf('release {'));
});

it('signs the release build with it, else with the debug key; the debug build is unchanged', () => {
  const out = addReleaseSigning(TEMPLATE);
  expect(releaseBlock(out)).toContain('signingConfig gsmReleaseSigning ? signingConfigs.release : signingConfigs.debug');
  expect(releaseBlock(out)).not.toMatch(/signingConfig signingConfigs\.debug/);
  expect(debugBuildType(out)).toBe(debugBuildType(TEMPLATE));
});

it('puts nothing secret in the build file: the password is read from the file at build time', () => {
  const out = addReleaseSigning(TEMPLATE);
  expect(out).toContain('gsmReleasePasswordFile.getText("UTF-8").trim()');
  // Only the debug key's well-known password is written as a literal.
  expect(out.match(/(store|key)Password ['"]/g)).toEqual(["storePassword '", "keyPassword '"]);
});

it('runs twice to the same file', () => {
  const once = addReleaseSigning(TEMPLATE);
  expect(addReleaseSigning(once)).toBe(once);
});

it('refuses a build file it does not recognise instead of shipping a debug-signed release silently', () => {
  expect(() => addReleaseSigning('android {\n}\n')).toThrow(/withReleaseSigning/);
});
