import { gradientShapeProblems } from '../../testing/gradientShapes';

describe('the source scan catches', () => {
  const scan = (code: string) => gradientShapeProblems('fixture.tsx', code);

  it('a circle with a static r={0}', () => {
    const found = scan(`const A = () => <Circle cx={4} cy={4} r={0} fill="url(#g)" />;`);
    expect(found.shapes).toBe(1);
    expect(found.problems).toEqual(['fixture.tsx: <Circle> without a static size']);
  });

  it('a fill written as a template literal', () => {
    const found = scan('const A = ({ id }: { id: string }) => <Rect x={0} y={0} rx={4} fill={`url(#${id})`} />;');
    expect(found.shapes).toBe(1);
    expect(found.problems).toEqual(['fixture.tsx: <Rect> without a static size']);
  });

  it('a fill held in a variable', () => {
    const found = scan(`const PAINT = 'url(#g)';\nconst A = () => <Ellipse cx={4} cy={4} rx={3} fill={PAINT} />;`);
    expect(found.shapes).toBe(1);
    expect(found.problems).toEqual(['fixture.tsx: <Ellipse> without a static size']);
  });

  it('an arrow function in the attributes before the fill', () => {
    const found = scan(`const A = () => <Circle onPress={() => null} cx={4} fill="url(#g)" />;`);
    expect(found.shapes).toBe(1);
    expect(found.problems).toEqual(['fixture.tsx: <Circle> without a static size']);
  });

  it('an animated circle whose animated props never call softR', () => {
    const found = scan(
      [
        `const SOFT = 'url(#g)';`,
        'function glow(t: number) { return { r: 40 * t }; }',
        'function A({ t }: { t: { value: number } }) {',
        '  const props = useAnimatedProps(() => glow(t.value));',
        '  return <ACircle r={2} fill={SOFT} animatedProps={props} />;',
        '}',
      ].join('\n'),
    );
    expect(found.shapes).toBe(1);
    expect(found.problems).toEqual(['fixture.tsx: <ACircle> animated without softR']);
  });

  it('a gradient with a single stop', () => {
    const found = scan(`const A = () => <Defs><RadialGradient id="g"><Stop offset="0" /></RadialGradient></Defs>;`);
    expect(found.problems).toEqual(['fixture.tsx: a RadialGradient with 1 stops']);
  });

  it('and passes sized, clamped shapes', () => {
    const found = scan(
      [
        `const SOFT = 'url(#g)';`,
        'const MIN = 0.5;',
        'function softR(r: number) { return r > MIN ? r : MIN; }',
        'function glow(t: number) { return { r: softR(40 * t) }; }',
        'function A({ t, w }: { t: { value: number }; w: number }) {',
        '  const props = useAnimatedProps(() => glow(t.value));',
        '  return (',
        '    <>',
        '      <ACircle onLayout={() => null} r={glow(0).r} fill={SOFT} animatedProps={props} />',
        '      <Circle r={MIN} fill={`url(#${"g"})`} />',
        '      <Rect width={w} height="100%" fill="url(#g)" />',
        '      <Ellipse rx={3} ry={2} fill={SOFT} />',
        '    </>',
        '  );',
        '}',
      ].join('\n'),
    );
    expect(found).toEqual({ shapes: 4, problems: [] });
  });
});
