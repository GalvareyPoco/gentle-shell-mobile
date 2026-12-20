import { fireEvent, render, screen } from '@testing-library/react-native';

import { chartLayout, PLOT_H } from '../layout/chart';
import { Surface } from '../Surface';
import { chartDetails } from '../testing/fixtures';
import type { ChartSpec } from '../types';

const withSpec = (spec: ChartSpec) => ({ ...chartDetails, spec });

const WIDTH = 600;

async function sized(width = WIDTH) {
  await fireEvent(screen.getByTestId('genui-chart'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width, height: 300 } } });
}

const pressAt = (x: number, y: number) => fireEvent.press(screen.getByTestId('genui-chart-plot'), { nativeEvent: { locationX: x, locationY: y } });

describe('chart: size', () => {
  it('fills the card’s width at the desktop’s height', async () => {
    await render(<Surface surface={chartDetails} />);
    await sized();
    const svg = screen.getByLabelText('bar chart');
    expect(svg.props.width).toBe(WIDTH);
    expect(svg.props.height).toBe(PLOT_H);
    expect(PLOT_H).toBeGreaterThanOrEqual(240);
  });
});

describe('chart: tap for the value, Ask about it', () => {
  const layout = chartLayout(chartDetails.spec as ChartSpec, { width: WIDTH, height: PLOT_H });
  if (layout.type !== 'cartesian') throw new Error('expected axes');
  const southQ3 = layout.bars.find((b) => b.series === 'South' && b.label === 'Q3')!;

  it('taps a bar: shows its value and the selection card; Ask asks about `title (value)`', async () => {
    const onAsk = jest.fn();
    const onEvent = jest.fn();
    await render(<Surface surface={chartDetails} onEvent={onEvent} onAsk={onAsk} />);
    await sized();
    expect(screen.queryByTestId('genui-chart-selection')).toBeNull();
    await pressAt(southQ3.x + southQ3.w / 2, southQ3.y + southQ3.h / 2);
    expect(screen.getByTestId('genui-chart-tooltip')).toBeTruthy();
    expect(screen.getByTestId('genui-chart-selection')).toBeTruthy();
    expect(screen.getAllByText('South · Q3').length).toBeGreaterThan(0);
    expect(screen.getAllByText('40 k').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('genui-chart-ask'));
    expect(onAsk).toHaveBeenCalledWith('About South · Q3 (40 k) in the “Sales” chart (sales): ');
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('a tap on nothing clears the selection', async () => {
    await render(<Surface surface={chartDetails} onAsk={jest.fn()} />);
    await sized();
    await pressAt(southQ3.x + southQ3.w / 2, southQ3.y + southQ3.h / 2);
    await pressAt(2, 2);
    expect(screen.queryByTestId('genui-chart-selection')).toBeNull();
    expect(screen.queryByTestId('genui-chart-tooltip')).toBeNull();
  });

  it('shows the value but no Ask without onAsk', async () => {
    await render(<Surface surface={chartDetails} />);
    await sized();
    await pressAt(southQ3.x + southQ3.w / 2, southQ3.y + southQ3.h / 2);
    expect(screen.getByTestId('genui-chart-selection')).toBeTruthy();
    expect(screen.queryByTestId('genui-chart-ask')).toBeNull();
  });

  it('a slice reads its label and its share; a single series names no series', async () => {
    const onAsk = jest.fn();
    const pie: ChartSpec = { type: 'pie', labels: ['a', 'b', 'c'], series: [{ name: 's', values: [1, 2, 3] }], unit: 'ms' };
    await render(<Surface surface={withSpec(pie)} onAsk={onAsk} />);
    await sized();
    // Slice c runs from 180° to 360°, clockwise from 12 o'clock: the left half.
    await pressAt(WIDTH / 2 - 40, PLOT_H / 2);
    await fireEvent.press(screen.getByTestId('genui-chart-ask'));
    expect(onAsk).toHaveBeenCalledWith('About c (3 ms (50 %)) in the “Sales” chart (sales): ');
  });

  it('a scatter point reads `x, y`', async () => {
    const onAsk = jest.fn();
    const scatter: ChartSpec = { type: 'scatter', series: [{ name: 'runs', points: [[3, 40], [7, 9.5]] }] };
    await render(<Surface surface={withSpec(scatter)} onAsk={onAsk} />);
    await sized();
    const dots = chartLayout(scatter, { width: WIDTH, height: PLOT_H });
    if (dots.type !== 'cartesian') throw new Error('expected axes');
    await pressAt(dots.dots[1].cx + 5, dots.dots[1].cy - 4);
    await fireEvent.press(screen.getByTestId('genui-chart-ask'));
    expect(onAsk).toHaveBeenCalledWith('About runs (7, 9.5) in the “Sales” chart (sales): ');
  });
});

describe('chart: legend and titles', () => {
  it('lists the series, and a pie’s labels', async () => {
    await render(<Surface surface={chartDetails} />);
    expect(screen.getByText('North')).toBeTruthy();
    expect(screen.getByText('South')).toBeTruthy();
    expect(screen.getByText('Revenue')).toBeTruthy();
    expect(screen.getByText('Quarter')).toBeTruthy();
    await render(<Surface surface={withSpec({ type: 'donut', labels: ['x', 'y'], series: [{ name: 's', values: [1, 3] }] })} />);
    expect(screen.getByText('x')).toBeTruthy();
    expect(screen.getByText('y')).toBeTruthy();
  });
});
