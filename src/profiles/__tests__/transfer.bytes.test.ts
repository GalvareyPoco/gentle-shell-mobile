import { IMPORT_MAX_BYTES, parseProfileExport, utf8Length } from '../transfer';
declare const Buffer: { from(s: string, encoding: 'utf8'): { length: number } };
const ref = (s: string) => Buffer.from(s, 'utf8').length; // Buffer maps lone surrogates to U+FFFD (3 bytes)
describe('import byte limit', () => {
  it('matches Buffer incl lone surrogates and astral', () => {
    for (const s of ['', 'a', 'é', '€', '😀', '\ud800', '\udc00', 'a\ud800b', '\ud83d', '😀\ud83d', '\udc00😀', '\ud83d\ud83d\ude00']) expect(utf8Length(s)).toBe(ref(s));
  });
  const cases: [string, string, number][] = [['ascii', 'a', 1], ['2byte', 'é', 2], ['3byte', '€', 3], ['4byte', '😀', 4]];
  for (const [n, ch, w] of cases) {
    it(`boundary ${n}`, () => {
      const fill = (total: number) => { const k = Math.floor(total / w); return ch.repeat(k) + 'a'.repeat(total - k * w); };
      const ok = fill(IMPORT_MAX_BYTES), over = fill(IMPORT_MAX_BYTES + 1);
      expect(ref(ok)).toBe(65536); expect(ref(over)).toBe(65537);
      let m = ''; try { parseProfileExport(ok); } catch (e) { m = String((e as Error).message); }
      expect(m).not.toMatch(/bytes as UTF-8|65537/);
      expect(() => parseProfileExport(over)).toThrow(/65537 bytes/);
      // all-multibyte, exactly at the limit / one char over
    });
  }
  it('lone surrogates at the limit', () => {
    const s = '\ud800'.repeat(21845) + 'a'; // 65535+1 = 65536
    expect(ref(s)).toBe(65536); expect(() => parseProfileExport(s)).not.toThrow(/bytes as UTF-8/);
    expect(() => parseProfileExport(s + 'a')).toThrow(/65537 bytes/);
  });
  it('refuses before parse', () => {
    const spy = jest.spyOn(JSON, 'parse');
    expect(() => parseProfileExport('{'.repeat(65537))).toThrow(/65537 bytes/);
    expect(spy).not.toHaveBeenCalled(); spy.mockRestore();
  });
});
