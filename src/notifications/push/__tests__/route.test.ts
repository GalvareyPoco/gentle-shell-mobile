import { changeState, dedupeKey, defaultWebAddress, phoneWebAddress, tapOfPushLink } from '../route';
import { machineView } from '../../../testing/notifications/push/fakes';

describe('phoneWebAddress', () => {
  it.each([
    ['https://box.tail1.ts.net/', 'https://box.tail1.ts.net/'],
    ['https://box.tail1.ts.net', 'https://box.tail1.ts.net/'],
    ['  https://Box.Tail1.ts.net/some/path?x#y ', 'https://box.tail1.ts.net/'],
    ['https://box.tail1.ts.net:8443/', 'https://box.tail1.ts.net:8443/'],
  ])('takes %s as %s', (input, out) => {
    expect(phoneWebAddress(input)).toBe(out);
  });

  it.each(['http://box.tail1.ts.net/', 'box.tail1.ts.net', 'https://me@box.tail1.ts.net/', 'https://box.tail1.ts.net:0/', 'https://box.tail1.ts.net:99999/', 'https:///x', 'https://bad host/', '', 'https://[::1]/'])('refuses %j', (input) => {
    expect(phoneWebAddress(input)).toBeNull();
  });
});

describe('defaultWebAddress', () => {
  it('is the machine’s MagicDNS name over https', () => {
    expect(defaultWebAddress({ host: 'box.tail1.ts.net' })).toBe('https://box.tail1.ts.net/');
    expect(defaultWebAddress({ host: 'box.tail1.ts.net.' })).toBe('https://box.tail1.ts.net/');
  });

  it('is unknown for a tailnet IP or a short name', () => {
    expect(defaultWebAddress({ host: '100.101.102.103' })).toBeNull();
    expect(defaultWebAddress({ host: 'box' })).toBeNull();
  });
});

describe('tapOfPushLink', () => {
  const machines = [machineView('m1', 'box.tail1.ts.net'), machineView('m2', 'lab.tail1.ts.net', { via: 'box' })];

  it('reads the host itself (`this`) as the machine the subscription went to', () => {
    expect(tapOfPushLink('gentlemobile://push?via=m1&machine=this&session=s1&title=Fix', machines)).toEqual({ machineId: 'm1', sessionId: 's1', title: 'Fix' });
  });

  it('reads a machine the host lists by its tailnet address', () => {
    expect(tapOfPushLink('gentlemobile://push?via=m1&machine=tailscale%3A%2F%2FLAB.tail1.ts.net%3A47471&session=s2&title=', machines)).toEqual({ machineId: 'm2', sessionId: 's2', title: '' });
  });

  it.each([
    ['another scheme', 'other://push?via=m1&machine=this&session=s1'],
    ['the add link', 'gentlemobile://add?address=box'],
    ['a machine not on this phone', 'gentlemobile://push?via=gone&machine=this&session=s1'],
    ['a listed machine this phone lacks', 'gentlemobile://push?via=m1&machine=tailscale%3A%2F%2Fnope.tail1.ts.net%3A47471&session=s1'],
    ['no session', 'gentlemobile://push?via=m1&machine=this'],
    ['a session id too long', `gentlemobile://push?via=m1&machine=this&session=${'a'.repeat(600)}`],
    ['a broken escape', 'gentlemobile://push?via=m1&machine=this&session=%E0%A4%A'],
  ])('ignores %s', (_name, url) => {
    expect(tapOfPushLink(url, machines)).toBeNull();
  });
});

describe('dedupeKey', () => {
  it('is the session and the state the server names in its payload', () => {
    expect(dedupeKey('s1', changeState('needs-you'))).toBe('s1|waiting');
    expect(dedupeKey('s1', changeState('failed'))).toBe('s1|error');
    expect(dedupeKey('s1', changeState('finished'))).toBe('s1|idle');
  });
});
