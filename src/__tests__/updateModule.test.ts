/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const fs = require('fs') as { readFileSync(p: string, encoding: 'utf8'): string };
const path = require('path') as { resolve(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, '../../modules/gentle-update', file), 'utf8');

it('is Android only, with its module class', () => {
  expect(JSON.parse(read('expo-module.config.json'))).toEqual({ platforms: ['android'], android: { modules: ['com.gentlemobile.update.GentleUpdateModule'] } });
  expect(read('android/build.gradle')).toContain('namespace "com.gentlemobile.update"');
});

it('says the installed version, its signing certificates and the phone’s architectures, and asks for no permission yet', () => {
  const kotlin = read('android/src/main/java/com/gentlemobile/update/GentleUpdateModule.kt');
  expect(kotlin).toContain('Name("GentleUpdate")');
  expect(kotlin).toContain('Function("installed")');
  for (const field of ['"version"', '"certificates"', '"abis"']) expect(kotlin).toContain(field);
  expect(kotlin).toContain('SHA-256');
  expect(read('android/src/main/AndroidManifest.xml')).not.toMatch(/uses-permission/);
});
