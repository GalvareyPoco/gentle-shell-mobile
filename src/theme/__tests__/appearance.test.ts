import { StyleSheet } from 'react-native';

import { MemoryStorage } from '../../machines/store';
import {
  APPEARANCE_KEY,
  APPEARANCE_V1_KEY,
  DEFAULT_APPEARANCE,
  applyAppearance,
  current,
  liveStyle,
  loadAppearance,
  readAppearance,
  readColor,
  saveAppearance,
  setStyle,
  startWithTheme,
  subscribeStyle,
} from '../appearance';
import { colors } from '../colors';
import { cssFamily, fontChoices } from '../fonts';
import { codeSize, type } from '../tokens';

afterEach(() => applyAppearance(DEFAULT_APPEARANCE));

const read = (value: Record<string, unknown>) => readAppearance(JSON.stringify({ version: 2, ...value }));

describe('the defaults', () => {
  it('are the desktop’s, one per setting', () => {
    expect(DEFAULT_APPEARANCE).toEqual({
      theme: 'Gentleman-Cute',
      interfaceSize: 100,
      panelBorders: 'neutral',
      panelBorderColor: null,
      interfaceFont: null,
      codeFont: null,
      terminalFont: null,
      codeFontSize: 13,
      terminalFontSize: 13,
      inputStyle: 'card',
      todoStyle: 'island',
      todoCorner: 'bottom-right',
      todoTabProgress: false,
      todoToasts: false,
      hideThinking: false,
      typingKisses: 'auto',
      decorations: 'shown',
      sceneMotion: 'smooth',
      sceneScale: 'middle',
      animateWhileWorking: true,
      transparency: 0.6,
      opacity: 0,
      // The phone's own; the app icon follows the theme unless it is `false`.
      matchAppIcon: true,
    });
  });
});

describe('reading a stored value as the desktop reads it', () => {
  it('keeps every valid value', () => {
    const code = fontChoices('code')[1];
    const ui = fontChoices('interface')[1];
    const value = {
      theme: 'Clay',
      interfaceSize: 120,
      panelBorders: 'custom',
      panelBorderColor: '#3C3E3A',
      interfaceFont: ui,
      codeFont: code,
      terminalFont: code,
      codeFontSize: 15.5,
      terminalFontSize: 20,
      inputStyle: 'pill',
      todoStyle: 'drawer',
      todoCorner: 'top-left',
      todoTabProgress: true,
      todoToasts: true,
      hideThinking: true,
      typingKisses: 'off',
      decorations: 'hidden',
      sceneMotion: 'calm',
      sceneScale: 'desktop',
      animateWhileWorking: false,
      transparency: 0.25,
      opacity: 0.75,
      matchAppIcon: false,
    };
    expect(read(value)).toEqual({ ...value, panelBorderColor: '#3c3e3a' });
  });

  it('reads a broken or unknown value as its default, one setting at a time', () => {
    expect(
      read({
        theme: 'Clay',
        panelBorders: true,
        panelBorderColor: '#fff',
        interfaceFont: 'Comic Neue Installed Nowhere',
        codeFont: 42,
        terminalFont: '   ',
        codeFontSize: 99,
        terminalFontSize: 'big',
        inputStyle: 'neon',
        todoStyle: 'Chip',
        todoCorner: 'middle',
        todoTabProgress: 'yes',
        todoToasts: 1,
        hideThinking: 'true',
        typingKisses: 'sometimes',
        decorations: 'gone',
        sceneMotion: 'warp',
        sceneScale: 'huge',
        animateWhileWorking: 'no',
        matchAppIcon: 'no',
      }),
    ).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Clay' });
  });

  it('as the desktop: sizes 8–32 px to a tenth, the input style and borders in any case, kisses and decorations by their one other word', () => {
    expect(read({ codeFontSize: 12.34, terminalFontSize: 8 })).toMatchObject({ codeFontSize: 12.3, terminalFontSize: 8 });
    expect(read({ codeFontSize: 7.9, terminalFontSize: 32.1 })).toMatchObject({ codeFontSize: 13, terminalFontSize: 13 });
    expect(read({ inputStyle: ' Pill ', panelBorders: 'OFF', typingKisses: 'OFF', decorations: 'HIDDEN' })).toMatchObject({ inputStyle: 'pill', panelBorders: 'off', typingKisses: 'off', decorations: 'hidden' });
    expect(read({ panelBorderColor: '#3c3e3a80' }).panelBorderColor).toBeNull();
    expect(read({ panelBorderColor: '#zzzzzz' }).panelBorderColor).toBeNull();
  });

  it('reads nothing, a broken text, an array or null as the defaults', () => {
    for (const raw of [null, '', 'not json', '[1,2]', 'null', '"text"', '42']) expect(readAppearance(raw)).toEqual(DEFAULT_APPEARANCE);
  });

  it('ignores __proto__ and constructor keys and values: defaults, and no object gains a property', () => {
    const a = readAppearance(
      '{"__proto__":{"theme":"x","hideThinking":true},"constructor":{"prototype":{"polluted":1}},"theme":"constructor","todoStyle":"__proto__","inputStyle":"toString","panelBorders":["off"],"codeFontSize":"20","interfaceSize":"Infinity"}',
    );
    expect(a).toEqual(DEFAULT_APPEARANCE);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).hideThinking).toBeUndefined();
  });

  it('reads a border color as #rrggbb only, kept lower case', () => {
    for (const bad of ['#fff', '#12345g', '12345a', '#1234567', 'red', ' #aabbcc', '#aabbcc\n', 5, null, '#+abcde', '']) expect(readColor(bad)).toBeNull();
    expect(readColor('#AABBCC')).toBe('#aabbcc');
  });

  it('reads a record from a later version for the settings it knows', () => {
    expect(readAppearance(JSON.stringify({ version: 9, theme: 'Gentle', todoStyle: 'line', somethingNew: 1 }))).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Gentle', todoStyle: 'line' });
  });
});

