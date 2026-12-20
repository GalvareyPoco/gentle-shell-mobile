import { THEMES } from '../../theme/themes';
import { ansiTable, xtermAnsi } from '../ansi';

describe('ansiTable', () => {
  it("takes Gentle Shell's hand-tuned table for its themes", () => {
    const cute = ansiTable(THEMES.find((t) => t.name === 'Gentleman-Cute')!);
    expect(cute).toHaveLength(16);
    expect(cute[1]).toBe('#FF718F');
    expect(cute[9]).toBe('#FF94AB');
    expect(cute[15]).toBe('#FFFFFF');
    const light = ansiTable(THEMES.find((t) => t.name === 'Studio Light')!);
    expect(light[0]).toBe('#3A3A3F');
    expect(light[15]).toBe('#1F1F1F');
  });

  it('derives a table from the roles of any other theme, its ansi vars on top', () => {
    const dark = ansiTable({ name: 'Elsewhere', vars: { bg: '#000000', red: '#AA0000', brightBlue: '#0000FF' }, colors: { text: '#FFFFFF', error: '#FF0000', success: '#00FF00', warning: '#FFFF00', dim: '#808080' } });
    expect(dark[1]).toBe('#AA0000');
    expect(dark[9]).toBe('#FF4040');
    expect(dark[12]).toBe('#0000FF');
    expect(dark[8]).toBe('#808080');
    expect(dark[15]).toBe('#FFFFFF');
    const light = ansiTable({ name: 'Paper', vars: { bg: '#FFFFFF' }, colors: { text: '#000000', error: '#C80000' } });
    expect(light[9]).toBe('#AA0000');
    expect(light[15]).toBe('#000000');
  });

  it("names the colors as xterm's theme does", () => {
    const named = xtermAnsi(ansiTable(THEMES[0]));
    expect(Object.keys(named)).toEqual([
      'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
      'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
    ]);
    expect(named.brightRed).toBe('#FF94AB');
  });
});
