import { machineFromDeepLink, parseMachineLink } from '../links';

const FP = `SHA256:${'A'.repeat(43)}`;
const CODE = 'AbC-_123xyzAbC-_123xyz';
const pair = (query: string) => `gentle-shell://pair?${query}`;
const VALID = pair(`v=1&host=studio.local&port=47470&code=${CODE}&fp=${FP}`);

describe('parseMachineLink: tailnet addresses', () => {
  it.each([
    ['tailscale://build-box', 'build-box', 47471],
    ['tailscale://build-box.tail1234.ts.net:47471', 'build-box.tail1234.ts.net', 47471],
    ['tailscale://studio.tail1234.ts.net:9000', 'studio.tail1234.ts.net', 9000],
    ['ts://Build.Tail1234.ts.net:7297/', 'build.tail1234.ts.net', 7297],
    ['tailscale://100.64.0.7', '100.64.0.7', 47471],
    ['tailscale://[fd7a:115c:a1e0::7]:9', 'fd7a:115c:a1e0::7', 9],
    ['  tailscale://box:1234 \n', 'box', 1234],
    ['studio.tail1234.ts.net', 'studio.tail1234.ts.net', 47471],
    ['studio.tail1234.ts.net:8080', 'studio.tail1234.ts.net', 8080],
    // A bare Tailscale IPv4 address (100.64.0.0/10), as `tailscale ip -4` prints it.
    ['100.64.0.1:47471', '100.64.0.1', 47471],
    ['100.64.0.7', '100.64.0.7', 47471],
  ])('%j is a tailnet address', (text, host, port) => {
    expect(parseMachineLink(text)).toEqual({ kind: 'tailnet', host, port, from: 'address' });
  });

  it('reads the phone web address as its machine at the default port, saying so', () => {
    expect(parseMachineLink('https://studio.tail1234.ts.net/')).toEqual({
      kind: 'tailnet',
      host: 'studio.tail1234.ts.net',
      port: 47471,
      from: 'web',
    });
    expect(parseMachineLink('https://Studio.tail1234.ts.net:8443/x/y?z=1#f')).toEqual({
      kind: 'tailnet',
      host: 'studio.tail1234.ts.net',
      port: 47471,
      from: 'web',
    });
    expect(parseMachineLink('https://studio.tail1234.ts.net')).toMatchObject({ kind: 'tailnet', from: 'web' });
  });
});

describe('parseMachineLink: pairing links, as pairing.rs parses them', () => {
  it('reads a valid link', () => {
    expect(parseMachineLink(VALID)).toEqual({
      kind: 'pairing',
      host: 'studio.local',
      port: 47470,
      code: CODE,
      fingerprint: FP,
    });
  });

  it('accepts the fields in any order and an IPv6 host', () => {
    expect(parseMachineLink(pair(`fp=${FP}&code=${CODE}&port=1&host=fd7a::1&v=1`))).toMatchObject({
      kind: 'pairing',
      host: 'fd7a::1',
      port: 1,
    });
  });

  it.each([
    ['a missing version', `host=h&port=1&code=${CODE}&fp=${FP}`],
    ['another version', `v=2&host=h&port=1&code=${CODE}&fp=${FP}`],
    ['a missing host', `v=1&port=1&code=${CODE}&fp=${FP}`],
    ['a missing port', `v=1&host=h&code=${CODE}&fp=${FP}`],
    ['a missing code', `v=1&host=h&port=1&fp=${FP}`],
    ['a missing fingerprint', `v=1&host=h&port=1&code=${CODE}`],
    ['an empty host', `v=1&host=&port=1&code=${CODE}&fp=${FP}`],
    ['a host with a slash', `v=1&host=h/x&port=1&code=${CODE}&fp=${FP}`],
    ['port 0', `v=1&host=h&port=0&code=${CODE}&fp=${FP}`],
    ['port 65536', `v=1&host=h&port=65536&code=${CODE}&fp=${FP}`],
    ['a word port', `v=1&host=h&port=http&code=${CODE}&fp=${FP}`],
    ['an empty code', `v=1&host=h&port=1&code=&fp=${FP}`],
    ['a code outside base64url', `v=1&host=h&port=1&code=ab+c&fp=${FP}`],
    ['a fingerprint without SHA256:', `v=1&host=h&port=1&code=${CODE}&fp=${'A'.repeat(43)}`],
    ['a short fingerprint', `v=1&host=h&port=1&code=${CODE}&fp=SHA256:${'A'.repeat(42)}`],
    ['a long fingerprint', `v=1&host=h&port=1&code=${CODE}&fp=SHA256:${'A'.repeat(44)}`],
    ['a padded fingerprint', `v=1&host=h&port=1&code=${CODE}&fp=SHA256:${'A'.repeat(43)}=`],
    ['a fingerprint with stray bits', `v=1&host=h&port=1&code=${CODE}&fp=SHA256:${'A'.repeat(42)}B`],
    ['an unknown field', `v=1&host=h&port=1&code=${CODE}&fp=${FP}&x=1`],
    ['a repeated field', `v=1&v=1&host=h&port=1&code=${CODE}&fp=${FP}`],
    ['a field without =', `v=1&host=h&port=1&code=${CODE}&fp=${FP}&flag`],
  ])('refuses %s, without repeating the link', (_why, query) => {
    const result = parseMachineLink(pair(query));
    expect(result).toEqual({ kind: 'unknown', reason: 'bad-pairing-link', preview: null });
  });

  it('decodes the fingerprint digest exactly (a clean last character passes)', () => {
    expect(
      parseMachineLink(pair(`v=1&host=h&port=1&code=${CODE}&fp=SHA256:${'A'.repeat(42)}E`)),
    ).toMatchObject({ kind: 'pairing' });
  });
});