describe('the versioned storage', () => {
  it('saves under the v2 key with its version, and loads it back', async () => {
    const storage = new MemoryStorage();
    const next = { ...DEFAULT_APPEARANCE, theme: 'Studio Light', todoStyle: 'card' as const, codeFontSize: 16 };
    await saveAppearance(storage, next);
    expect(APPEARANCE_KEY).toBe('gentle-shell-mobile/appearance/v2');
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toEqual({ version: 2, ...next });
    expect(await storage.getItem(APPEARANCE_V1_KEY)).toBeNull();
    expect(await loadAppearance(storage)).toEqual(next);
  });

  it('takes an older v1 choice over (theme, size, borders) with the rest at the defaults', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(APPEARANCE_V1_KEY, JSON.stringify({ theme: 'Clay', interfaceSize: 120, panelBorders: 'off' }));
    expect(await loadAppearance(storage)).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Clay', interfaceSize: 120, panelBorders: 'off' });
  });

  it('prefers v2 over v1, and falls back to v1 when v2 is broken', async () => {
    const storage = new MemoryStorage();
    await storage.setItem(APPEARANCE_V1_KEY, JSON.stringify({ theme: 'Clay' }));
    await storage.setItem(APPEARANCE_KEY, JSON.stringify({ version: 2, theme: 'Gentle' }));
    expect((await loadAppearance(storage)).theme).toBe('Gentle');
    await storage.setItem(APPEARANCE_KEY, '{broken');
    expect((await loadAppearance(storage)).theme).toBe('Clay');
  });
});

describe('applying the load-time settings', () => {
  it('panel borders: Custom draws the picked color, and the neutral line until one is picked', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, panelBorders: 'custom', panelBorderColor: '#3c3e3a' });
    expect(colors.panelEdge).toBe('#3c3e3a');
    applyAppearance({ ...DEFAULT_APPEARANCE, panelBorders: 'custom', panelBorderColor: null });
    expect(colors.panelEdge).toBe('rgba(255,255,255,0.14)');
  });

  it('code and terminal sizes follow the choice and the interface size; code text sizes scale as ui.rs `code_rems`', () => {
    applyAppearance({ ...DEFAULT_APPEARANCE, codeFontSize: 16, terminalFontSize: 20, interfaceSize: 120 });
    expect(type.mono).toBeCloseTo(19.2);
    expect(type.terminal).toBeCloseTo(24);
    expect(codeSize(13)).toBeCloseTo(19.2);
    expect(codeSize(12)).toBeCloseTo((12 * 16 * 1.2) / 13);
    applyAppearance(DEFAULT_APPEARANCE);
    expect(type.mono).toBe(13);
    expect(type.terminal).toBe(13);
    expect(codeSize(12)).toBe(12);
  });

  it('code and terminal fonts: the system family chosen; the terminal follows the code font when left at its default', () => {
    const [first, second] = fontChoices('code');
    applyAppearance({ ...DEFAULT_APPEARANCE, codeFont: second });
    expect(type.monoFamily).toBe(second);
    expect(type.terminalFamily).toBe(second);
    applyAppearance({ ...DEFAULT_APPEARANCE, codeFont: second, terminalFont: first });
    expect(type.terminalFamily).toBe(first);
    expect(cssFamily(first)).toBe(`"${first}", monospace`);
    applyAppearance(DEFAULT_APPEARANCE);
    expect(type.monoFamily).toBe('monospace');
  });

  it('interface font: text styles made after it is applied take the family; code styles keep theirs', () => {
    const family = fontChoices('interface')[1];
    applyAppearance({ ...DEFAULT_APPEARANCE, interfaceFont: family });
    const made = StyleSheet.create({ text: { fontSize: 14 }, code: { fontSize: 12, fontFamily: 'monospace' }, box: { padding: 4 } });
    expect(made.text).toMatchObject({ fontFamily: family });
    expect(made.code.fontFamily).toBe('monospace');
    expect((made.box as { fontFamily?: string }).fontFamily).toBeUndefined();
    applyAppearance(DEFAULT_APPEARANCE);
    expect((StyleSheet.create({ text: { fontSize: 14 } }).text as { fontFamily?: string }).fontFamily).toBeUndefined();
  });

  it('starts with the stored choice, fonts and sizes included', async () => {
    const storage = new MemoryStorage();
    await saveAppearance(storage, { ...DEFAULT_APPEARANCE, codeFontSize: 18, todoStyle: 'line' });
    await startWithTheme(storage);
    expect(type.mono).toBe(18);
    expect(liveStyle().todoStyle).toBe('line');
  });
});

