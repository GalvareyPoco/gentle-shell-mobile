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
