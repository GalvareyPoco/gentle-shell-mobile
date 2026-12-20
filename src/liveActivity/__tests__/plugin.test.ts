/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the plugin and Expo's config plugins are plain Node files */
const plugin = require('../../../plugins/withLiveActivity') as PluginModule;
const { IOSConfig } = require('expo/config-plugins') as { IOSConfig: { XcodeUtils: { getPbxproj(root: string): XcodeProject } } };
const fs = require('fs') as {
  mkdtempSync(prefix: string): string;
  mkdirSync(p: string, options: { recursive: boolean }): void;
  copyFileSync(from: string, to: string): void;
  readFileSync(p: string, encoding: 'utf8'): string;
  writeFileSync(p: string, text: string): void;
  rmSync(p: string, options: { recursive: boolean; force: boolean }): void;
};
const os = require('os') as { tmpdir(): string };
const path = require('path') as { join(...parts: string[]): string; resolve(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

type Objects = Record<string, Record<string, Record<string, unknown> | string>>;
interface XcodeProject {
  hash: { project: { objects: Objects; rootObject: string } };
  writeSync(): string;
}
interface PluginModule {
  (config: Record<string, unknown>, props?: { enabled?: boolean; teamId?: string }): Record<string, unknown> & { mods?: Record<string, Record<string, unknown>> };
  TARGET_NAME: string;
  liveActivityEnabled(props?: { enabled?: boolean }, env?: Record<string, string | undefined>): boolean;
  addLiveActivitySupport(plist: Record<string, unknown>): Record<string, unknown>;
  extensionBundleId(appId: string): string;
  extensionInfoPlist(options: { version: string; buildNumber: string; displayName: string }): string;
  extensionFiles(): { from: string; to: string }[];
  writeExtensionFiles(projectRoot: string, iosRoot: string, options: { version: string; buildNumber: string; displayName: string }): void;
  addExtensionTarget(project: XcodeProject, options: { bundleIdentifier: string; teamId?: string | null; version: string; buildNumber: string }): { uuid: string; added: boolean };
}

const APP_ROOT = path.resolve(__dirname, '../../..');
const FIXTURE = path.join(__dirname, 'fixtures', 'project.pbxproj');

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'live-activity-'));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function fixtureProject(): XcodeProject {
  const dir = path.join(tmp, 'ios', 'GentleShell.xcodeproj');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(FIXTURE, path.join(dir, 'project.pbxproj'));
  return IOSConfig.XcodeUtils.getPbxproj(tmp);
}

const entries = (section: Record<string, Record<string, unknown> | string> | undefined) =>
  Object.entries(section ?? {}).filter((e): e is [string, Record<string, unknown>] => typeof e[1] === 'object');
const list = (value: unknown) => value as { value: string; comment?: string }[];
const unquote = (value: unknown) => String(value).replace(/^"(.*)"$/, '$1');

function targetNamed(objects: Objects, name: string) {
  return entries(objects.PBXNativeTarget).find(([, t]) => unquote(t.name) === name);
}

function settingsOf(objects: Objects, target: Record<string, unknown>) {
  const configList = objects.XCConfigurationList[target.buildConfigurationList as string] as Record<string, unknown>;
  return list(configList.buildConfigurations).map((c) => {
    const config = objects.XCBuildConfiguration[c.value] as { name: string; buildSettings: Record<string, unknown> };
    return { name: config.name, settings: config.buildSettings };
  });
}

const config = () => ({ name: 'Gentle Shell', slug: 'gentle-shell-mobile', version: '0.1.0', ios: { bundleIdentifier: 'com.gentlemobile.app' } });