describe('the live settings', () => {
  it('apply at once: listeners hear it, and it is saved with the applied load-time settings, not unapplied ones', async () => {
    const storage = new MemoryStorage();
    applyAppearance({ ...DEFAULT_APPEARANCE, theme: 'Clay' });
    const heard: string[] = [];
    const stop = subscribeStyle(() => heard.push(liveStyle().todoStyle));
    await setStyle(storage, { todoStyle: 'corner', todoCorner: 'top-right' });
    stop();
    expect(heard).toEqual(['corner']);
    expect(liveStyle()).toMatchObject({ todoStyle: 'corner', todoCorner: 'top-right' });
    expect(current.appearance.todoStyle).toBe('corner');
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toEqual({ version: 2, ...DEFAULT_APPEARANCE, theme: 'Clay', todoStyle: 'corner', todoCorner: 'top-right' });
  });

  it('scene scale: Middle by default and for an old record without it; Desktop and Fixed 22 px kept; anything else is Middle', async () => {
    expect(DEFAULT_APPEARANCE.sceneScale).toBe('middle');
    expect(liveStyle().sceneScale).toBe('middle');
    expect(read({ theme: 'Clay' }).sceneScale).toBe('middle');
    for (const kept of ['middle', 'desktop', 'fixed22'] as const) expect(read({ sceneScale: kept }).sceneScale).toBe(kept);
    for (const bad of ['DESKTOP', ' desktop', 'fixed 22', 'huge', '', 22, true, null, ['middle'], { desktop: 1 }]) expect(read({ sceneScale: bad }).sceneScale).toBe('middle');
    const v1 = new MemoryStorage();
    await v1.setItem(APPEARANCE_V1_KEY, JSON.stringify({ theme: 'Clay' }));
    expect((await loadAppearance(v1)).sceneScale).toBe('middle');
    const corrupt = new MemoryStorage();
    await corrupt.setItem(APPEARANCE_KEY, JSON.stringify({ version: 2, theme: 'Gentle', sceneScale: 'warp' }));
    expect(await loadAppearance(corrupt)).toEqual({ ...DEFAULT_APPEARANCE, theme: 'Gentle' });
  });

  it('scene scale: a change is heard at once and saved in the v2 record; it loads back', async () => {
    const storage = new MemoryStorage();
    const heard: string[] = [];
    const stop = subscribeStyle(() => heard.push(liveStyle().sceneScale));
    await setStyle(storage, { sceneScale: 'fixed22' });
    stop();
    expect(heard).toEqual(['fixed22']);
    expect(current.appearance.sceneScale).toBe('fixed22');
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!)).toEqual({ version: 2, ...DEFAULT_APPEARANCE, sceneScale: 'fixed22' });
    expect((await loadAppearance(storage)).sceneScale).toBe('fixed22');
    await expect(setStyle(storage, { sceneScale: 'huge' as never })).rejects.toThrow();
    expect(liveStyle().sceneScale).toBe('fixed22');
    expect(JSON.parse((await storage.getItem(APPEARANCE_KEY))!).sceneScale).toBe('fixed22');
  });

  it('a value outside the choices is refused and nothing changes', async () => {
    const storage = new MemoryStorage();
    await expect(setStyle(storage, { todoStyle: 'sideways' as never })).rejects.toThrow();
    expect(liveStyle().todoStyle).toBe('island');
    expect(await storage.getItem(APPEARANCE_KEY)).toBeNull();
  });
});
