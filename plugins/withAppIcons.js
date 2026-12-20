// Adds the theme icon variants from assets/icons/variants.json to the native projects.

const fs = require('fs');
const path = require('path');
const { IOSConfig, withAndroidManifest, withAndroidStyles, withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

const LIST = require('../assets/icons/variants.json');

const ANDROID_RES = 'android/app/src/main/res';
const LAYERS = ['foreground', 'background', 'monochrome'];
const LAUNCHER = { action: 'android.intent.action.MAIN', category: 'android.intent.category.LAUNCHER' };

const aliasName = (id) => `.Icon_${id}`;

const hasName = (entries, name) => (entries ?? []).some((e) => e.$?.['android:name'] === name);
const isLauncher = (filter) => hasName(filter.action, LAUNCHER.action) && hasName(filter.category, LAUNCHER.category);

/** `manifest` with MainActivity's launcher filter moved onto one alias per variant, the default's enabled. */
function addIconAliases(manifest, variants, defaultId) {
  const application = (manifest.manifest.application ??= [{}])[0];
  const main = (application.activity ?? []).find((a) => a.$?.['android:name'] === '.MainActivity');
  if (main?.['intent-filter']) main['intent-filter'] = main['intent-filter'].filter((f) => !isLauncher(f));
  const kept = (application['activity-alias'] ?? []).filter((a) => !String(a.$?.['android:name'] ?? '').startsWith('.Icon_'));
  application['activity-alias'] = [
    ...kept,
    ...variants.map((v) => {
      const isDefault = v.id === defaultId;
      return {
        $: {
          'android:name': aliasName(v.id),
          'android:targetActivity': '.MainActivity',
          'android:exported': 'true',
          'android:enabled': isDefault ? 'true' : 'false',
          'android:icon': isDefault ? '@mipmap/ic_launcher' : `@mipmap/appicon_${v.id}`,
          'android:roundIcon': isDefault ? '@mipmap/ic_launcher_round' : `@mipmap/appicon_${v.id}`,
        },
        'intent-filter': [{ action: [{ $: { 'android:name': LAUNCHER.action } }], category: [{ $: { 'android:name': LAUNCHER.category } }] }],
      };
    }),
  ];
  return manifest;
}

function setSplashWindow(styles) {
  const all = (styles.resources.style ??= []);
  let splash = all.find((s) => s.$?.name === 'Theme.App.SplashScreen');
  if (!splash) {
    splash = { $: { name: 'Theme.App.SplashScreen', parent: 'AppTheme' }, item: [] };
    all.push(splash);
  }
  const items = (splash.item ?? []).filter((i) => i.$?.name !== 'android:windowBackground');
  splash.item = [...items, { $: { name: 'android:windowBackground' }, _: '@drawable/gentle_splash' }];
  return styles;
}

function splashStyles(variants, defaultId) {
  const lines = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Written by plugins/withAppIcons.js: the splash on Android 12+, the default and one per icon variant. -->',
    '<resources>',
    '  <style name="Theme.App.SplashScreen" parent="AppTheme">',
    '    <item name="android:windowBackground">@drawable/gentle_splash</item>',
    '    <item name="android:windowSplashScreenBackground">@color/gentle_splash_background</item>',
    '    <item name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher_foreground</item>',
    '  </style>',
    ...variants.map((v) =>
      v.id === defaultId
        ? `  <style name="Theme.App.SplashScreen.Icon_${v.id}" parent="Theme.App.SplashScreen"/>`
        : `  <style name="Theme.App.SplashScreen.Icon_${v.id}" parent="Theme.App.SplashScreen">` +
          `<item name="android:windowSplashScreenBackground">@color/appicon_${v.id}_background</item>` +
          `<item name="android:windowSplashScreenAnimatedIcon">@mipmap/appicon_${v.id}_foreground</item></style>`,
    ),
    '</resources>',
    '',
  ];
  return lines.join('\n');
}

function iconColors(variants, defaultId, splashBackground = null) {
  const fallback = variants.find((v) => v.id === defaultId);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<!-- Written by plugins/withAppIcons.js. -->',
    '<resources>',
    `  <color name="gentle_splash_background">${splashBackground ?? fallback.bg}</color>`,
    ...variants.filter((v) => v.id !== defaultId).map((v) => `  <color name="appicon_${v.id}_background">${v.bg}</color>`),
    '</resources>',
    '',
  ].join('\n');
}

/** Before Android 12: the launch window's background, the default theme's color with the rose. */
const SPLASH_DRAWABLE = [
  '<?xml version="1.0" encoding="utf-8"?>',
  '<!-- Written by plugins/withAppIcons.js. -->',
  '<layer-list xmlns:android="http://schemas.android.com/apk/res/android">',
  '  <item android:drawable="@color/gentle_splash_background"/>',
  '  <item><bitmap android:gravity="center" android:src="@drawable/gentle_splash_icon"/></item>',
  '</layer-list>',
  '',
].join('\n');

