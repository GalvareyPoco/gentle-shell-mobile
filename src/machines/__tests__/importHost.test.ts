import { isTailnetHost, planImport } from '../importHost';

describe('planImport', () => {
  it('takes tailnet entries and lists the ones this phone cannot reach, with why', () => {
    const plan = planImport([
      { name: 'Laptop', host: 'laptop', port: 47471, fingerprint: 'tailscale://laptop:47471' },
      { name: 'Build box', host: 'build.tail1.ts.net', port: 47999, fingerprint: 'ts://build.tail1.ts.net:47999' },
      { name: 'Mini', host: '100.64.0.3', port: 47470, fingerprint: 'SHA256:paired-over-the-tailnet' },
      { name: 'VPS', host: 'me@vps', port: 22, fingerprint: 'ssh://me@vps' },
      { name: 'Tail SSH', host: 'me@pi.tail1.ts.net', port: 22, fingerprint: 'ssh://me@pi.tail1.ts.net' },
      { name: 'Studio', host: '192.168.1.9', port: 47470, fingerprint: 'SHA256:abcdef' },
      { name: 'This machine', host: '', port: 0, fingerprint: 'local://this-machine' },
      { name: 'Broken', host: 'x', port: 1, fingerprint: 'tailscale://' },
      'not a machine',
    ]);
    expect(plan.reachable).toEqual([
      { name: 'Laptop', host: 'laptop', port: 47471 },
      { name: 'Build box', host: 'build.tail1.ts.net', port: 47999 },
      // Paired, but at a tailnet address: reached there on the relay's tailnet port.
      { name: 'Mini', host: '100.64.0.3', port: 47471 },
    ]);
    expect(plan.unreachable).toEqual([
      { name: 'VPS', reason: 'Reached over SSH; this phone connects over the tailnet only.' },
      { name: 'Tail SSH', reason: 'Reached over SSH; this phone connects over the tailnet only.' },
      { name: 'Studio', reason: 'Paired at an address outside the tailnet; this phone connects over the tailnet only.' },
      { name: 'Broken', reason: 'Its tailnet address could not be read.' },
    ]);
  });

  it('knows tailnet addresses and MagicDNS names', () => {
    expect(isTailnetHost('100.64.0.1')).toBe(true);
    expect(isTailnetHost('100.127.255.254')).toBe(true);
    expect(isTailnetHost('100.128.0.1')).toBe(false);
    expect(isTailnetHost('192.168.1.9')).toBe(false);
    expect(isTailnetHost('fd7a:115c:a1e0::1')).toBe(true);
    expect(isTailnetHost('box.tail1234.ts.net')).toBe(true);
    expect(isTailnetHost('example.com')).toBe(false);
  });
});
