import { LINK_MAX_LENGTH, checkLink, visibleLink } from '../ui/LinkSheet';

describe('checkLink', () => {
  it('a larger limit only when asked for (sign-in links); every other rule the same', () => {
    const long = `https://example.com/${'a'.repeat(5000)}`;
    expect(checkLink(long)).toEqual({ ok: false, reason: `The link is longer than ${LINK_MAX_LENGTH} characters.` });
    expect(checkLink(long, { maxLength: 8192 })).toEqual({ ok: true, url: long, host: 'example.com' });
    expect(checkLink(`https://example.com/${'a'.repeat(8200)}`, { maxLength: 8192 })).toEqual({ ok: false, reason: 'The link is longer than 8192 characters.' });
    expect(checkLink(`https://xn--pple-43d.com/${'a'.repeat(3000)}`, { maxLength: 8192 })).toMatchObject({ ok: false, reason: expect.stringMatching(/punycode/) });
    expect(checkLink(`https://user@example.com/${'a'.repeat(3000)}`, { maxLength: 8192 })).toMatchObject({ ok: false, reason: expect.stringMatching(/user name or password/) });
    expect(checkLink(`javascript:${'a'.repeat(3000)}`, { maxLength: 8192 })).toMatchObject({ ok: false });
  });

  it.each([
    ['https://example.com/docs?q=1#top', 'example.com'],
    ['http://localhost:8080/', 'localhost'],
    ['HTTPS://Example.COM', 'example.com'],
    ['https://192.168.1.10:3000/x', '192.168.1.10'],
    ['https://[::1]:8443/', '[::1]'],
    ['https://good.com/@user/path', 'good.com'],
    ['https://good.com?next=https://other.com', 'good.com'],
  ])('opens %j, going to %j', (url, host) => {
    expect(checkLink(url)).toEqual({ ok: true, url, host });
  });

  const refused: [string, string, RegExp][] = [
    ['another scheme', 'intent://scan/#Intent;scheme=zxing;end', /only http and https/i],
    ['javascript', 'javascript:alert(1)', /only http and https/i],
    ['file', 'file:///data/data/app/secret', /only http and https/i],
    ['no slashes', 'https:example.com', /only http and https/i],
    ['user and password', 'https://user:pass@example.com/', /user name or password/i],
    ['user only', 'https://good.com@evil.com/', /user name or password/i],
    ['backslash', 'https://evil.com\\@good.com', /backslash/i],
    ['IDN look-alike (Cyrillic а)', 'https://\u0430pple.com/', /plain ASCII/i],
    ['IDN punycode', 'https://xn--pple-43d.com/', /punycode/i],
    ['bidi override', 'https://example.com/\u202Egnp.exe', /plain ASCII/i],
    ['bidi isolate', 'https://\u2066example.com', /plain ASCII/i],
    ['zero-width space', 'https://exa\u200Bmple.com/', /plain ASCII/i],
    ['zero-width joiner', 'https://example.com/\u200D', /plain ASCII/i],
    ['BOM', '\uFEFFhttps://example.com/', /plain ASCII/i],
    ['C1 control', 'https://example.com/\u0085', /plain ASCII/i],
    ['C0 control', 'HTTPS:\n//evil', /plain ASCII/i],
    ['DEL', 'https://example.com/\u007f', /plain ASCII/i],
    ['space', 'https://example.com/a b', /plain ASCII/i],
    ['leading space', ' https://example.com/', /plain ASCII/i],
    ['too long', `https://example.com/${'a'.repeat(LINK_MAX_LENGTH)}`, /longer than 2048/i],
    ['empty host', 'https:///path', /host/i],
    ['bad host characters', 'https://exa_mple.com/', /host/i],
    ['percent in host', 'https://%65xample.com/', /host/i],
    ['bad port', 'https://example.com:99999/', /port/i],
  ];
  it.each(refused)('refuses %s with a reason', (_name, url, reason) => {
    const result = checkLink(url);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(reason);
  });

  it('accepts exactly LINK_MAX_LENGTH characters', () => {
    expect(LINK_MAX_LENGTH).toBe(2048);
    const base = 'https://example.com/';
    expect(checkLink(base + 'a'.repeat(LINK_MAX_LENGTH - base.length)).ok).toBe(true);
    expect(checkLink(base + 'a'.repeat(LINK_MAX_LENGTH - base.length + 1)).ok).toBe(false);
  });
});

