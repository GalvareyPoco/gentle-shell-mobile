/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const fs = require('fs') as { readFileSync(p: string, encoding: 'utf8'): string };
const path = require('path') as { resolve(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '../../modules/gentle-update', file), 'utf8');
const kotlin = (name: string) => read(`android/src/main/java/com/gentlemobile/update/${name}.kt`);

it('is Android only, with its module class', () => {
  expect(JSON.parse(read('expo-module.config.json'))).toEqual({ platforms: ['android'], android: { modules: ['com.gentlemobile.update.GentleUpdateModule'] } });
  expect(read('android/build.gradle')).toContain('namespace "com.gentlemobile.update"');
});

it('has every function the app calls', () => {
  const module = kotlin('GentleUpdateModule');
  expect(module).toContain('Name("GentleUpdate")');
  expect(module).toContain('Events("onProgress")');
  for (const name of ['installed', 'canInstall']) expect(module).toContain(` Function("${name}")`);
  for (const name of ['clean', 'download', 'cancel', 'askToAllow', 'prepare', 'confirm']) expect(module).toContain(`AsyncFunction("${name}")`);
  for (const field of ['"version"', '"certificates"', '"abis"', '"done"']) expect(module).toContain(field);
});

it('asks for one permission, exposes nothing, and never for an installation without asking', () => {
  const manifest = read('android/src/main/AndroidManifest.xml');
  expect(manifest.match(/uses-permission[^>]*android:name="([^"]+)"/g)).toEqual(['uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES"']);
  expect(manifest).toContain('android:exported="false"');
  expect(manifest).not.toMatch(/exported="true"|<provider|intent-filter/);
  const sessions = kotlin('InstallSessions');
  expect(sessions).toContain('setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)');
  expect(sessions).toContain('setAppPackageName(context.packageName)');
  expect(sessions).toContain('Intent(context, InstallResultReceiver::class.java)');
});

it('follows redirects by hand, without the phone’s model in what it sends', () => {
  const web = kotlin('HttpsWeb');
  expect(web).toContain('instanceFollowRedirects = false');
  expect(web).toContain('"User-Agent", "gentle-shell-mobile"');
});
