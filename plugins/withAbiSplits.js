// Builds one release APK per architecture instead of a single APK carrying every native library,
// so a phone downloads only arm64-v8a. The list is the `reactNativeArchitectures` property the
// build passes to React Native, kept to the architectures the relay's Rust library is compiled
// for (Expo's gradle.properties lists four; an APK without the relay library crashes at start).
// Debug builds keep the single app-debug.apk that scripts and `expo run:android` install.

const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// gentle-shell-mobile per-ABI APKs (plugins/withAbiSplits.js)';

const SETUP = `${MARK}
def gsmRelayAbis = ["arm64-v8a", "x86_64"]
def gsmAbis = (findProperty("reactNativeArchitectures") ?: gsmRelayAbis.join(",")).split(",").collect { it.trim() }.findAll { gsmRelayAbis.contains(it) }
def gsmReleaseBuild = gradle.startParameter.taskNames.any { it.toLowerCase().contains("release") }

`;

const SPLITS = `    splits {
        abi {
            enable gsmReleaseBuild
            reset()
            include(*gsmAbis)
            universalApk false
        }
    }
`;

/** The app's build.gradle with per-ABI APKs; unchanged when they are already set up. */
function addAbiSplits(gradle) {
  if (gradle.includes(MARK)) return gradle;
  const android = gradle.search(/^android \{\n/m);
  if (android < 0) {
    throw new Error('withAbiSplits: android/app/build.gradle has no android block; per-ABI APKs were not set up');
  }
  const open = gradle.indexOf('\n', android) + 1;
  return gradle.slice(0, android) + SETUP + gradle.slice(android, open) + SPLITS + gradle.slice(open);
}

function withAbiSplits(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withAbiSplits: android/app/build.gradle is not Groovy; per-ABI APKs were not set up');
    }
    mod.modResults.contents = addAbiSplits(mod.modResults.contents);
    return mod;
  });
}

module.exports = withAbiSplits;
module.exports.addAbiSplits = addAbiSplits;
