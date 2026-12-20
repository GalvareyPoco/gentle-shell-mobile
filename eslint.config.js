// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // The app is the repository root: keep worktrees, task notes, build
    // outputs and the leftover apps/ folder out of the lint.
    ignores: ['dist/*', 'android/*', 'ios/*', '.worktrees/**', '.tools/**', 'target/**', 'apps/**', 'modules/*/rust/target/**', 'modules/*/android/build/**'],
  },
]);