function adaptiveIcon(id) {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
    `    <background android:drawable="@mipmap/appicon_${id}_background"/>`,
    `    <foreground android:drawable="@mipmap/appicon_${id}_foreground"/>`,
    `    <monochrome android:drawable="@mipmap/appicon_${id}_monochrome"/>`,
    '</adaptive-icon>',
    '',
  ].join('\n');
}

/** The variants' resources are looked up by name (the aliases, `getIdentifier`): kept in a shrunk build. */
function keepResources() {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<resources xmlns:tools="http://schemas.android.com/tools"',
    '    tools:keep="@mipmap/appicon_*,@style/Theme.App.SplashScreen*,@color/appicon_*" />',
    '',
  ].join('\n');
}

const relativeAsset = (p) => p.replace(/^\.\//, '');

function androidFiles(variants, defaultId, splashImage = 'assets/splash-icon.png') {
  const files = [];
  for (const v of variants) {
    if (v.id === defaultId) continue;
    for (const layer of LAYERS) files.push({ from: `assets/icons/android/${v.id}/${layer}.png`, to: `${ANDROID_RES}/mipmap-xxxhdpi/appicon_${v.id}_${layer}.png` });
    files.push({ from: `assets/icons/android/${v.id}/legacy.png`, to: `${ANDROID_RES}/mipmap-xxxhdpi/appicon_${v.id}.png` });
  }
  files.push({ from: relativeAsset(splashImage), to: `${ANDROID_RES}/drawable-xxxhdpi/gentle_splash_icon.png` });
  return files;
}

function iosFiles(variants, defaultId) {
  return variants
    .filter((v) => v.id !== defaultId)
    .flatMap((v) => ['@2x.png', '@3x.png', '@2x~ipad.png'].map((suffix) => ({ from: `assets/icons/ios/${v.id}${suffix}`, to: `AppIcons/${v.id}${suffix}` })));
}

function addAlternateIcons(plist, variants, defaultId) {
  const alternates = Object.fromEntries(variants.filter((v) => v.id !== defaultId).map((v) => [v.id, { CFBundleIconFiles: [v.id], UIPrerenderedIcon: false }]));
  const phone = { ...(plist.CFBundleIcons ?? {}), CFBundleAlternateIcons: alternates };
  const pad = { ...(plist['CFBundleIcons~ipad'] ?? {}) };
  if (!pad.CFBundlePrimaryIcon && phone.CFBundlePrimaryIcon) pad.CFBundlePrimaryIcon = phone.CFBundlePrimaryIcon;
  pad.CFBundleAlternateIcons = alternates;
  return { ...plist, CFBundleIcons: phone, 'CFBundleIcons~ipad': pad };
}

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function copy(root, files, into) {
  for (const f of files) {
    const to = path.join(into, f.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(root, f.from), to);
  }
}

function withAppIcons(config, props = {}) {
  const { variants, default: defaultId } = LIST;
  const splashImage = props.splashImage ?? './assets/splash-icon.png';

  config = withAndroidManifest(config, (mod) => {
    mod.modResults = addIconAliases(mod.modResults, variants, defaultId);
    return mod;
  });
  config = withAndroidStyles(config, (mod) => {
    mod.modResults = setSplashWindow(mod.modResults);
    return mod;
  });
  config = withDangerousMod(config, [
    'android',
    (mod) => {
      const root = mod.modRequest.projectRoot;
      const res = path.join(root, ANDROID_RES);
      copy(root, androidFiles(variants, defaultId, splashImage), root);
      for (const v of variants) if (v.id !== defaultId) write(path.join(res, 'mipmap-anydpi-v26', `appicon_${v.id}.xml`), adaptiveIcon(v.id));
      write(path.join(res, 'values', 'gentle_icons.xml'), iconColors(variants, defaultId, props.splashBackground));
      write(path.join(res, 'values-v31', 'gentle_splash.xml'), splashStyles(variants, defaultId));
      write(path.join(res, 'drawable', 'gentle_splash.xml'), SPLASH_DRAWABLE);
      write(path.join(res, 'raw', 'gentle_icons_keep.xml'), keepResources(variants, defaultId));
      return mod;
    },
  ]);

  config = withInfoPlist(config, (mod) => {
    mod.modResults = addAlternateIcons(mod.modResults, variants, defaultId);
    return mod;
  });
  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      const root = mod.modRequest.projectRoot;
      const name = IOSConfig.XcodeUtils.getProjectName(root);
      copy(root, iosFiles(variants, defaultId), path.join(mod.modRequest.platformProjectRoot, name));
      return mod;
    },
  ]);
  config = withXcodeProject(config, (mod) => {
    const name = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    for (const f of iosFiles(variants, defaultId)) {
      const filepath = `${name}/${f.to}`;
      if (!mod.modResults.hasFile(filepath)) IOSConfig.XcodeUtils.addResourceFileToGroup({ filepath, groupName: name, project: mod.modResults, isBuildFile: true, verbose: false });
    }
    return mod;
  });
  return config;
}

module.exports = withAppIcons;
Object.assign(module.exports, { aliasName, addIconAliases, setSplashWindow, splashStyles, iconColors, adaptiveIcon, keepResources, androidFiles, iosFiles, addAlternateIcons });
