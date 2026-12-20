import { canvasNotice, designSlug, hostLabel, httpUrl, isLoopbackUrl, isWebUrl, loopbackUrl, samePage, typedAddress, withHost } from '../url';

describe('typedAddress (web_browsers.rs typed_address)', () => {
  it('gives a bare host https, and local servers http', () => {
    expect(typedAddress('  example.com/a?b=c  ')).toEqual({ ok: true, url: 'https://example.com/a?b=c' });
    expect(typedAddress('docs.rs')).toEqual({ ok: true, url: 'https://docs.rs' });
    for (const [typed, url] of [
      ['localhost:5173', 'http://localhost:5173'],
      ['localhost', 'http://localhost'],
      ['app.localhost:3000/x', 'http://app.localhost:3000/x'],
      ['127.0.0.1:8080', 'http://127.0.0.1:8080'],
      ['192.168.1.20:3000', 'http://192.168.1.20:3000'],
      ['[::1]:4000', 'http://[::1]:4000'],
    ]) {
      expect(typedAddress(typed)).toEqual({ ok: true, url });
    }
  });

  it('keeps an http(s) scheme as typed, lowercased', () => {
    expect(typedAddress('http://example.com')).toEqual({ ok: true, url: 'http://example.com' });
    expect(typedAddress('HTTPS://Example.com')).toEqual({ ok: true, url: 'https://Example.com' });
  });

  it('refuses every other scheme, naming it', () => {
    for (const [typed, scheme] of [
      ['file:///tmp/a', 'file'],
      ['content://com.android.contacts/x', 'content'],
      ['javascript:alert(1)', 'javascript'],
      ['intent://scan/#Intent;end', 'intent'],
      ['data:text/html,<p>x</p>', 'data'],
      ['FTP://example.com', 'ftp'],
      ['about:blank', 'about'],
      ['mailto:me@example.com', 'mailto'],
    ]) {
      expect(typedAddress(typed)).toEqual({ ok: false, reason: 'scheme', scheme });
    }
  });

  it('refuses what is no address', () => {
    for (const bad of ['', '   ', 'hello', 'see example.com', 'https://', 'http:///path', '--flag', '-x.com', '[::1]x', 'localhost:99999', 'localhost:', 'localhost:+80', 'https://exa mple.com']) {
      expect(typedAddress(bad)).toEqual({ ok: false, reason: 'invalid' });
    }
  });
});

describe('isWebUrl (web_browsers.rs is_web_url)', () => {
  it('takes plain http(s) URLs only', () => {
    expect(isWebUrl('http://127.0.0.1:5173/')).toBe(true);
    expect(isWebUrl('https://example.com/a?b=c#d')).toBe(true);
    for (const bad of ['https://', 'file:///etc/passwd', 'content://x', 'javascript:alert(1)', 'https://a b', 'ftp://x', 'about:blank']) expect(isWebUrl(bad)).toBe(false);
  });
});

