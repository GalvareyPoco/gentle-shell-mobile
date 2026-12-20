import { StyleSheet } from 'react-native';

import { terminalPage } from '../../terminal/page';
import { cssFamily, fontChoices, readFamily, setInterfaceFamily, withInterfaceFamily } from '../fonts';

afterEach(() => setInterfaceFamily(null));

describe('stored families', () => {
  it('pass only when the phone offers them, trimmed and in any case; hostile text never passes', () => {
    for (const bad of ['"; } body{display:none} /*', '</script><script>x</script>', 'sans-serif"; x', 'monospace\u0000', '__proto__', 'constructor']) {
      expect(readFamily('interface', bad)).toBeNull();
      expect(readFamily('code', bad)).toBeNull();
      expect(readFamily('terminal', bad)).toBeNull();
    }
    const family = fontChoices('code')[0];
    expect(readFamily('code', ` ${family.toUpperCase()} `)).toBe(family);
  });
});

describe('the terminal page’s family', () => {
  it('takes quotes and backslashes out, so a family cannot close its CSS string', () => {
    expect(cssFamily('a"b\\c')).toBe('"abc", monospace');
    expect(cssFamily('monospace')).toBe('monospace');
  });

  it('cannot end the page’s options script', () => {
    const page = terminalPage({ background: '#000000', foreground: '#ffffff', cursor: '#ffffff', selection: '#333333', fontSize: 13, fontFamily: cssFamily('</script><script>alert(1)</script>"') });
    const options = /<script type="application\/json" id="gn-options">([\s\S]*?)<\/script>/.exec(page);
    expect(options).not.toBeNull();
    expect(options![1]).not.toContain('</');
    expect((JSON.parse(options![1]) as { fontFamily: string }).fontFamily).toContain('script');
    expect(page.match(/<script/g)).toHaveLength(terminalPage().match(/<script/g)!.length);
  });
});

describe('the interface family', () => {
  it('wraps StyleSheet.create once, however often a family is set', () => {
    const original = StyleSheet.create;
    setInterfaceFamily('serif');
    const wrapped = StyleSheet.create;
    expect(wrapped).not.toBe(original);
    setInterfaceFamily('serif');
    setInterfaceFamily(null);
    setInterfaceFamily('casual');
    expect(StyleSheet.create).toBe(wrapped);
  });

  it('goes on text styles only, keeps a family and weight of their own, and leaves earlier styles alone', () => {
    setInterfaceFamily(null);
    const before = StyleSheet.create({ t: { fontSize: 10 } });
    setInterfaceFamily('casual');
    const s = StyleSheet.create({
      t: { fontSize: 12, fontWeight: '700', color: 'red' },
      mono: { fontSize: 12, fontFamily: 'monospace' },
      box: { width: 3, padding: 2 },
      colorOnly: { color: 'red' },
    });
    expect(s.t).toEqual({ fontSize: 12, fontWeight: '700', color: 'red', fontFamily: 'casual' });
    expect(s.mono.fontFamily).toBe('monospace');
    expect(s.box).toEqual({ width: 3, padding: 2 });
    expect((s.colorOnly as { fontFamily?: string }).fontFamily).toBeUndefined();
    expect((before.t as { fontFamily?: string }).fontFamily).toBeUndefined();
    expect(StyleSheet.flatten([s.t, { fontSize: 20 }])).toMatchObject({ fontFamily: 'casual', fontSize: 20 });
    expect(withInterfaceFamily({ a: { fontSize: 1 } }).a).toEqual({ fontSize: 1, fontFamily: 'casual' });
    setInterfaceFamily(null);
    expect((StyleSheet.create({ t: { fontSize: 1 } }).t as { fontFamily?: string }).fontFamily).toBeUndefined();
  });
});
