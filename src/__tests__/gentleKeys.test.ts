/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- the module's files are plain files */
const fs = require('fs') as { readFileSync(p: string, enc: 'utf8'): string; existsSync(p: string): boolean };
const path = require('path') as { resolve(...parts: string[]): string };
const app = require('../../app.json') as { expo: { plugins: unknown[] } };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const MODULE = path.resolve(__dirname, '../../modules/gentle-keys');
const read = (rel: string) => fs.readFileSync(path.resolve(MODULE, rel), 'utf8');
const SWIFT = 'ios/GentleKeysModule.swift';
const KOTLIN = 'android/src/main/java/com/gentlemobile/keys/GentleKeysModule.kt';

it('is autolinked on both platforms (expo-module.config.json, a podspec, a Gradle library) without a package.json', () => {
  expect(JSON.parse(read('expo-module.config.json'))).toEqual({
    platforms: ['apple', 'android'],
    apple: { modules: ['GentleKeysModule'] },
    android: { modules: ['com.gentlemobile.keys.GentleKeysModule'] },
  });
  expect(fs.existsSync(path.resolve(MODULE, 'package.json'))).toBe(false);
  expect(read('ios/GentleKeys.podspec')).toContain("s.dependency 'ExpoModulesCore'");
  expect(read('android/build.gradle')).toContain('namespace "com.gentlemobile.keys"');
});

it('is named GentleKeys, sends onKey and takes setPaletteKeys on both platforms', () => {
  for (const file of [SWIFT, KOTLIN]) {
    const src = read(file);
    expect(src).toContain('Name("GentleKeys")');
    expect(src).toContain('Events("onKey")');
    expect(src).toContain('AsyncFunction("setPaletteKeys")');
    for (const field of ['"key"', '"code"', '"meta"', '"ctrl"', '"alt"', '"shift"', '"repeat"']) expect(src).toContain(field);
  }
});

it('iOS: a titled key command for every desktop chord, the palette’s and the leader’s keys untitled', () => {
  const src = read(SWIFT);
  for (const title of [
    'Command Palette',
    'Switch Workspace',
    'New Agent Tab',
    'New Session',
    'Close Pane',
    'Close Tab',
    'Next Tab',
    'Previous Tab',
    'Go to Last Tab',
    'Toggle Files Sidebar',
    'Toggle Floating Terminal',
    'Sessions',
    'Settings',
    'Toggle Agents Panel',
    'Leader',
  ])
    expect(src).toContain(`"${title}"`);
  expect(src).toContain('discoverabilityTitle');
  expect(src).toContain('wantsPriorityOverSystemBehavior');
  expect(src).toContain('UIKeyCommand.inputEscape');
});

it('Android: keys caught before the focused view, listed in the Keyboard Shortcuts helper, typing left alone', () => {
  const src = read(KOTLIN);
  expect(src).toContain('override fun dispatchKeyEvent');
  expect(src).toContain('override fun onProvideKeyboardShortcuts');
  // The text field's own chords are never in the module's list.
  const chords = src.slice(src.indexOf('private val CHORDS'), src.indexOf('private val SHARED'));
  expect(chords.length).toBeGreaterThan(0);
  for (const key of ['C', 'V', 'X']) expect(chords).not.toMatch(new RegExp(`KEYCODE_${key}\\b`));
  expect(src).not.toMatch(/KEYCODE_V\b/);
});

it('needs no config plugin', () => {
  expect(JSON.stringify(app.expo.plugins)).not.toContain('gentle-keys');
  expect(JSON.stringify(app.expo.plugins)).not.toContain('Keys');
});

it('Ctrl+Shift+Space (⌃⇧Space on an iPad) reaches JS for dictation, apart from the Ctrl+Space leader', () => {
  const swift = read(SWIFT);
  expect(swift).toContain('Chord(input: " ", flags: [.control, .shift], key: " ", code: "Space", title: "Dictate")');
  // Only ⌃Space alone starts the leader.
  expect(swift).toContain('code == "Space" && flags == .control');
  const kotlin = read(KOTLIN);
  const chords = kotlin.slice(kotlin.indexOf('private val CHORDS'), kotlin.indexOf('private val PALETTE'));
  expect(chords).toContain('put(KeyEvent.KEYCODE_SPACE, setOf(CTRL, CTRL or SHIFT))');
  expect(kotlin).toContain('keyCode == KeyEvent.KEYCODE_SPACE && mods == CTRL');
  expect(kotlin).toContain('item("Dictate", KeyEvent.KEYCODE_SPACE, ctrlShift)');
});

describe('the review’s keys (JS side: shell/__tests__/keys.test.ts)', () => {
  const swift = read(SWIFT);
  const kotlin = read(KOTLIN);

  it('takes setReviewKeys on both platforms', () => {
    expect(swift).toContain('AsyncFunction("setReviewKeys")');
    expect(kotlin).toContain('AsyncFunction("setReviewKeys")');
  });

  it('iOS: exactly j k a r c ⇧A ⇧R esc, left out while a text field or text view edits', () => {
    const list = swift.slice(swift.indexOf('private let reviewChords'), swift.indexOf('private enum FirstResponder'));
    expect(list.match(/letter\(/g)).toHaveLength(7);
    for (const chord of ['letter("j", [])', 'letter("k", [])', 'letter("a", [])', 'letter("a", .shift)', 'letter("r", [])', 'letter("r", .shift)', 'letter("c", [])', 'UIKeyCommand.inputEscape']) expect(list).toContain(chord);
    for (const note of ['UITextField.textDidBeginEditingNotification', 'UITextField.textDidEndEditingNotification', 'UITextView.textDidBeginEditingNotification', 'UITextView.textDidEndEditingNotification'])
      expect(swift).toContain(note);
    expect(swift).toMatch(/let typing = editing \|\|/);
    expect(swift).toMatch(/if reviewKeys && !typing/);
  });

  it('Android: exactly J K A R C Shift+A Shift+R Esc, never while an EditText has the focus', () => {
    const list = kotlin.slice(kotlin.indexOf('private val REVIEW'), kotlin.indexOf(')\n', kotlin.indexOf('private val REVIEW')));
    expect(list.match(/KEYCODE_/g)).toHaveLength(6);
    for (const entry of ['KEYCODE_J to setOf(0)', 'KEYCODE_K to setOf(0)', 'KEYCODE_A to setOf(0, SHIFT)', 'KEYCODE_R to setOf(0, SHIFT)', 'KEYCODE_C to setOf(0)', 'KEYCODE_ESCAPE to setOf(0)']) expect(list).toContain(entry);
    expect(kotlin).toContain('currentFocus is EditText');
  });
});

describe('the iOS review keys never outrank a text field', () => {
  it('marks the review letters as not taking priority and reads the first responder when installing', () => {
    const swift = read(SWIFT);
    const review = swift.slice(swift.indexOf('private let reviewChords'), swift.indexOf('private enum FirstResponder'));
    expect(review).toContain('plain.priority = false');
    expect(swift).toContain('FirstResponder.current() is UITextInput');
    expect(swift).toContain('if reviewKeys && !typing');
  });
});
