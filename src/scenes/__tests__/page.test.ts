import { KIT_JS } from '../kit.generated';
import { SCENE_CSP, SCENE_RUNTIME_JS, sceneCall, scenePage } from '../page';
import { PAGE_DEFAULTS } from '../testing/sceneHarness';

const CODE = "SCENES.dots = { draw(g, t) { g.circle(10, 10, 4, g.theme.accent); } };";
const page = () => scenePage({ ...PAGE_DEFAULTS, name: 'dots', code: CODE })!;
const scripts = (html: string) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

describe('scenePage', () => {
  it('declares a policy with nothing but inline script and style (and data: fonts), before any script', () => {
    const html = page();
    const meta = `<meta http-equiv="Content-Security-Policy" content="${SCENE_CSP}">`;
    expect(html).toContain(meta);
    expect(html.indexOf(meta)).toBeLessThan(html.indexOf('<script'));
    expect(SCENE_CSP).toBe(
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src data:; frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri 'none'",
    );
    expect(SCENE_CSP).not.toMatch(/unsafe-eval|https?:|\*|blob:/);
    // data: only for fonts.
    expect(SCENE_CSP.split('; ').filter((d) => d.includes('data:'))).toEqual(['font-src data:']);
  });

  it('loads nothing from outside: no src, href, link, image, frame or base', () => {
    expect(page()).not.toMatch(/\ssrc=|\shref=|<link|<img|<iframe|<base|<object|<embed|<form/i);
  });

  it('is a full-screen transparent canvas', () => {
    const html = page();
    expect(html).toContain('<canvas id="scene"></canvas>');
    expect(html).toContain('html,body{margin:0;height:100%;background:transparent;overflow:hidden}');
    expect(html).toContain('canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}');
  });

  it('runs the runtime first, then the limits, the kit unmodified and the scene in its own block', () => {
    const [runtime, limits, kit, scene] = scripts(page());
    expect(runtime).toBe(`(function(){${SCENE_RUNTIME_JS}})();`);
    expect(limits).toBe('const __MAX_SHAPES = 12000, __MAX_POINTS = 131072;');
    expect(kit).toBe(KIT_JS);
    expect(scene).toBe(`{${CODE}\n}`);
    expect(scripts(page())).toHaveLength(4);
  });

  it('hands the runtime its settings as inert JSON, with < escaped', () => {
    const html = scenePage({ ...PAGE_DEFAULTS, code: CODE, fontFamily: '"</script><script>alert(1)</script>"', theme: { bg: '</script>' } })!;
    const json = /<script type="application\/json" id="gn-scene">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(json).not.toContain('<');
    const settings = JSON.parse(json);
    expect(settings).toMatchObject({ name: 'test', motion: 'smooth', moving: true, speed: 1, cell: 22, fontFamily: '"</script><script>alert(1)</script>"', theme: { bg: '</script>' } });
    expect(scripts(html)).toHaveLength(4);
  });

  it('says on which line of the page the scene file starts', () => {
    const html = page();
    const { sceneLine } = JSON.parse(/id="gn-scene">([\s\S]*?)<\/script>/.exec(html)![1]);
    expect(html.split('\n')[sceneLine - 1]).toBe(`<script>{${CODE}`);
  });

  it('refuses a scene that would end its script or open a comment', () => {
    for (const code of ["const s = '</script><script>alert(1)';", 'const s = "</SCRIPT>";', 'const s = "<!--";']) expect(scenePage({ ...PAGE_DEFAULTS, code })).toBeNull();
  });
});

describe('sceneCall', () => {
  it('is the one way in: window.__gn with a set message', () => {
    expect(sceneCall({ type: 'set', motion: 'calm', moving: false })).toBe('window.__gn && window.__gn({"type":"set","motion":"calm","moving":false});true;');
  });
});