describe('parseMachineLink: anything else', () => {
  it.each([
    '',
    '   ',
    'hello',
    'build-box',
    'build-box:47471',
    // Bare IPv4 outside Tailscale's 100.64.0.0/10.
    '100.63.255.255',
    '100.128.0.1:47471',
    // The first octet must be 100; other spellings and ports are refused.
    '101.64.0.1',
    '99.100.0.1',
    '100.64.0.1@evil.com',
    '0x64400001',
    '1681915905',
    '100.64.0.1:0',
    '100.64.0.1:65536',
    '::ffff:100.64.0.1',
    '\uff11\uff10\uff10.\uff16\uff14.\uff10.\uff11',
    '192.168.1.20:47471',
    '10.0.0.2',
    '100.64.0',
    '100.64.0.256',
    '100.064.0.1',
    '100.64.0.1.5',
    'https://example.com/',
    'http://studio.tail1234.ts.net/',
    'https://evil.ts.net.example.com/',
    'evil.ts.net.example.com',
    'tailscale://evil.ts.net.example.com/../x',
    'https://ts.net/',
    'https://tail1234.ts.net/',
    'ts.net',
    'https://user:pass@studio.tail1234.ts.net/',
    'https://studio.tail1234.ts.net@evil.example.com/',
    'tailscale://me@box',
    'tailscale://box:0',
    'tailscale://box;ls',
    'tailscale://',
    'javascript:alert(1)',
    'JavaScript://studio.tail1234.ts.net/%0aalert(1)',
    'file:///data/data/com.gentlemobile.app/secret',
    'intent://scan/#Intent;scheme=zxing;end',
    'data:text/html,<b>x</b>',
    'gentlemobile://add?address=tailscale%3A%2F%2Fbox',
    'GENTLE-SHELL://pair?v=1',
    'studio.tail1234.ts.net\u0000',
    'tailscale://box\u0007',
    'tailscale://box\u202e',
  ])('%j is unknown', (text) => {
    expect(parseMachineLink(text).kind).toBe('unknown');
  });

  it('never throws, whatever it is given', () => {
    const inputs: unknown[] = [
      undefined,
      null,
      42,
      {},
      'x'.repeat(100_000),
      `tailscale://${'a'.repeat(5000)}`,
      `${'a.'.repeat(3000)}ts.net`,
      pair('&'.repeat(5000)),
      '%E0%A4%A',
      '\ud800',
    ];
    for (const input of inputs) {
      expect(() => parseMachineLink(input as string)).not.toThrow();
      expect(parseMachineLink(input as string).kind).toBe('unknown');
    }
  });

  it('shows unknown text as a short, printable preview', () => {
    const long = parseMachineLink(`hello\u0000\u001b[31mworld ${'y'.repeat(500)}`);
    expect(long.kind).toBe('unknown');
    if (long.kind !== 'unknown') return;
    expect(long.reason).toBe('not-a-machine');
    expect(long.preview).not.toBeNull();
    expect(long.preview!.length).toBeLessThanOrEqual(81);
    expect(long.preview!.startsWith('hello')).toBe(true);
    expect(long.preview).toMatch(/…$/);
    expect(/[\u0000-\u001f\u007f]/.test(long.preview!)).toBe(false);
  });

  it('keeps no preview of a text too long to be a link', () => {
    expect(parseMachineLink('x'.repeat(5000))).toEqual({ kind: 'unknown', reason: 'too-long', preview: null });
  });
});

describe('machineFromDeepLink', () => {
  it('reads our own add link', () => {
    expect(machineFromDeepLink('gentlemobile://add?address=tailscale%3A%2F%2Fstudio.tail1234.ts.net%3A47471')).toEqual({
      kind: 'tailnet',
      host: 'studio.tail1234.ts.net',
      port: 47471,
      from: 'address',
    });
    expect(machineFromDeepLink('gentlemobile://add?address=studio.tail1234.ts.net')).toMatchObject({
      kind: 'tailnet',
      host: 'studio.tail1234.ts.net',
    });
  });

  it('reads a bare Tailscale IP, as the link opened on the iOS simulator had it', () => {
    expect(machineFromDeepLink('gentlemobile://add?address=100.64.0.1:47471')).toEqual({
      kind: 'tailnet',
      host: '100.64.0.1',
      port: 47471,
      from: 'address',
    });
    expect(machineFromDeepLink('gentlemobile://add?address=192.168.1.20:47471').kind).toBe('unknown');
  });

  it('never takes a pairing link (only a scan or a paste does)', () => {
    expect(machineFromDeepLink(`gentlemobile://add?address=${encodeURIComponent(VALID)}`)).toEqual({
      kind: 'unknown',
      reason: 'not-a-machine',
      preview: null,
    });
  });

  it.each([
    'gentlemobile://add',
    'gentlemobile://add?',
    'gentlemobile://add?address=',
    'gentlemobile://add?address=%E0%A4%A',
    'gentlemobile://add?address=a&address=b',
    'gentlemobile://add?address=tailscale%3A%2F%2Fbox&next=https%3A%2F%2Fevil.com',
    'gentlemobile://remove?address=tailscale%3A%2F%2Fbox',
    'gentle-shell://add?address=tailscale%3A%2F%2Fbox',
    'tailscale://box',
    'https://studio.tail1234.ts.net/',
    'gentlemobile://add?address=javascript%3Aalert(1)',
  ])('%j is not a machine', (url) => {
    expect(machineFromDeepLink(url).kind).toBe('unknown');
  });

  it('never throws', () => {
    for (const url of [undefined, null, 3, `gentlemobile://add?address=${'%'.repeat(9000)}`]) {
      expect(() => machineFromDeepLink(url as string)).not.toThrow();
    }
  });
});
