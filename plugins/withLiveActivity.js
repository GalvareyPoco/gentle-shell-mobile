// Adds the Live Activity widget extension; off unless `GENTLE_LIVE_ACTIVITY=1` is set for `expo
// prebuild`.

const fs = require('fs');
const path = require('path');
const { withDangerousMod, withInfoPlist, withXcodeProject } = require('expo/config-plugins');

// Not `GentleLiveActivity`: that is the module's pod, and a target of the same name hides it from
// ExpoModulesProvider.
const TARGET_NAME = 'GentleLiveActivityExtension';
const PRODUCT = `${TARGET_NAME}.appex`;
const EMBED_PHASE = 'Embed Foundation Extensions';
const MIN_DEPLOYMENT = '16.2';
const ENV_FLAG = 'GENTLE_LIVE_ACTIVITY';

const SOURCES = [
  { from: 'targets/live-activity/GentleLiveActivityWidget.swift', name: 'GentleLiveActivityWidget.swift' },
  { from: 'modules/gentle-live-activity/ios/GentleLiveActivityAttributes.swift', name: 'GentleLiveActivityAttributes.swift' },
];

function liveActivityEnabled(props = {}, env = process.env) {
  if (props && typeof props.enabled === 'boolean') return props.enabled;
  return env[ENV_FLAG] === '1';
}

function addLiveActivitySupport(plist) {
  return { ...plist, NSSupportsLiveActivities: true };
}

const extensionBundleId = (appId) => `${appId}.LiveActivity`;

const xmlText = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function extensionInfoPlist({ version, buildNumber, displayName }) {
  const entry = (key, value) => `\t<key>${key}</key>\n\t<string>${xmlText(value)}</string>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<!-- Written by plugins/withLiveActivity.js. -->',
    '<plist version="1.0">',
    '<dict>',
    entry('CFBundleDevelopmentRegion', '$(DEVELOPMENT_LANGUAGE)'),
    entry('CFBundleDisplayName', displayName),
    entry('CFBundleExecutable', '$(EXECUTABLE_NAME)'),
    entry('CFBundleIdentifier', '$(PRODUCT_BUNDLE_IDENTIFIER)'),
    entry('CFBundleInfoDictionaryVersion', '6.0'),
    entry('CFBundleName', '$(PRODUCT_NAME)'),
    entry('CFBundlePackageType', '$(PRODUCT_BUNDLE_PACKAGE_TYPE)'),
    entry('CFBundleShortVersionString', version),
    entry('CFBundleVersion', buildNumber),
    '\t<key>NSExtension</key>',
    '\t<dict>',
    '\t\t<key>NSExtensionPointIdentifier</key>',
    '\t\t<string>com.apple.widgetkit-extension</string>',
    '\t</dict>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function extensionFiles() {
  return SOURCES.map((s) => ({ from: s.from, to: `${TARGET_NAME}/${s.name}` }));
}

function writeExtensionFiles(projectRoot, iosRoot, options) {
  for (const f of extensionFiles()) {
    const to = path.join(iosRoot, f.to);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(projectRoot, f.from), to);
  }
  fs.writeFileSync(path.join(iosRoot, TARGET_NAME, 'Info.plist'), extensionInfoPlist(options));
}

const unquote = (value) => (typeof value === 'string' ? value.replace(/^"(.*)"$/, '$1') : value);
const quote = (value) => `"${String(value).replace(/"/g, '\\"')}"`;
const objectsOf = (section) => Object.entries(section ?? {}).filter(([key, value]) => !key.endsWith('_comment') && value && typeof value === 'object');

function findTarget(objects, test) {
  return objectsOf(objects.PBXNativeTarget).find(([, target]) => test(target)) ?? null;
}

function appSettings(objects, appTarget) {
  const list = objects.XCConfigurationList?.[appTarget.buildConfigurationList];
  const first = list?.buildConfigurations?.[0];
  return (first && objects.XCBuildConfiguration?.[first.value]?.buildSettings) ?? {};
}

function higher(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? a : b;
  }
  return a;
}

/**
 * Add the extension's target to `project` (the `xcode` package's project, as `withXcodeProject`
 * gives it), embedded in the app's target; found by name, it is left as it is.
 */
