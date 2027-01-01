/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins and plain config files, loaded only by this test */
const fs = require('fs') as { readFileSync(p: string, encoding: 'utf8'): string; readdirSync(p: string): string[] };
const path = require('path') as { resolve(...parts: string[]): string };
const app = require('../../../../app.json') as { expo: { plugins: unknown[]; android: { blockedPermissions: string[]; permissions?: string[] } } };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const MODULE = path.resolve(__dirname, '../../../../modules/gentle-unifiedpush');
const read = (file: string) => fs.readFileSync(path.resolve(MODULE, file), 'utf8');

describe('the module’s Gradle build', () => {
  const gradle = read('android/build.gradle').replace(/\/\/.*$/gm, '');

  it('depends on the official connector at one exact version', () => {
    const deps = gradle.match(/['"]org\.unifiedpush\.android:connector:[^'"]*['"]/g) ?? [];
    expect(deps).toHaveLength(1);
    expect(deps[0]).toMatch(/^['"]org\.unifiedpush\.android:connector:\d+\.\d+\.\d+['"]$/);
  });

  it('brings nothing of FCM, Google services or an embedded distributor', () => {
    expect(gradle).not.toMatch(/firebase|play-services|google-services|embedded|gms/i);
  });
});

describe('the module’s manifest', () => {
  const manifest = read('android/src/main/AndroidManifest.xml');

  it('declares the connector’s receiver for the four UnifiedPush actions', () => {
    for (const action of ['MESSAGE', 'UNREGISTERED', 'NEW_ENDPOINT', 'REGISTRATION_FAILED']) {
      expect(manifest).toContain(`org.unifiedpush.android.connector.${action}`);
    }
    expect(manifest).toContain('com.gentlemobile.unifiedpush.PushReceiver');
  });

  it('keeps the alarm that drops stale live updates to this app', () => {
    expect(manifest).toMatch(/android:name="com\.gentlemobile\.unifiedpush\.LiveSweepReceiver"\s+android:exported="false"/);
  });

  it('asks only for the Live Update promotion and the foreground service (normal permissions), and runs nothing at boot', () => {
    expect(manifest.match(/<uses-permission[^>]*>/g)).toEqual([
      '<uses-permission android:name="android.permission.POST_PROMOTED_NOTIFICATIONS" />',
      '<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
      '<uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />',
    ]);
    expect(manifest).not.toMatch(/BOOT_COMPLETED|WAKE_LOCK/);
  });

  it('keeps the service that holds the live card to this app, of the type without a daily limit, saying what for', () => {
    const service = /<service\b[\s\S]*?<\/service>/.exec(manifest)?.[0] ?? '';
    expect(service).toContain('android:name="com.gentlemobile.unifiedpush.LiveService"');
    expect(service).toContain('android:exported="false"');
    expect(service).toContain('android:foregroundServiceType="specialUse"');
    expect(service).toMatch(/<property\s+android:name="android\.app\.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"\s+android:value="[^"]{20,}"/);
  });
});

describe('the module’s config', () => {
  it('is Android only, with the module class', () => {
    expect(JSON.parse(read('expo-module.config.json'))).toEqual({ platforms: ['android'], android: { modules: ['com.gentlemobile.unifiedpush.GentleUnifiedPushModule'] } });
  });
});

describe('the live update’s extras', () => {
  it('never name Samsung’s automation, which heads the card "Gemini Intelligence"', () => {
    const sources = 'android/src/main/java/com/gentlemobile/unifiedpush';
    const files = fs.readdirSync(path.resolve(MODULE, sources)).filter((f) => f.endsWith('.kt'));
    expect(files).toContain('LiveNotifier.kt');
    expect(files.filter((f) => read(`${sources}/${f}`).includes('ongoingActivityNoti'))).toEqual([]);
  });
});

describe('app.json', () => {
  it('still blocks the boot receiver and C2DM, adds no permission, and keeps the local-only push plugin', () => {
    expect(app.expo.android.blockedPermissions).toEqual(expect.arrayContaining(['android.permission.RECEIVE_BOOT_COMPLETED', 'com.google.android.c2dm.permission.RECEIVE']));
    expect(app.expo.android.permissions).toBeUndefined();
    expect(app.expo.plugins).toContain('./plugins/withoutRemotePush');
  });
});

describe('the link that opened the app', () => {
  it('is watched from a package Expo finds, before the app can listen, and told apart from one Android brings back', () => {
    const code = read('android/src/main/java/com/gentlemobile/unifiedpush/GentleUnifiedPushPackage.kt');
    expect(code).toMatch(/^package com\.gentlemobile\.unifiedpush$/m);
    expect(code).toMatch(/\bimport\s+expo\.modules\.core\.interfaces\.Package\b/);
    expect(code).toContain('override fun onActivityPreCreated(');
    expect(code).toContain('override fun onNewIntent(');
    expect(read('android/src/main/java/com/gentlemobile/unifiedpush/GentleUnifiedPushModule.kt')).toContain('Function("takeLaunchLink")');
  });
});
