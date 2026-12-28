const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const DIRECTIVE = /^\s*(eslint-(disable|enable)|@ts-(expect-error|ignore|nocheck|check)|\*\s*(\*\s*)?@jest-environment|prettier-ignore)/;
const noComments = {
  meta: { type: 'suggestion', schema: [], messages: { found: 'No comments: say it with a clear name, a small function or a test. Only tool directives stay.' } },
  create: (context) => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (comment.type !== 'Shebang' && !DIRECTIVE.test(comment.value)) context.report({ loc: comment.loc, messageId: 'found' });
      }
    },
  }),
};

module.exports = defineConfig([
  expoConfig,
  {
    files: ['**/*.{js,cjs,mjs,ts,tsx}'],
    ignores: ['**/*.generated.ts', '**/generated/**', 'modules/gentle-shell-mobile-relay/src/*'],
    plugins: { local: { rules: { 'no-comments': noComments } } },
    rules: { 'local/no-comments': 'error' },
  },
  {
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="selectable"]',
          message: 'On Android text selected in place stays lit and stops at its own paragraph. Wrap the text in `Copyable` (src/ui/Copyable): a long press offers Copy and Select text.',
        },
      ],
    },
  },
  {
    files: [
      'src/ui/SelectableText.tsx',
      'src/profiles/TransferSheets.tsx',
      'src/providers/ProvidersScreen.tsx',
      'src/settings/VoiceModelsPage.tsx',
      'src/shell/FilesSidebar.tsx',
      'src/terminal/ui/LinkSheet.tsx',
      'src/terminal/ui/PathSheet.tsx',
    ],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    ignores: ['dist/*', 'android/*', 'ios/*', '.worktrees/**', '.tools/**', 'target/**', 'apps/**', 'modules/*/rust/target/**', 'modules/*/android/build/**'],
  },
]);
