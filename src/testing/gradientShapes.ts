// Android's RadialGradient throws, killing the app, on a gradient-filled shape with no size; this
// scans the sources for such shapes.

import * as ts from 'typescript';

export type Scan = { shapes: number; problems: string[] };

/**
 * Every JSX element in `code` filled with a gradient (`fill` a `url(…)` string, a template literal
 * with `url(`, or a name the file binds to either) must have a static size (a circle an `r` > 0, or
 * one its soft-glow function clamps with `softR`; a rect `width` and `height`; an ellipse `rx` and
 * `ry`, each > 0 when known), and an animated circle's animated-props function must call `softR`
 * (directly or through the file's own functions). Every gradient needs at least two stops. Read
 * with the TypeScript compiler.
 */
export function gradientShapeProblems(file: string, code: string): Scan {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const all = (n: ts.Node, f: (n: ts.Node) => void) => {
    f(n);
    n.forEachChild((c) => all(c, f));
  };
  const bindings: ts.VariableDeclaration[] = [];
  const functions = new Map<string, ts.Node>();
  all(sf, (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      bindings.push(n);
      if (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) functions.set(n.name.text, n.initializer);
    }
    if (ts.isFunctionDeclaration(n) && n.name && n.body) functions.set(n.name.text, n);
  });
  /** The scope a node lives in: its nearest enclosing function, or the file. */
  const scopeOf = (n: ts.Node): ts.Node => {
    for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return p;
    return sf;
  };
  const within = (inner: ts.Node, outer: ts.Node) => inner.pos >= outer.pos && inner.end <= outer.end;
  /** What `id` is bound to in this file: the innermost declaration of its name whose scope holds the use. */
  const bound = (id: ts.Identifier): ts.Expression | undefined => {
    let best: ts.VariableDeclaration | undefined;
    for (const d of bindings) {
      if ((d.name as ts.Identifier).text !== id.text || !within(id, scopeOf(d))) continue;
      if (!best || within(scopeOf(d), scopeOf(best))) best = d;
    }
    return best?.initializer;
  };
  const bare = (e: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)) e = e.expression;
    return e;
  };
  const isUrl = (e: ts.Expression | undefined, depth = 0): boolean => {
    if (!e || depth > 8) return false;
    e = bare(e);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text.trim().startsWith('url(');
    if (ts.isTemplateExpression(e)) return e.getText(sf).includes('url(');
    if (ts.isConditionalExpression(e)) return isUrl(e.whenTrue, depth + 1) || isUrl(e.whenFalse, depth + 1);
    if (ts.isIdentifier(e)) return isUrl(bound(e), depth + 1);
    return false;
  };
  /** A number the file fixes for `e` (a literal, a negated one, or a name bound to one), or undefined. */
  const numberOf = (e: ts.Expression | undefined, depth = 0): number | undefined => {
    if (!e || depth > 8) return undefined;
    e = bare(e);
    if (ts.isNumericLiteral(e)) return Number(e.text);
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return parseFloat(e.text);
    if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.MinusToken) {
      const v = numberOf(e.operand, depth + 1);
      return v === undefined ? undefined : -v;
    }
    if (ts.isIdentifier(e)) return numberOf(bound(e), depth + 1);
    return undefined;
  };
  /** Whether `node` calls `softR`, itself or through a function of this file it calls. */
  const callsSoftR = (node: ts.Node, seen = new Set<ts.Node>()): boolean => {
    if (seen.has(node)) return false;
    seen.add(node);
    let found = false;
    all(node, (n) => {
      if (found || !ts.isCallExpression(n) || !ts.isIdentifier(n.expression)) return;
      if (n.expression.text === 'softR') found = true;
      else {
        const fn = functions.get(n.expression.text);
        if (fn && callsSoftR(fn, seen)) found = true;
      }
    });
    return found;
  };
  const valueOf = (a: ts.JsxAttribute | undefined): ts.Expression | undefined => {
    const init = a?.initializer;
    if (!init) return undefined;
    if (ts.isStringLiteral(init)) return init;
    return ts.isJsxExpression(init) ? init.expression : undefined;
  };
  const problems: string[] = [];
  let shapes = 0;
  all(sf, (n) => {
    if (!ts.isJsxSelfClosingElement(n) && !ts.isJsxElement(n)) return;
    const open = ts.isJsxElement(n) ? n.openingElement : n;
    const tag = open.tagName.getText(sf);
    const attrs = new Map<string, ts.JsxAttribute>();
    for (const a of open.attributes.properties) if (ts.isJsxAttribute(a)) attrs.set(a.name.getText(sf), a);
    if (/(Radial|Linear)Gradient$/.test(tag) && ts.isJsxElement(n)) {
      const stops = n.children.filter((c) => (ts.isJsxSelfClosingElement(c) ? c : ts.isJsxElement(c) ? c.openingElement : null)?.tagName.getText(sf) === 'Stop').length;
      if (stops < 2) problems.push(`${file}: a ${tag} with ${stops} stops`);
    }
    if (!attrs.has('fill') || !isUrl(valueOf(attrs.get('fill')))) return;
    shapes++;
    /** Present, and above 0 when the file fixes its value. */
    const sized = (name: string) => {
      const a = attrs.get(name);
      if (!a || !a.initializer) return false;
      const v = numberOf(valueOf(a));
      return v === undefined || (Number.isFinite(v) && v > 0);
    };
    const kind = /Circle$/.test(tag) ? 'circle' : /Ellipse$/.test(tag) ? 'ellipse' : /Rect$/.test(tag) ? 'rect' : null;
    if (kind === 'circle') {
      const r = valueOf(attrs.get('r'));
      const v = numberOf(r);
      // A radius the file fixes is above 0; one it computes goes through softR.
      const ok = v !== undefined ? Number.isFinite(v) && v > 0 : !!r && callsSoftR(r);
      if (!ok) problems.push(`${file}: <${tag}> without a static size`);
      const animatedAttr = attrs.get('animatedProps');
      if (animatedAttr) {
        let props = valueOf(animatedAttr);
        if (props && ts.isIdentifier(bare(props))) props = bound(bare(props) as ts.Identifier);
        const fn = props && ts.isCallExpression(bare(props)) && /useAnimatedProps$/.test((bare(props) as ts.CallExpression).expression.getText(sf)) ? (bare(props) as ts.CallExpression).arguments[0] : undefined;
        if (!fn || !callsSoftR(fn)) problems.push(`${file}: <${tag}> animated without softR`);
      }
    } else if (kind === 'ellipse') {
      if (!sized('rx') || !sized('ry')) problems.push(`${file}: <${tag}> without a static size`);
    } else if (kind === 'rect') {
      if (!sized('width') || !sized('height')) problems.push(`${file}: <${tag}> without a static size`);
    }
  });
  return { shapes, problems };
}
