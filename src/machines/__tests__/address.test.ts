import { DEFAULT_PORT, parseAddress } from '../address';

describe('parseAddress', () => {
  it.each([
    ['tailscale://workstation', { host: 'workstation', port: DEFAULT_PORT }],
    ['ts://laptop', { host: 'laptop', port: DEFAULT_PORT }],
    ['ts://laptop:5000', { host: 'laptop', port: 5000 }],
    ['workstation', { host: 'workstation', port: DEFAULT_PORT }],
    ['  Box.tail1234.ts.net  ', { host: 'box.tail1234.ts.net', port: DEFAULT_PORT }],
    ['100.101.102.103:47471', { host: '100.101.102.103', port: 47471 }],
    ['workstation:8080', { host: 'workstation', port: 8080 }],
    ['[fd7a:115c:a1e0::1]:9000', { host: 'fd7a:115c:a1e0::1', port: 9000 }],
  ])('accepts %s', (input, expected) => {
    expect(parseAddress(input)).toEqual(expected);
  });

  it('defaults to port 47471', () => {
    expect(DEFAULT_PORT).toBe(47471);
  });

  it.each([
    '',
    '   ',
    'ts://',
    'tailscale://',
    'http://workstation',
    'workstation:',
    'workstation:abc',
    'workstation:0',
    'workstation:65536',
    'two words',
    '-bad-',
    'bad..host',
    'host/path',
    'user@host',
    '[not-ipv6]',
  ])('rejects %p', (input) => {
    expect(parseAddress(input)).toBeNull();
  });
});