describe('loopbackUrl and httpUrl (web.rs)', () => {
  it('finds a dev server URL in log lines', () => {
    expect(loopbackUrl('  ➜  Local:   http://localhost:5173/  ')).toBe('http://localhost:5173/');
    expect(loopbackUrl('\u001b[32mhttp://127.0.0.1:3000\u001b[0m')).toBe('http://127.0.0.1:3000');
    expect(loopbackUrl('ready on (http://localhost:8080)')).toBe('http://localhost:8080');
  });

  it('keeps paths and query strings, and an IPv6 host’s bracket', () => {
    expect(loopbackUrl('http://127.0.0.1:3000/app?tab=1,')).toBe('http://127.0.0.1:3000/app?tab=1');
    expect(loopbackUrl('https://[::1]:8443/login')).toBe('https://[::1]:8443/login');
    expect(loopbackUrl('[http://localhost:3000]')).toBe('http://localhost:3000');
  });

  it('takes the first URL of the output', () => {
    expect(loopbackUrl('local http://localhost:3000 network http://localhost:4000')).toBe('http://localhost:3000');
  });

  it('opens loopback hosts only', () => {
    expect(httpUrl('https://example.com/app')).toBe('https://example.com/app');
    expect(loopbackUrl('https://example.com/app')).toBeNull();
    expect(loopbackUrl('http://localhost.evil.com')).toBeNull();
    expect(loopbackUrl('http://user@localhost:3000')).toBeNull();
    expect(loopbackUrl('localhost:3000')).toBeNull();
    expect(loopbackUrl('http://')).toBeNull();
  });

  it('opens no page for a placeholder', () => {
    for (const text of ['listening on `http://localhost:${PORT}`', 'open http://localhost:PORT', 'http://127.0.0.1:%d']) expect(loopbackUrl(text)).toBeNull();
    expect(loopbackUrl('ready on http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('accepts a bare loopback host', () => {
    expect(loopbackUrl('http://localhost')).toBe('http://localhost');
    expect(loopbackUrl('http://[::1]/')).toBe('http://[::1]/');
  });
});

describe('isLoopbackUrl and withHost', () => {
  it('tells the machine’s own loopback addresses', () => {
    for (const url of ['http://localhost:3000/', 'http://127.0.0.1:5173', 'https://[::1]:8443/x', 'http://LOCALHOST/']) expect(isLoopbackUrl(url)).toBe(true);
    for (const url of ['https://example.com/', 'http://100.64.0.2:3000/', 'http://localhost.evil.com/']) expect(isLoopbackUrl(url)).toBe(false);
  });

  it('puts another host in place of the loopback one, keeping port, path, query and fragment', () => {
    expect(withHost('http://localhost:5173/app?x=1#top', '100.101.102.103')).toBe('http://100.101.102.103:5173/app?x=1#top');
    expect(withHost('http://127.0.0.1:4100/tok/d/login/', 'box.tail1234.ts.net')).toBe('http://box.tail1234.ts.net:4100/tok/d/login/');
    expect(withHost('https://[::1]:8443/login', 'box')).toBe('https://box:8443/login');
    // An IPv6 machine address gets its brackets.
    expect(withHost('http://localhost:3000', 'fd7a:115c:a1e0::1')).toBe('http://[fd7a:115c:a1e0::1]:3000');
  });
});

describe('samePage (web.rs same_page)', () => {
  it('matches scheme, host and port in any case, and the rest but a trailing slash', () => {
    expect(samePage('http://LocalHost:3000/', 'http://localhost:3000')).toBe(true);
    expect(samePage('http://localhost:3000/a', 'http://localhost:3000/A')).toBe(false);
    expect(samePage('http://localhost:3000/', 'https://localhost:3000/')).toBe(false);
  });
});

describe('the canvas notice (mod.rs canvas_notice)', () => {
  it('comes from Gentle Design’s messages, on the canvas server’s loopback URL only', () => {
    expect(canvasNotice('Design canvas: http://127.0.0.1:51234/tok/d/login/')).toEqual({ kind: 'open', url: 'http://127.0.0.1:51234/tok/d/login/', refreshed: false });
    expect(canvasNotice('Design canvas: http://localhost:4000/tok/\nThe browser could not be opened. Open the URL manually.')).toEqual({ kind: 'open', url: 'http://localhost:4000/tok/', refreshed: false });
    expect(canvasNotice('Design canvas refreshed: http://127.0.0.1:1/t/d/x/')).toEqual({ kind: 'open', url: 'http://127.0.0.1:1/t/d/x/', refreshed: true });
    expect(canvasNotice('Design canvas stopped.')).toEqual({ kind: 'stopped' });
    expect(canvasNotice('No design canvas is running.')).toBeNull();
    expect(canvasNotice('Design canvas: https://example.com/')).toBeNull();
    expect(canvasNotice('Design canvas: http://127.0.0.1:')).toBeNull();
  });

  it('is never a page on another host behind a loopback-looking prefix (user info)', () => {
    expect(canvasNotice('Design canvas: http://localhost:@evil.com/x')).toBeNull();
    expect(canvasNotice('Design canvas: http://127.0.0.1:1@evil.com/x')).toBeNull();
    expect(canvasNotice('Design canvas refreshed: http://localhost:4000@evil.com/d/login/')).toBeNull();
    expect(canvasNotice('Design canvas: http://127.0.0.1:4100/tok/d/login/')).toEqual({ kind: 'open', url: 'http://127.0.0.1:4100/tok/d/login/', refreshed: false });
  });

  it('names the design and the host as the header does', () => {
    expect(designSlug('http://127.0.0.1:1/tok/d/login/')).toBe('login');
    expect(designSlug('http://127.0.0.1:1/tok/')).toBeNull();
    expect(hostLabel('http://localhost:3000/app')).toBe('localhost:3000');
    expect(hostLabel('https://example.com/')).toBe('example.com');
  });
});
