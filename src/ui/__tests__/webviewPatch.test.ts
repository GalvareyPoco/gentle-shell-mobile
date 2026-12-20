/* eslint-disable @typescript-eslint/no-require-imports -- Node built-ins, loaded only by this test */
const { readFileSync } = require('fs') as { readFileSync(path: string, encoding: 'utf8'): string };
const { join } = require('path') as { join(...parts: string[]): string };
/* eslint-enable @typescript-eslint/no-require-imports */
declare const __dirname: string;

const root = join(__dirname, '..', '..', '..');
const PATCH = 'patches/react-native-webview@14.0.1.patch';
const read = (path: string) => readFileSync(join(root, path), 'utf8');

/** The patch's hunks for one file. */
function fileDiff(patch: string, file: string): string {
  const parts = patch.split(/^diff --git /m);
  const part = parts.find((p) => p.split('\n')[0].includes(file));
  if (!part) throw new Error(`the patch does not touch ${file}`);
  return part;
}
const added = (diff: string) => diff.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'));
const removed = (diff: string) => diff.split('\n').filter((l) => l.startsWith('-') && !l.startsWith('---'));

describe('react-native-webview patch', () => {
  const patch = read(PATCH);

  it('makes Android refuse a navigation the JS handler did not answer in time (fail closed)', () => {
    const diff = fileDiff(patch, 'RNCWebViewClient.java');
    // The timeout branch: the old log and `return false` go, a refusal comes in.
    expect(removed(diff).join('\n')).toMatch(/defaulting to allow loading/);
    const plus = added(diff);
    expect(plus.some((l) => /defaulting to refuse loading/.test(l))).toBe(true);
    const timeout = diff.slice(diff.indexOf('SHOULD_OVERRIDE_URL_LOADING_TIMEOUT) {'));
    const branch = timeout.slice(0, timeout.indexOf('lockObject.wait'));
    expect(branch).toMatch(/^\+\s*return true;/m);
    expect(branch).not.toMatch(/^[ +]\s*return false;/m);
    // Interrupted while waiting: refused as well.
    const interrupted = diff.slice(diff.indexOf('catch (InterruptedException e)'));
    expect(interrupted.slice(0, interrupted.indexOf('}'))).toMatch(/^\+\s*return true;/m);
  });

  it('removes the Android download listener, so no page can start a download', () => {
    const diff = fileDiff(patch, 'RNCWebViewManagerImpl.kt');
    expect(removed(diff).some((l) => l.includes('webView.setDownloadListener(DownloadListener'))).toBe(true);
    expect(removed(diff).some((l) => l.includes('module.downloadFile('))).toBe(true);
    expect(added(diff).some((l) => /setDownloadListener|downloadFile|DownloadManager/.test(l))).toBe(false);
  });

  it('makes every Android WebView deny camera, microphone and other permission requests', () => {
    const diff = fileDiff(patch, 'RNCWebChromeClient.java');
    // onPermissionRequest now only denies; the upstream body (which granted camera or microphone
    // when the app held the permission) is never called.
    const head = 'public void onPermissionRequest(final PermissionRequest request) {';
    const start = diff.indexOf(head);
    expect(start).toBeGreaterThan(-1);
    const body = diff.slice(start + head.length);
    const end = body.search(/^[ +]\s*(public|private|protected) [^\n]*\(/m);
    expect(end).toBeGreaterThan(-1);
    const method = body.slice(0, end);
    expect(method).toMatch(/^\+\s*request\.deny\(\);/m);
    expect(method).not.toMatch(/^[ +].*(request\.grant|requestPermissions|permissionRequest\s*=)/m);
    expect(added(diff).some((l) => /request\.grant/.test(l))).toBe(false);
    expect(removed(diff)).toEqual([]);
  });

  it('makes every Android WebView deny geolocation, whatever permission the app holds', () => {
    const diff = fileDiff(patch, 'RNCWebChromeClient.java');
    const head = 'public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {';
    const start = diff.indexOf(head);
    expect(start).toBeGreaterThan(-1);
    // The method as the patched file has it: up to the next method declaration.
    const body = diff.slice(start + head.length);
    const end = body.search(/^[ +]\s*(public|private|protected) [^\n]*\(/m);
    expect(end).toBeGreaterThan(-1);
    const method = body.slice(0, end);
    expect(method).toMatch(/^\+\s*callback\.invoke\(origin, false, false\);/m);
    // Nothing in it grants, remembers the callback or asks the system.
    expect(method).not.toMatch(/^[ +].*(invoke\(origin, true|requestPermissions|geolocationPermissionCallback\s*=|checkSelfPermission)/m);
    // The upstream body is only renamed away, never called.
    expect(diff).toMatch(/^\+\s*private void upstreamOnGeolocationPermissionsShowPrompt\(String origin, GeolocationPermissions\.Callback callback\) \{/m);
    expect(added(diff).some((l) => /invoke\(origin, true/.test(l))).toBe(false);
    expect(removed(diff)).toEqual([]);
  });

  it('is recorded where pnpm applies it', () => {
    const recorded = `${read('package.json')}\n${read('pnpm-workspace.yaml')}`;
    expect(recorded).toContain(PATCH);
    expect(recorded).toMatch(/react-native-webview@14\.0\.1['"]?:\s*['"]?patches\/react-native-webview@14\.0\.1\.patch/);
    expect(read('pnpm-lock.yaml')).toMatch(/patchedDependencies:[\s\S]*react-native-webview@14\.0\.1/);
  });

  it('is documented', () => {
    const readme = read('patches/README.md');
    expect(readme).toContain('react-native-webview@14.0.1.patch');
    expect(readme).toMatch(/fail closed/i);
    expect(readme).toMatch(/download/i);
    expect(readme).toMatch(/request\.deny\(\)/);
    expect(readme).not.toMatch(/residual/i);
    expect(readme).toMatch(/callback\.invoke\(origin, false, false\)/);
    expect(readme).toMatch(/four/i);
  });
});
