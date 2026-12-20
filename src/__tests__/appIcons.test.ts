/**
 * @jest-environment node
 */

import { DEFAULT_ICON, ICON_VARIANTS } from '../theme/appIcon';

/* eslint-disable @typescript-eslint/no-require-imports -- the app config and its plugin are plain Node files */
const app = require('../../app.json') as { expo: Record<string, unknown> & { ios: Record<string, unknown>; android: Record<string, unknown>; plugins: unknown[] } };
const plugin = require('../../plugins/withAppIcons') as {
  aliasName(id: string): string;
  addIconAliases(manifest: Manifest, variants: Variant[], defaultId: string): Manifest;
  addAlternateIcons(plist: Record<string, unknown>, variants: Variant[], defaultId: string): Record<string, unknown>;
  splashStyles(variants: Variant[], defaultId: string): string;
  iconColors(variants: Variant[], defaultId: string): string;
  adaptiveIcon(id: string): string;
  androidFiles(variants: Variant[], defaultId: string): { from: string; to: string }[];
  iosFiles(variants: Variant[], defaultId: string): { from: string; to: string }[];
  keepResources(variants: Variant[], defaultId: string): string;
  setSplashWindow(styles: Styles): Styles;
};
interface Styles {
  resources: { style?: { $: Record<string, string>; item?: { $: Record<string, string>; _: string }[] }[] };
}
const fs = require('fs') as { existsSync(p: string): boolean };
const path = require('path') as { resolve(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

interface Variant {
  id: string;
  bg: string;
}
interface Entry {
  $: Record<string, string>;
  'intent-filter'?: { action?: Entry[]; category?: Entry[]; data?: Entry[] }[];
}
interface Manifest {
  manifest: { $: Record<string, string>; application?: ({ $?: Record<string, string>; activity?: Entry[]; 'activity-alias'?: Entry[] } & Record<string, unknown>)[] };
}

const variants = ICON_VARIANTS as unknown as Variant[];
const others = variants.filter((v) => v.id !== DEFAULT_ICON);
const ROOT = path.resolve(__dirname, '../..');

const fixtureManifest = (): Manifest => ({
  manifest: {
    $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
    application: [
      {
        $: { 'android:name': '.MainApplication', 'android:icon': '@mipmap/ic_launcher' },
        activity: [
          {
            $: { 'android:name': '.MainActivity', 'android:exported': 'true', 'android:theme': '@style/Theme.App.SplashScreen' },
            'intent-filter': [
              { action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] },
              {
                action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }],
                category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }, { $: { 'android:name': 'android.intent.category.BROWSABLE' } }],
                data: [{ $: { 'android:scheme': 'gentlemobile' } }],
              },
            ],
          },
        ],
      },
    ],
  },
});

describe('the app’s name', () => {
  it('is Gentle Shell; the bundle id, package, slug and scheme stay as they were', () => {
    expect(app.expo.name).toBe('Gentle Shell');
    expect(app.expo.slug).toBe('gentle-shell-mobile');
    expect(app.expo.scheme).toBe('gentlemobile');
    expect(app.expo.ios.bundleIdentifier).toBe('com.gentlemobile.app');
    expect(app.expo.android.package).toBe('com.gentlemobile.app');
  });

  it('uses the default rose for the app icon, its adaptive layers and the splash, on the default theme’s background', () => {
    expect(app.expo.icon).toBe('./assets/icon.png');
    expect(app.expo.android.adaptiveIcon).toEqual({
      backgroundColor: '#060407',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    });
    expect(app.expo.plugins).toContainEqual(['./plugins/withAppIcons', { splashImage: './assets/splash-icon.png', splashBackground: '#060407' }]);
  });
});

