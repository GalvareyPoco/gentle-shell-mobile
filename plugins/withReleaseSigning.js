// Signs release APKs with a keystore kept outside the repository (~/.config/gentle-shell-mobile).

const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// gentle-shell-mobile release signing (plugins/withReleaseSigning.js)';

const SETUP = `${MARK}
def gsmSigningDir = new File(System.getProperty("user.home"), ".config/gentle-shell-mobile")
def gsmReleaseKeystore = new File(gsmSigningDir, "release.keystore")
def gsmReleasePasswordFile = new File(gsmSigningDir, "keystore.password")
def gsmReleaseSigning = gsmReleaseKeystore.isFile() && gsmReleasePasswordFile.isFile()
if (!gsmReleaseSigning && gradle.startParameter.taskNames.any { it.toLowerCase().contains("release") }) {
    logger.warn("gentle-shell-mobile: no ~/.config/gentle-shell-mobile/release.keystore and keystore.password; the release build is signed with the debug key")
}

`;

const RELEASE_CONFIG = `        if (gsmReleaseSigning) {
            release {
                def gsmReleasePassword = gsmReleasePasswordFile.getText("UTF-8").trim()
                storeFile gsmReleaseKeystore
                storePassword gsmReleasePassword
                keyAlias "gentle-shell-mobile"
                keyPassword gsmReleasePassword
            }
        }
`;

const DEBUG_CONFIG = /(\n[ \t]*signingConfigs \{\n[ \t]*debug \{[^}]*\}\n)/;
const RELEASE_TYPE = /(\n[ \t]*buildTypes \{[\s\S]*?\n[ \t]*release \{[^}]*?)signingConfig signingConfigs\.debug/;

/** The app's build.gradle (Expo's template) with the release signing check; unchanged when it is already there. */
function addReleaseSigning(gradle) {
  if (gradle.includes(MARK)) return gradle;
  const android = gradle.search(/^android \{/m);
  if (android < 0 || !DEBUG_CONFIG.test(gradle) || !RELEASE_TYPE.test(gradle)) {
    throw new Error('withReleaseSigning: android/app/build.gradle does not have the signingConfigs and buildTypes it expects; release signing was not set up');
  }
  const withSetup = gradle.slice(0, android) + SETUP + gradle.slice(android);
  return withSetup
    .replace(DEBUG_CONFIG, (block) => block + RELEASE_CONFIG)
    .replace(RELEASE_TYPE, (_, head) => `${head}signingConfig gsmReleaseSigning ? signingConfigs.release : signingConfigs.debug`);
}

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning: android/app/build.gradle is not Groovy; release signing was not set up');
    }
    mod.modResults.contents = addReleaseSigning(mod.modResults.contents);
    return mod;
  });
}

module.exports = withReleaseSigning;
module.exports.addReleaseSigning = addReleaseSigning;
