// Bundles the desktop's backdrop scenes. Usage: node scripts/scenes.generate.mjs
// /path/to/gentle-shell-gpui, then node src/screens/licenses.generate.mjs.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) {
  console.error('usage: node scripts/scenes.generate.mjs <desktop repository root>');
  process.exit(2);
}

const read = (path) => readFileSync(join(root, path), 'utf8');
let commit = 'unknown';
try {
  commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  // Not a git checkout: the files are still bundled, the commit unknown.
}

const kit = read('crates/app/src/shared/backdrop/kit.js');
const license = read('crates/app/themes/scenes/LICENSE');
const list = read('crates/app/src/shared/backdrop/mod.rs');
const names = [...list.matchAll(/\(\s*"([a-z0-9-]+)",\s*include_str!\("\.\.\/\.\.\/\.\.\/themes\/scenes\/([a-z0-9-]+)\.js"\),?\s*\)/g)].map((m) => {
  if (m[1] !== m[2]) throw new Error(`scene ${m[1]} is read from ${m[2]}.js`);
  return m[1];
});
if (names.length === 0) throw new Error('no scenes found in mod.rs');

const scenes = names.map((name) => [name, read(`crates/app/themes/scenes/${name}.js`)]);
const header = `// Generated from the desktop app (gentle-shell-gpui ${commit}) by
// \`node scripts/scenes.generate.mjs <desktop root>\`; do not edit by hand.`;

writeFileSync(
  'src/scenes/kit.generated.ts',
  `${header}
// crates/app/src/shared/backdrop/kit.js, unmodified. Its ASCII helpers and
// cell/sprite engine are adapted from claude-desktop-themes by 0toshigami
// (MIT, SCENES_LICENSE in scenes.generated.ts).

export const KIT_SOURCE_COMMIT = ${JSON.stringify(commit)};

export const KIT_JS = ${JSON.stringify(kit)};
`,
);

writeFileSync(
  'src/scenes/scenes.generated.ts',
  `${header}
// The built-in scenes (crates/app/themes/scenes/*.js, in mod.rs's order),
// unmodified, and their license.

/** crates/app/themes/scenes/LICENSE. */
export const SCENES_LICENSE = ${JSON.stringify(license)};

export const SCENE_SOURCES: Readonly<Record<string, string>> = {
${scenes.map(([name, code]) => `  ${JSON.stringify(name)}: ${JSON.stringify(code)},`).join('\n')}
};

/** The scenes' names, in the desktop's order. */
export const SCENE_NAMES: readonly string[] = ${JSON.stringify(names)};
`,
);

writeFileSync('src/scenes/LICENSE', license);

const themesRs = read('crates/app/src/shared/themes.rs');
const exampleFiles = [...themesRs.matchAll(/include_str!\("\.\.\/\.\.\/themes\/examples\/([a-z0-9-]+)\.json"\)/g)].map((m) => m[1]);
if (exampleFiles.length === 0) throw new Error('no example themes found in themes.rs');
const animated = exampleFiles.filter((file) => {
  const background = JSON.parse(read(`crates/app/themes/examples/${file}.json`)).background ?? {};
  return typeof background.scene === 'string' && names.includes(background.scene) && background.image === undefined && background.video === undefined;
});
mkdirSync('src/theme/themes/examples', { recursive: true });
for (const file of animated) writeFileSync(`src/theme/themes/examples/${file}.json`, read(`crates/app/themes/examples/${file}.json`));
const ident = (file) => file.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
writeFileSync(
  'src/theme/themes/examples.generated.ts',
  `${header}
// The desktop's example themes that draw a built-in scene, in themes.rs
// \`EXAMPLES\` order, copied unchanged into ./examples/ (an example with an
// \`image\` or a \`video\` is left out).

import type { PiTheme } from '../gentlemanCute';
${animated.map((file) => `import ${ident(file)} from './examples/${file}.json';`).join('\n')}

export const EXAMPLES_SOURCE_COMMIT = ${JSON.stringify(commit)};

export const EXAMPLE_THEMES: readonly PiTheme[] = [${animated.map(ident).join(', ')}] as PiTheme[];
`,
);
console.log(`bundled kit.js, ${names.length} scenes and ${animated.length} example themes from ${commit}`);
