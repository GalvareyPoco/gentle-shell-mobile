import { MemoryStorage } from '../../machines/store';
import { APPEARANCE_KEY, DEFAULT_APPEARANCE, loadAppearance, readAppearance, saveAppearance } from '../appearance';

const read = (o: string) => readAppearance(o) as { transparency: number; opacity: number };
it('reads broken and hostile stored glass values as the desktop does, and writes them rounded', async () => {
  for (const [json, t, o] of [
    ['{"transparency":1e999,"opacity":-1e999}', 0.6, 0], // 1e999 parses to Infinity: not finite -> default
    ['{"transparency":"0.2","opacity":"1"}', 0.6, 0],
    ['{"transparency":true,"opacity":[1]}', 0.6, 0],
    ['{"transparency":{"valueOf":1},"opacity":null}', 0.6, 0],
    ['{"transparency":99,"opacity":-5}', 1, 0],
    ['{"transparency":0.333333,"opacity":0.999}', 0.333333, 0.999],
    ['{"__proto__":{"transparency":0}}', 0.6, 0],
    ['[]', 0.6, 0], ['null', 0.6, 0], ['"x"', 0.6, 0], ['{', 0.6, 0],
    ['{"version":2}', 0.6, 0],
  ] as const) { const a = read(json); expect([json, a.transparency, a.opacity]).toEqual([json, t, o]); }
  const s = new MemoryStorage();
  await s.setItem(APPEARANCE_KEY, '{"transparency":5');
  expect(await loadAppearance(s)).toMatchObject({ transparency: 0.6, opacity: 0 });
  await saveAppearance(s, { ...DEFAULT_APPEARANCE, transparency: 0.005, opacity: 0.994 });
  expect(JSON.parse((await s.getItem(APPEARANCE_KEY))!)).toMatchObject({ version: 2, transparency: 0.01, opacity: 0.99 });
  expect(APPEARANCE_KEY).toBe('gentle-shell-mobile/appearance/v2');
});
