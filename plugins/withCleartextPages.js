// Android blocks cleartext HTTP from API 28; agent pages are plain http over Tailscale, so the
// browser needs it allowed.

const { withAndroidManifest } = require('expo/config-plugins');

function allowCleartext(manifest) {
  const application = (manifest.manifest.application ??= [{}])[0];
  application.$ = { ...application.$, 'android:usesCleartextTraffic': 'true' };
  return manifest;
}

function withCleartextPages(config) {
  return withAndroidManifest(config, (mod) => {
    mod.modResults = allowCleartext(mod.modResults);
    return mod;
  });
}

module.exports = withCleartextPages;
module.exports.allowCleartext = allowCleartext;