function addExtensionTarget(project, { bundleIdentifier, teamId = null, version, buildNumber }) {
  const objects = project.hash.project.objects;
  const existing = findTarget(objects, (t) => unquote(t.name) === TARGET_NAME);
  if (existing) return { uuid: existing[0], added: false };
  const appEntry = findTarget(objects, (t) => unquote(t.productType) === 'com.apple.product-type.application');
  if (!appEntry) throw new Error('withLiveActivity: the Xcode project has no app target.');
  const [, app] = appEntry;
  const rootUuid = project.hash.project.rootObject;
  const root = objects.PBXProject[rootUuid];
  const fromApp = appSettings(objects, app);
  const team = teamId ?? (fromApp.DEVELOPMENT_TEAM ? unquote(fromApp.DEVELOPMENT_TEAM) : null);
  const deployment = higher(unquote(fromApp.IPHONEOS_DEPLOYMENT_TARGET ?? MIN_DEPLOYMENT), MIN_DEPLOYMENT);

  const id = () => project.generateUuid();
  const put = (section, uuid, object, comment) => {
    objects[section] ??= {};
    objects[section][uuid] = object;
    objects[section][`${uuid}_comment`] = comment;
  };
  const phase = (isa, files, comment) => {
    const uuid = id();
    put(isa, uuid, { isa, buildActionMask: 2147483647, files, runOnlyForDeploymentPostprocessing: 0 }, comment);
    return { value: uuid, comment };
  };

  const files = [...SOURCES.map((s) => s.name), 'Info.plist'].map((name) => {
    const uuid = id();
    const type = name.endsWith('.swift') ? 'sourcecode.swift' : 'text.plist.xml';
    put('PBXFileReference', uuid, { isa: 'PBXFileReference', lastKnownFileType: type, path: quote(name), sourceTree: '"<group>"' }, name);
    return { uuid, name };
  });
  const productRef = id();
  put('PBXFileReference', productRef, { isa: 'PBXFileReference', explicitFileType: '"wrapper.app-extension"', includeInIndex: 0, path: quote(PRODUCT), sourceTree: 'BUILT_PRODUCTS_DIR' }, PRODUCT);
  const groupUuid = id();
  put('PBXGroup', groupUuid, { isa: 'PBXGroup', children: files.map((f) => ({ value: f.uuid, comment: f.name })), path: TARGET_NAME, sourceTree: '"<group>"' }, TARGET_NAME);
  objects.PBXGroup[root.mainGroup].children.push({ value: groupUuid, comment: TARGET_NAME });
  objects.PBXGroup[root.productRefGroup].children.push({ value: productRef, comment: PRODUCT });

  const sourceFiles = files
    .filter((f) => f.name.endsWith('.swift'))
    .map((f) => {
      const uuid = id();
      put('PBXBuildFile', uuid, { isa: 'PBXBuildFile', fileRef: f.uuid, fileRef_comment: f.name }, `${f.name} in Sources`);
      return { value: uuid, comment: `${f.name} in Sources` };
    });
  const buildPhases = [phase('PBXSourcesBuildPhase', sourceFiles, 'Sources'), phase('PBXFrameworksBuildPhase', [], 'Frameworks'), phase('PBXResourcesBuildPhase', [], 'Resources')];

  const common = {
    APPLICATION_EXTENSION_API_ONLY: 'YES',
    CLANG_ENABLE_MODULES: 'YES',
    CODE_SIGN_STYLE: 'Automatic',
    CURRENT_PROJECT_VERSION: quote(buildNumber),
    ...(team ? { DEVELOPMENT_TEAM: team } : {}),
    GENERATE_INFOPLIST_FILE: 'NO',
    INFOPLIST_FILE: quote(`${TARGET_NAME}/Info.plist`),
    IPHONEOS_DEPLOYMENT_TARGET: deployment,
    LD_RUNPATH_SEARCH_PATHS: '"$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks"',
    MARKETING_VERSION: quote(version),
    PRODUCT_BUNDLE_IDENTIFIER: quote(extensionBundleId(bundleIdentifier)),
    PRODUCT_NAME: '"$(TARGET_NAME)"',
    SKIP_INSTALL: 'YES',
    SWIFT_EMIT_LOC_STRINGS: 'YES',
    SWIFT_VERSION: '5.0',
    TARGETED_DEVICE_FAMILY: '"1,2"',
  };
  const configs = [
    { name: 'Debug', buildSettings: { ...common, DEBUG_INFORMATION_FORMAT: 'dwarf', SWIFT_ACTIVE_COMPILATION_CONDITIONS: 'DEBUG', SWIFT_OPTIMIZATION_LEVEL: '"-Onone"' } },
    { name: 'Release', buildSettings: { ...common, DEBUG_INFORMATION_FORMAT: '"dwarf-with-dsym"', SWIFT_COMPILATION_MODE: 'wholemodule' } },
  ].map((c) => {
    const uuid = id();
    put('XCBuildConfiguration', uuid, { isa: 'XCBuildConfiguration', buildSettings: c.buildSettings, name: c.name }, c.name);
    return { value: uuid, comment: c.name };
  });
  const listUuid = id();
  const listComment = `Build configuration list for PBXNativeTarget "${TARGET_NAME}"`;
  put('XCConfigurationList', listUuid, { isa: 'XCConfigurationList', buildConfigurations: configs, defaultConfigurationIsVisible: 0, defaultConfigurationName: 'Release' }, listComment);

  const targetUuid = id();
  put(
    'PBXNativeTarget',
    targetUuid,
    {
      isa: 'PBXNativeTarget',
      buildConfigurationList: listUuid,
      buildConfigurationList_comment: listComment,
      buildPhases,
      buildRules: [],
      dependencies: [],
      name: TARGET_NAME,
      productName: TARGET_NAME,
      productReference: productRef,
      productReference_comment: PRODUCT,
      productType: '"com.apple.product-type.app-extension"',
    },
    TARGET_NAME,
  );
  root.targets.push({ value: targetUuid, comment: TARGET_NAME });
  root.attributes ??= {};
  root.attributes.TargetAttributes ??= {};
  root.attributes.TargetAttributes[targetUuid] = { CreatedOnToolsVersion: '14.2', ...(team ? { DevelopmentTeam: team } : {}) };

  // The app embeds it, after its resources and before its script phases.
  const embedFile = id();
  put('PBXBuildFile', embedFile, { isa: 'PBXBuildFile', fileRef: productRef, fileRef_comment: PRODUCT, settings: { ATTRIBUTES: ['RemoveHeadersOnCopy'] } }, `${PRODUCT} in ${EMBED_PHASE}`);
  const embedUuid = id();
  put(
    'PBXCopyFilesBuildPhase',
    embedUuid,
    { isa: 'PBXCopyFilesBuildPhase', buildActionMask: 2147483647, dstPath: '""', dstSubfolderSpec: 13, files: [{ value: embedFile, comment: `${PRODUCT} in ${EMBED_PHASE}` }], name: quote(EMBED_PHASE), runOnlyForDeploymentPostprocessing: 0 },
    EMBED_PHASE,
  );
  const appPhases = app.buildPhases;
  const after = appPhases.findIndex((p) => p.comment === 'Resources');
  appPhases.splice(after < 0 ? appPhases.length : after + 1, 0, { value: embedUuid, comment: EMBED_PHASE });

  const proxyUuid = id();
  put('PBXContainerItemProxy', proxyUuid, { isa: 'PBXContainerItemProxy', containerPortal: rootUuid, containerPortal_comment: 'Project object', proxyType: 1, remoteGlobalIDString: targetUuid, remoteInfo: TARGET_NAME }, 'PBXContainerItemProxy');
  const dependencyUuid = id();
  put('PBXTargetDependency', dependencyUuid, { isa: 'PBXTargetDependency', target: targetUuid, target_comment: TARGET_NAME, targetProxy: proxyUuid, targetProxy_comment: 'PBXContainerItemProxy' }, 'PBXTargetDependency');
  app.dependencies.push({ value: dependencyUuid, comment: 'PBXTargetDependency' });

  return { uuid: targetUuid, added: true };
}

