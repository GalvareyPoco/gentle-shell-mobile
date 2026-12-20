/**
 * @jest-environment node
 */

/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const fs = require('fs') as { readFileSync(p: string, encoding: 'utf8'): string; existsSync(p: string): boolean };
const path = require('path') as { resolve(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const MODULES = path.resolve(__dirname, '../../modules');
const read = (file: string) => fs.readFileSync(path.resolve(MODULES, file), 'utf8');

it('is Android only, with its module class', () => {
  expect(JSON.parse(read('gentle-widget/expo-module.config.json'))).toEqual({ platforms: ['android'], android: { modules: ['com.gentlemobile.widget.GentleWidgetModule'] } });
});

it('declares the widget receiver with its provider info and asks for no permission', () => {
  const manifest = read('gentle-widget/android/src/main/AndroidManifest.xml');
  expect(manifest).toContain('android:name="com.gentlemobile.widget.AgentsWidget"');
  expect(manifest).toContain('android.appwidget.action.APPWIDGET_UPDATE');
  expect(manifest).toContain('com.gentlemobile.live.CHANGED');
  expect(manifest).toContain('android:resource="@xml/gentle_agents_widget_info"');
  expect(manifest).not.toMatch(/uses-permission/);
  expect(fs.existsSync(path.resolve(MODULES, 'gentle-widget/android/src/main/res/xml/gentle_agents_widget_info.xml'))).toBe(true);
});

it('has its words in English and Spanish', () => {
  const names = (file: string) => [...read(file).matchAll(/<string name="([^"]+)"/g)].map((m) => m[1]).sort();
  const en = names('gentle-widget/android/src/main/res/values/gentle_widget_strings.xml');
  expect(en.length).toBeGreaterThan(0);
  expect(names('gentle-widget/android/src/main/res/values-es/gentle_widget_strings.xml')).toEqual(en);
});

it('reads the live updates where they write them', () => {
  const store = read('gentle-unifiedpush/android/src/main/java/com/gentlemobile/unifiedpush/LiveStore.kt');
  const widget = read('gentle-widget/android/src/main/java/com/gentlemobile/widget/AgentsWidget.kt');
  for (const shared of ['"gentle_live"', '"com.gentlemobile.live.CHANGED"', '"widget"']) {
    expect(store).toContain(shared);
    expect(widget).toContain(shared);
  }
});
