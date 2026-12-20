// Removes Firebase Messaging's exported receiver: notifications are local only, so nothing should
// accept remote pushes.

const { withAndroidManifest } = require('expo/config-plugins');

const TOOLS = 'http://schemas.android.com/tools';

const REMOVED = {
  receiver: ['com.google.firebase.iid.FirebaseInstanceIdReceiver'],
  service: ['com.google.firebase.messaging.FirebaseMessagingService', 'expo.modules.notifications.service.ExpoFirebaseMessagingService'],
};

function removeRemotePush(manifest) {
  manifest.manifest.$ = { ...manifest.manifest.$, 'xmlns:tools': TOOLS };
  const application = (manifest.manifest.application ??= [{}])[0];
  for (const [kind, names] of Object.entries(REMOVED)) {
    const kept = (application[kind] ?? []).filter((entry) => !names.includes(entry.$?.['android:name']));
    application[kind] = [...kept, ...names.map((name) => ({ $: { 'android:name': name, 'tools:node': 'remove' } }))];
  }
  return manifest;
}

function withoutRemotePush(config) {
  return withAndroidManifest(config, (mod) => {
    mod.modResults = removeRemotePush(mod.modResults);
    return mod;
  });
}

module.exports = withoutRemotePush;
module.exports.removeRemotePush = removeRemotePush;
module.exports.REMOVED = REMOVED;