describe('Android', () => {
  it('moves the launcher entry from MainActivity to one alias per variant, only the default enabled, keeping its links', () => {
    const out = plugin.addIconAliases(fixtureManifest(), variants, DEFAULT_ICON);
    const application = out.manifest.application![0];
    const main = application.activity![0];
    const filters = main['intent-filter']!;
    expect(filters).toHaveLength(1);
    expect(filters[0].data).toEqual([{ $: { 'android:scheme': 'gentlemobile' } }]);
    const aliases = application['activity-alias']!;
    expect(aliases.map((a) => a.$['android:name'])).toEqual(variants.map((v) => `.Icon_${v.id}`));
    for (const alias of aliases) {
      const id = alias.$['android:name'].slice('.Icon_'.length);
      const isDefault = id === DEFAULT_ICON;
      expect(alias.$).toEqual({
        'android:name': `.Icon_${id}`,
        'android:targetActivity': '.MainActivity',
        'android:exported': 'true',
        'android:enabled': isDefault ? 'true' : 'false',
        'android:icon': isDefault ? '@mipmap/ic_launcher' : `@mipmap/appicon_${id}`,
        'android:roundIcon': isDefault ? '@mipmap/ic_launcher_round' : `@mipmap/appicon_${id}`,
      });
      expect(alias['intent-filter']).toEqual([
        { action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }], category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }] },
      ]);
    }
  });

  it('runs twice to the same manifest', () => {
    const once = JSON.stringify(plugin.addIconAliases(fixtureManifest(), variants, DEFAULT_ICON));
    expect(JSON.stringify(plugin.addIconAliases(JSON.parse(once) as Manifest, variants, DEFAULT_ICON))).toBe(once);
  });

  it('names the aliases as the Kotlin module switches them', () => {
    expect(plugin.aliasName('koi_pond')).toBe('.Icon_koi_pond');
  });

  it('writes an adaptive icon per variant, with its monochrome layer', () => {
    expect(plugin.adaptiveIcon('koi_pond')).toBe(
      [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
        '    <background android:drawable="@mipmap/appicon_koi_pond_background"/>',
        '    <foreground android:drawable="@mipmap/appicon_koi_pond_foreground"/>',
        '    <monochrome android:drawable="@mipmap/appicon_koi_pond_monochrome"/>',
        '</adaptive-icon>',
        '',
      ].join('\n'),
    );
  });

  it('copies each other variant’s layers and legacy icon into the app’s resources, from files that exist', () => {
    const files = plugin.androidFiles(variants, DEFAULT_ICON);
    expect(files).toHaveLength(others.length * 4 + 1);
    expect(files).toContainEqual({ from: 'assets/icons/android/koi_pond/foreground.png', to: 'android/app/src/main/res/mipmap-xxxhdpi/appicon_koi_pond_foreground.png' });
    expect(files).toContainEqual({ from: 'assets/icons/android/koi_pond/legacy.png', to: 'android/app/src/main/res/mipmap-xxxhdpi/appicon_koi_pond.png' });
    expect(files).toContainEqual({ from: 'assets/splash-icon.png', to: 'android/app/src/main/res/drawable-xxxhdpi/gentle_splash_icon.png' });
    expect(files.some((f) => f.from.includes(`/${DEFAULT_ICON}/`))).toBe(false);
    for (const f of files) expect(fs.existsSync(path.resolve(ROOT, f.from))).toBe(true);
  });

  it('gives each variant an Android 12+ splash theme: its background and its icon', () => {
    const xml = plugin.splashStyles(variants, DEFAULT_ICON);
    expect(xml).toContain('<style name="Theme.App.SplashScreen" parent="AppTheme">');
    expect(xml).toContain('<item name="android:windowSplashScreenBackground">@color/gentle_splash_background</item>');
    expect(xml).toContain('<item name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>');
    for (const v of others) {
      expect(xml).toContain(
        `<style name="Theme.App.SplashScreen.Icon_${v.id}" parent="Theme.App.SplashScreen">` +
          `<item name="android:windowSplashScreenBackground">@color/appicon_${v.id}_background</item>` +
          `<item name="android:windowSplashScreenAnimatedIcon">@mipmap/appicon_${v.id}_foreground</item></style>`,
      );
    }
    expect(xml).toContain(`<style name="Theme.App.SplashScreen.Icon_${DEFAULT_ICON}" parent="Theme.App.SplashScreen"/>`);
    const colors = plugin.iconColors(variants, DEFAULT_ICON);
    expect(colors).toContain('<color name="gentle_splash_background">#060407</color>');
    for (const v of others) expect(colors).toContain(`<color name="appicon_${v.id}_background">${v.bg}</color>`);
  });

  it('before Android 12, draws the launch window as the rose on the default theme’s background, keeping the splash theme’s other items', () => {
    const styles = {
      resources: {
        style: [
          { $: { name: 'AppTheme', parent: 'Theme.AppCompat.DayNight.NoActionBar' }, item: [] },
          { $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [{ $: { name: 'android:windowBackground' }, _: '@drawable/splashscreen_logo' }, { $: { name: 'colorPrimary' }, _: '@color/x' }] },
        ],
      },
    };
    const out = plugin.setSplashWindow(styles);
    expect(out.resources.style![1].item).toEqual([{ $: { name: 'colorPrimary' }, _: '@color/x' }, { $: { name: 'android:windowBackground' }, _: '@drawable/gentle_splash' }]);
    expect(plugin.setSplashWindow({ resources: {} }).resources.style).toEqual([
      { $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [{ $: { name: 'android:windowBackground' }, _: '@drawable/gentle_splash' }] },
    ]);
  });

  it('keeps the variants’ resources in a shrunk release build (they are found by name)', () => {
    const keep = plugin.keepResources(variants, DEFAULT_ICON);
    expect(keep).toContain('tools:keep="@mipmap/appicon_*,@style/Theme.App.SplashScreen*,@color/appicon_*"');
  });
});