function withLiveActivity(config, props = {}) {
  if (!liveActivityEnabled(props)) return config;
  const ios = config.ios ?? {};
  if (!ios.bundleIdentifier) throw new Error('withLiveActivity: app.json needs ios.bundleIdentifier.');
  const options = { version: config.version ?? '1.0.0', buildNumber: ios.buildNumber ?? '1', displayName: config.name ?? TARGET_NAME };
  const teamId = props.teamId ?? ios.appleTeamId ?? null;

  config = withInfoPlist(config, (mod) => {
    mod.modResults = addLiveActivitySupport(mod.modResults);
    return mod;
  });
  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      writeExtensionFiles(mod.modRequest.projectRoot, mod.modRequest.platformProjectRoot, options);
      return mod;
    },
  ]);
  config = withXcodeProject(config, (mod) => {
    addExtensionTarget(mod.modResults, { bundleIdentifier: ios.bundleIdentifier, teamId, version: options.version, buildNumber: options.buildNumber });
    return mod;
  });
  return config;
}

module.exports = withLiveActivity;
Object.assign(module.exports, { TARGET_NAME, ENV_FLAG, liveActivityEnabled, addLiveActivitySupport, extensionBundleId, extensionInfoPlist, extensionFiles, writeExtensionFiles, addExtensionTarget });
