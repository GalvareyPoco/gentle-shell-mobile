const path = require('path');

const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

const DIRECTIVE = /^\s*(eslint-(disable|enable)|@ts-(expect-error|ignore|nocheck|check)|\*\s*(\*\s*)?@jest-environment|prettier-ignore|\/\s*<reference\s)/;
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

const TEST_ONLY = /[\\/]src[\\/]testing([\\/]|$)|[\\/]__tests__[\\/]|\.test(\.[jt]sx?)?$/;
const noTestHelpers = {
  meta: { type: 'problem', schema: [], messages: { found: 'The app ships this file: it cannot load test helpers (src/testing) or test files.' } },
  create: (context) => {
    const check = (source) => {
      if (typeof source?.value !== 'string' || !source.value.startsWith('.')) return;
      if (TEST_ONLY.test(path.resolve(path.dirname(context.filename), source.value))) context.report({ node: source, messageId: 'found' });
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source ?? node.argument?.literal),
      'CallExpression[callee.name="require"]': (node) => check(node.arguments[0]),
    };
  },
};

const local = { rules: { 'no-comments': noComments, 'no-test-helpers': noTestHelpers } };

const noSelectable = {
  selector: 'JSXAttribute[name.name="selectable"]',
  message: 'On Android text selected in place stays lit and stops at its own paragraph. Wrap the text in `Copyable` (src/ui/Copyable): a long press offers Copy and Select text.',
};

const noPlainSideScroll = {
  selector: 'JSXOpeningElement[name.name="ScrollView"] > JSXAttribute[name.name="horizontal"]',
  message: "The conversation's list belongs to the gesture library: inside it React Native's own sideways scroll ignores a slow drag. Use `SideScroll` (src/ui/SideScroll).",
};

module.exports = defineConfig([
  expoConfig,
  {
    files: ['**/*.{js,cjs,mjs,ts,tsx}'],
    ignores: ['**/*.generated.ts', '**/generated/**', 'modules/gentle-shell-mobile-relay/src/*'],
    plugins: { local },
    rules: { 'local/no-comments': 'error' },
  },
  {
    files: ['index.ts', 'App.tsx', 'src/**/*.{js,ts,tsx}', 'modules/**/*.{js,ts,tsx}'],
    ignores: ['src/testing/**', '**/__tests__/**', '**/*.test.{ts,tsx}'],
    plugins: { local },
    rules: { 'local/no-test-helpers': 'error' },
  },
  {
    files: ['src/**/*.tsx'],
    rules: { 'no-restricted-syntax': ['error', noSelectable] },
  },
  {
    files: ['src/conversation/**/*.tsx', 'src/controls/**/*.tsx', 'src/genui/**/*.tsx', 'src/markdown/**/*.tsx', 'src/files/ui/FileViewer.tsx'],
    rules: { 'no-restricted-syntax': ['error', noSelectable, noPlainSideScroll] },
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