describe('iOS', () => {
  it('lists every other variant as an alternate icon, for iPhone and iPad, keeping the primary icon', () => {
    const plist = plugin.addAlternateIcons({ CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' } }, Other: 1 }, variants, DEFAULT_ICON);
    const alternates = Object.fromEntries(others.map((v) => [v.id, { CFBundleIconFiles: [v.id], UIPrerenderedIcon: false }]));
    expect(plist).toEqual({
      Other: 1,
      CFBundleIcons: { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' }, CFBundleAlternateIcons: alternates },
      // The iPad's primary icon is the iPhone's when it had none of its own.
      'CFBundleIcons~ipad': { CFBundlePrimaryIcon: { CFBundleIconName: 'AppIcon' }, CFBundleAlternateIcons: alternates },
    });
    expect(plugin.addAlternateIcons({}, variants, DEFAULT_ICON)).toEqual({ CFBundleIcons: { CFBundleAlternateIcons: alternates }, 'CFBundleIcons~ipad': { CFBundleAlternateIcons: alternates } });
  });

  it('copies each other variant’s 120, 180 and 167 px files into the app, from files that exist', () => {
    const files = plugin.iosFiles(variants, DEFAULT_ICON);
    expect(files).toHaveLength(others.length * 3);
    expect(files).toContainEqual({ from: 'assets/icons/ios/koi_pond@2x~ipad.png', to: 'AppIcons/koi_pond@2x~ipad.png' });
    for (const f of files) expect(fs.existsSync(path.resolve(ROOT, f.from))).toBe(true);
  });

  it('after every plugin (prebuild, introspected): the name, and the alternate icons', async () => {
    const node = require as unknown as { (id: string): unknown; resolve(id: string, options?: { paths: string[] }): string };
    const expoPkg = node.resolve('expo/package.json', { paths: [ROOT] });
    const { getPrebuildConfigAsync } = node(node.resolve('@expo/prebuild-config', { paths: [expoPkg] })) as {
      getPrebuildConfigAsync(root: string, options: { platforms: string[] }): Promise<{ exp: object }>;
    };
    const { compileModsAsync } = node(node.resolve('@expo/config-plugins', { paths: [expoPkg] })) as {
      compileModsAsync(config: object, options: object): Promise<{ _internal: { modResults: { ios: { infoPlist: Record<string, Record<string, unknown>> } } } }>;
    };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { exp } = await getPrebuildConfigAsync(ROOT, { platforms: ['ios'] });
      const out = await compileModsAsync(exp, { projectRoot: ROOT, platforms: ['ios'], introspect: true, assertMissingModProviders: false });
      const plist = out._internal.modResults.ios.infoPlist;
      expect(plist.CFBundleDisplayName).toBe('Gentle Shell');
      expect(Object.keys(plist.CFBundleIcons.CFBundleAlternateIcons as object)).toEqual(others.map((v) => v.id));
    } finally {
      warn.mockRestore();
    }
  }, 30_000);
});