describe('withLiveActivity', () => {
  it('is off unless the build asks for it, leaving the app config as it is', () => {
    expect(plugin.liveActivityEnabled({}, {})).toBe(false);
    expect(plugin.liveActivityEnabled({}, { GENTLE_LIVE_ACTIVITY: '0' })).toBe(false);
    expect(plugin.liveActivityEnabled({}, { GENTLE_LIVE_ACTIVITY: '1' })).toBe(true);
    expect(plugin.liveActivityEnabled({ enabled: true }, {})).toBe(true);
    expect(plugin.liveActivityEnabled({ enabled: false }, { GENTLE_LIVE_ACTIVITY: '1' })).toBe(false);

    const before = config();
    const saved = process.env.GENTLE_LIVE_ACTIVITY;
    delete process.env.GENTLE_LIVE_ACTIVITY;
    try {
      const after = plugin(before);
      expect(after).toEqual(config());
      expect(after.mods).toBeUndefined();
    } finally {
      if (saved !== undefined) process.env.GENTLE_LIVE_ACTIVITY = saved;
    }
  });

  it('on, adds its iOS changes (Info.plist, the Xcode project, the extension’s files) and nothing for Android', () => {
    const after = plugin(config(), { enabled: true });
    expect(Object.keys(after.mods?.ios ?? {}).sort()).toEqual(['dangerous', 'infoPlist', 'xcodeproj']);
    expect(after.mods?.android).toBeUndefined();
  });

  it('declares Live Activities in the app’s Info.plist, keeping the rest', () => {
    expect(plugin.addLiveActivitySupport({ CFBundleName: 'x', NSSupportsLiveActivities: false })).toEqual({ CFBundleName: 'x', NSSupportsLiveActivities: true });
  });

  it('names the extension under the app’s bundle id', () => {
    expect(plugin.TARGET_NAME).toBe('GentleLiveActivityExtension');
    expect(plugin.extensionBundleId('com.gentlemobile.app')).toBe('com.gentlemobile.app.LiveActivity');
  });

  it('writes the extension’s Info.plist as a WidgetKit extension with the app’s version', () => {
    const xml = plugin.extensionInfoPlist({ version: '0.1.0', buildNumber: '7', displayName: 'Gentle Shell' });
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
    expect(xml).toContain('<key>NSExtensionPointIdentifier</key>\n\t\t<string>com.apple.widgetkit-extension</string>');
    expect(xml).toContain('<key>CFBundleShortVersionString</key>\n\t<string>0.1.0</string>');
    expect(xml).toContain('<key>CFBundleVersion</key>\n\t<string>7</string>');
    expect(xml).toContain('<key>CFBundleDisplayName</key>\n\t<string>Gentle Shell</string>');
    expect(xml).toContain('<key>CFBundlePackageType</key>\n\t<string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>');
  });

  it('copies the widget and the very attributes file the module compiles into the extension’s folder', () => {
    expect(plugin.extensionFiles()).toEqual([
      { from: 'targets/live-activity/GentleLiveActivityWidget.swift', to: 'GentleLiveActivityExtension/GentleLiveActivityWidget.swift' },
      { from: 'modules/gentle-live-activity/ios/GentleLiveActivityAttributes.swift', to: 'GentleLiveActivityExtension/GentleLiveActivityAttributes.swift' },
    ]);
    const ios = path.join(tmp, 'ios');
    plugin.writeExtensionFiles(APP_ROOT, ios, { version: '0.1.0', buildNumber: '1', displayName: 'Gentle Shell' });
    for (const f of plugin.extensionFiles()) {
      expect(fs.readFileSync(path.join(ios, f.to), 'utf8')).toBe(fs.readFileSync(path.join(APP_ROOT, f.from), 'utf8'));
    }
    expect(fs.readFileSync(path.join(ios, 'GentleLiveActivityExtension', 'Info.plist'), 'utf8')).toContain('com.apple.widgetkit-extension');
  });

  it('adds the extension target to the Xcode project: sources, settings, team, and embedded in the app', () => {
    const project = fixtureProject();
    const result = plugin.addExtensionTarget(project, { bundleIdentifier: 'com.gentlemobile.app', version: '0.1.0', buildNumber: '1' });
    expect(result.added).toBe(true);
    const objects = project.hash.project.objects;

    const [uuid, target] = targetNamed(objects, 'GentleLiveActivityExtension')!;
    expect(uuid).toBe(result.uuid);
    expect(unquote(target.productType)).toBe('com.apple.product-type.app-extension');
    const product = objects.PBXFileReference[target.productReference as string] as Record<string, unknown>;
    expect(unquote(product.path)).toBe('GentleLiveActivityExtension.appex');
    expect(unquote(product.explicitFileType)).toBe('wrapper.app-extension');

    const phases = list(target.buildPhases).map((p) => p.comment);
    expect(phases).toEqual(['Sources', 'Frameworks', 'Resources']);
    const sources = objects.PBXSourcesBuildPhase[list(target.buildPhases)[0].value] as { files: { value: string }[] };
    const compiled = sources.files.map((f) => {
      const build = objects.PBXBuildFile[f.value] as { fileRef: string };
      return unquote((objects.PBXFileReference[build.fileRef] as Record<string, unknown>).path);
    });
    expect(compiled.sort()).toEqual(['GentleLiveActivityAttributes.swift', 'GentleLiveActivityWidget.swift']);

    for (const { name, settings } of settingsOf(objects, target)) {
      expect([name, unquote(settings.PRODUCT_BUNDLE_IDENTIFIER)]).toEqual([name, 'com.gentlemobile.app.LiveActivity']);
      expect(unquote(settings.DEVELOPMENT_TEAM)).toBe('ABCDE12345');
      expect(unquote(settings.INFOPLIST_FILE)).toBe('GentleLiveActivityExtension/Info.plist');
      expect(unquote(settings.IPHONEOS_DEPLOYMENT_TARGET)).toBe('16.4');
      expect(unquote(settings.CODE_SIGN_STYLE)).toBe('Automatic');
      expect(unquote(settings.SKIP_INSTALL)).toBe('YES');
      expect(unquote(settings.APPLICATION_EXTENSION_API_ONLY)).toBe('YES');
      expect(unquote(settings.TARGETED_DEVICE_FAMILY)).toBe('1,2');
      expect(unquote(settings.MARKETING_VERSION)).toBe('0.1.0');
      // Local Live Activities need no entitlement (no push, no app group).
      expect(settings.CODE_SIGN_ENTITLEMENTS).toBeUndefined();
    }

    const [, app] = targetNamed(objects, 'GentleShell')!;
    const embed = list(app.buildPhases).find((p) => p.comment === 'Embed Foundation Extensions')!;
    // Before the app's script phases, after its resources (no build cycle).
    expect(list(app.buildPhases).map((p) => p.comment)).toEqual(['Sources', 'Frameworks', 'Resources', 'Embed Foundation Extensions']);
    const copy = objects.PBXCopyFilesBuildPhase[embed.value] as { dstSubfolderSpec: number; files: { value: string }[] };
    expect(copy.dstSubfolderSpec).toBe(13);
    expect(copy.files).toHaveLength(1);
    expect((objects.PBXBuildFile[copy.files[0].value] as { fileRef: string }).fileRef).toBe(target.productReference);

    const dependency = objects.PBXTargetDependency[list(app.dependencies)[0].value] as { target: string; targetProxy: string };
    expect(dependency.target).toBe(uuid);
    expect((objects.PBXContainerItemProxy[dependency.targetProxy] as { remoteGlobalIDString: string }).remoteGlobalIDString).toBe(uuid);

    const root = objects.PBXProject[project.hash.project.rootObject] as { targets: { value: string }[]; mainGroup: string; productRefGroup: string; attributes: { TargetAttributes: Record<string, unknown> } };
    expect(root.targets.map((t) => t.value)).toContain(uuid);
    expect(root.attributes.TargetAttributes[uuid]).toEqual(expect.objectContaining({ DevelopmentTeam: 'ABCDE12345' }));
    const main = objects.PBXGroup[root.mainGroup] as { children: { value: string }[] };
    const group = main.children.map((c) => objects.PBXGroup[c.value] as Record<string, unknown>).find((g) => unquote(g.path) === 'GentleLiveActivityExtension')!;
    expect((group.children as unknown[]).length).toBe(3);
    expect((objects.PBXGroup[root.productRefGroup] as { children: { value: string }[] }).children.map((c) => c.value)).toContain(target.productReference);
  });

  it('writes a project that reads back, and adding twice adds one target', () => {
    const project = fixtureProject();
    plugin.addExtensionTarget(project, { bundleIdentifier: 'com.gentlemobile.app', teamId: 'TEAM999999', version: '0.1.0', buildNumber: '1' });
    fs.writeFileSync(path.join(tmp, 'ios', 'GentleShell.xcodeproj', 'project.pbxproj'), project.writeSync());
    const again = IOSConfig.XcodeUtils.getPbxproj(tmp);
    const second = plugin.addExtensionTarget(again, { bundleIdentifier: 'com.gentlemobile.app', version: '0.1.0', buildNumber: '1' });
    expect(second.added).toBe(false);
    const objects = again.hash.project.objects;
    expect(entries(objects.PBXNativeTarget).filter(([, t]) => unquote(t.name) === 'GentleLiveActivityExtension')).toHaveLength(1);
    const [, target] = targetNamed(objects, 'GentleLiveActivityExtension')!;
    expect(settingsOf(objects, target).map((c) => unquote(c.settings.DEVELOPMENT_TEAM))).toEqual(['TEAM999999', 'TEAM999999']);
    const [, app] = targetNamed(objects, 'GentleShell')!;
    expect(list(app.buildPhases).filter((p) => p.comment === 'Embed Foundation Extensions')).toHaveLength(1);
  });
});