describe('checkLink numeric hosts', () => {
  it.each(['http://2130706433', 'http://0177.0.0.1', 'http://0x7f.1', 'http://127.1', 'http://0xc0.0xa8.1.1/', 'http://[::ffff:127.0.0.1]'])(
    'refuses %j, a host the system reads as another address than the one shown',
    (url) => {
      const result = checkLink(url);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toMatch(/address/i);
    },
  );

  it.each([
    'http://1.2.3.4.5',
    'http://256.1.1.1',
    'http://1.2.3.04',
    'http://1.2.3.0x4',
    'http://example.0x1',
    'http://example.123',
    'http://[:::]',
    'http://[....]',
    'http://[1::2::3]',
    'http://[12345::]',
    'http://[1:2:3:4:5:6:7:8:9]',
    'http://[1:2:3:4:5:6:7]',
    'http://[::1.2.3]',
    'http://[::1.2.3.4.5]',
    'http://[1.2.3.4::]',
    'http://[::ffff:7f00:1]',
    'http://[::127.0.0.1]',
    'http://[]',
    'http://[fe80::1%25eth0]',
  ])('refuses %j', (url) => {
    expect(checkLink(url).ok).toBe(false);
  });

  it.each([
    ['http://192.168.1.1', '192.168.1.1'],
    ['http://1.2.3.4:8080', '1.2.3.4'],
    ['http://0.0.0.0/', '0.0.0.0'],
    ['http://255.255.255.255/', '255.255.255.255'],
    ['http://[::1]:8080/', '[::1]'],
    ['http://[2001:db8::1]/', '[2001:db8::1]'],
    ['http://[2001:DB8:0:0:0:0:0:1]/', '[2001:db8:0:0:0:0:0:1]'],
    ['http://[64:ff9b::192.0.2.33]/', '[64:ff9b::192.0.2.33]'],
    ['http://[::]/', '[::]'],
    ['http://0x7f.example/', '0x7f.example'],
    ['http://123abc.example/', '123abc.example'],
  ])('opens %j, going to %j', (url, host) => {
    expect(checkLink(url)).toEqual({ ok: true, url, host });
  });
});

describe('visibleLink', () => {
  it('shows hidden and non-ASCII characters as escapes', () => {
    expect(visibleLink('https://e.com/\u202Egnp.exe')).toEqual({ text: 'https://e.com/\\u{202E}gnp.exe', cut: null });
    expect(visibleLink('HTTPS:\n//evil')).toEqual({ text: 'HTTPS:\\u{A}//evil', cut: null });
    expect(visibleLink(' https://example.com/')).toEqual({ text: ' https://example.com/', cut: null });
  });

  it('escapes a lone surrogate where it stands, whatever the regex engine does', () => {
    expect(visibleLink('a\udc00b').text).toBe('a\\u{DC00}b');
    expect(visibleLink('a\udc00\udc00').text).toBe('a\\u{DC00}\\u{DC00}');
    expect(visibleLink('x\ud800').text).toBe('x\\u{D800}');
    expect(visibleLink('\u{1F600}').text).toBe('\\u{1F600}');
  });

  it('never cuts between the two halves of one character', () => {
    const url = 'x'.repeat(LINK_MAX_LENGTH - 1) + '\u{1F600}' + 'tail';
    const shown = visibleLink(url);
    expect(shown.text).toBe('x'.repeat(LINK_MAX_LENGTH - 1));
    expect(shown.cut).toBe(`Cut here: 6 more characters not shown (${url.length} in all).`);
  });

  it('escapes the ellipsis, so a link cannot imitate the cut notice', () => {
    const fake = 'javascript:alert(1)\u2026 (5000 characters)';
    expect(visibleLink(fake)).toEqual({ text: 'javascript:alert(1)\\u{2026} (5000 characters)', cut: null });
  });

  it('cuts a long link after LINK_MAX_LENGTH characters and says so apart from the escaped text', () => {
    const long = visibleLink('h'.repeat(5000));
    expect(long.text).toBe('h'.repeat(LINK_MAX_LENGTH));
    expect(long.cut).toBe(`Cut here: 2952 more characters not shown (5000 in all).`);
    // The cut falls before escaping: an escape is never split.
    const wide = visibleLink('\u200B'.repeat(LINK_MAX_LENGTH + 1));
    expect(wide.text).toBe('\\u{200B}'.repeat(LINK_MAX_LENGTH));
    expect(wide.cut).toMatch(/1 more characters not shown/);
    expect(visibleLink('h'.repeat(LINK_MAX_LENGTH)).cut).toBeNull();
  });
});
