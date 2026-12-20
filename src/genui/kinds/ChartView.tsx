import { useMemo, useState } from 'react';
import { type LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polyline, Text as SvgText } from 'react-native-svg';

import { useT } from '../../i18n';
import { alpha, colors, island, space, type } from '../../theme';
import { themed, useTheme } from '../../theme/store';
import { chartLayout, hitMark, type Mark, markText, PLOT_H } from '../layout/chart';
import { seriesColor } from '../palette';
import { arr, isObject, str } from '../util';
import { Ask } from '../ui/Ask';
import { useText } from '../ui/Island';
import type { KindProps } from './props';

const FIRST_WIDTH = 320;

function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(3, w / 2, h);
  return `M${x},${y + h} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h} Z`;
}

export function ChartView({ surface, onAsk, full }: KindProps<'chart'>) {
  const { version } = useTheme();
  const t = useT();
  const tx = useText();
  const spec = surface.spec;
  const kind = spec.type || 'bar';
  const round = kind === 'pie' || kind === 'donut';
  const [size, setSize] = useState({ width: FIRST_WIDTH, height: 0 });
  const [picked, setPicked] = useState<{ mark: Mark; x: number; y: number } | null>(null);
  const width = Math.max(120, Math.floor(size.width));
  const height = full ? Math.max(PLOT_H, Math.floor(size.height) - 64) : PLOT_H;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => chartLayout(spec, { width, height }), [spec, width, height, version]);
  const series = arr<Record<string, unknown>>(spec.series).filter((x) => isObject(x));
  const text = picked ? markText(spec, picked.mark) : null;
  const strong = (m: Mark) => picked?.mark.si === m.si && picked.mark.index === m.index;

  const onLayout = (e: LayoutChangeEvent) => {
    const { width: w, height: h } = e.nativeEvent.layout;
    if (Math.abs(w - size.width) > 1 || Math.abs(h - size.height) > 1) setSize({ width: w, height: h });
  };
  const onPress = (e: { nativeEvent: { locationX: number; locationY: number } }) => {
    const at = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
    const mark = hitMark(layout, at);
    setPicked(mark && markText(spec, mark) ? { mark, ...at } : null);
  };

  const legend = round
    ? arr(spec.labels).map((l, i) => ({ label: str(l), color: seriesColor(i) }))
    : series.map((x, i) => ({ label: str(x.name), color: seriesColor(i) }));
  const showLegend = legend.length > 1 || round;
  const label = t('native.genui.chart_named', { type: kind });
  const markColor = (m: Mark) => seriesColor(round ? m.index : m.si);

  let drawing;
  if (layout.type === 'pie') {
    drawing = (
      <G>
        {layout.slices.map((s) => {
          if (s.sweep <= 0.001) return null;
          const on = strong({ si: 0, index: s.index });
          const mid = ((s.start + s.sweep / 2) * Math.PI) / 180;
          const lift = on ? 6 : 0;
          return (
            <G key={s.index} transform={`translate(${layout.cx + Math.cos(mid) * lift} ${layout.cy + Math.sin(mid) * lift})`}>
              <Path d={s.d} fill={alpha(s.color, on ? 1 : 0.85)} fillRule="evenodd" stroke={colors.surface} strokeWidth={1.5} />
            </G>
          );
        })}
      </G>
    );
  } else {
    const { W, L, H } = layout;
    const plotBottom = layout.grid[0]?.y ?? H;
    const lineDots = layout.kind === 'line' || layout.kind === 'area';
    const fewDots = layout.dots.length / Math.max(1, layout.lines.length) <= 60;
    drawing = (
      <G>
        {layout.grid.map((g) => (
          <Line key={`g${g.y}`} x1={L} y1={g.y} x2={L + W} y2={g.y} stroke={colors.border} strokeWidth={1} />
        ))}
        {layout.lines.map((l, i) => (
          <G key={`l${i}`}>
            {l.area ? <Path d={l.area} fill={alpha(l.color, 0.18)} /> : null}
            <Polyline points={l.points} fill="none" stroke={l.color} strokeWidth={2} strokeLinejoin="round" />
          </G>
        ))}
        {layout.bars.map((b, i) => {
          const on = strong(b);
          return (
            <Path
              key={`b${i}`}
              d={barPath(b.x, b.y, b.w, b.h)}
              fill={alpha(b.color, on ? 1 : 0.82)}
              stroke={on ? colors.fg : undefined}
              strokeWidth={on ? 2 : 0}
            />
          );
        })}
        {layout.dots.map((d, i) => {
          const on = strong(d);
          if (lineDots && !fewDots && !on) return null;
          const r = on ? 5 : lineDots ? 3 : 4;
          return (
            <Circle
              key={`d${i}`}
              cx={d.cx}
              cy={d.cy}
              r={r}
              fill={alpha(d.color, !lineDots && !on ? 0.8 : 1)}
              stroke={on ? colors.surface : undefined}
              strokeWidth={on ? 2 : 0}
            />
          );
        })}
        {layout.xLabels.map((x, i) => (
          <SvgText key={`x${i}`} x={x.x} y={plotBottom + 16} textAnchor="middle" fill={colors.faint} fontSize={10.5}>
            {x.label}
          </SvgText>
        ))}
        {layout.grid.map((g) => (
          <SvgText key={`t${g.y}`} x={L - 6} y={g.y + 4} textAnchor="end" fill={colors.faint} fontSize={10.5 * type.codeScale} fontFamily={type.monoFamily}>
            {g.label}
          </SvgText>
        ))}
      </G>
    );
  }

  const flip = picked ? picked.x > width - 180 : false;
  return (
    <View testID="genui-chart" style={[styles.wrap, full && styles.full]} onLayout={onLayout}>
      <View style={styles.titles}>
        {spec.yTitle ? <Text style={styles.yTitle}>{str(spec.yTitle)}</Text> : null}
        <View style={styles.spacer} />
        {showLegend ? (
          <View style={styles.legend} accessibilityLabel={t('native.genui.legend')}>
            {legend.map((i, n) => (
              <View key={n} style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: i.color }]} />
                <Text style={styles.legendText}>{i.label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <View style={[styles.plot, { width, height }]}>
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} accessibilityLabel={label}>
          {drawing}
        </Svg>
        <Pressable testID="genui-chart-plot" accessibilityLabel={tx('native.genui.chart.plot', 'Tap a value to see it and ask about it')} style={StyleSheet.absoluteFill} onPress={onPress} />
        {picked && text ? (
          <View
            testID="genui-chart-tooltip"
            pointerEvents="none"
            style={[styles.tooltip, { top: Math.min(picked.y + 12, height - 48) }, flip ? { right: width - picked.x + 12 } : { left: picked.x + 12 }]}
          >
            <View style={styles.tipHead}>
              <View style={[styles.swatch, styles.round, { backgroundColor: markColor(picked.mark) }]} />
              <Text style={styles.tipTitle}>{text.title}</Text>
            </View>
            <Text style={styles.tipValue}>{text.value}</Text>
          </View>
        ) : null}
        {picked && text ? (
          <View testID="genui-chart-selection" style={styles.selection}>
            <Text style={styles.selTitle}>{text.title}</Text>
            <Text style={styles.selValue}>{text.value}</Text>
            {onAsk ? (
              <Ask
                variant="action"
                testID="genui-chart-ask"
                label={t('genui.chart.ask')}
                text={t('genui.chart.ask')}
                onPress={() => onAsk({ type: 'point', title: text.title, value: text.value })}
              />
            ) : null}
          </View>
        ) : null}
      </View>
      {spec.xTitle ? <Text style={styles.xTitle}>{str(spec.xTitle)}</Text> : null}
    </View>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { gap: 4, alignSelf: 'stretch' },
    full: { flex: 1 },
    titles: { flexDirection: 'row', alignItems: 'flex-start', gap: space.inset, minHeight: 22, paddingHorizontal: space.inset, paddingTop: space.gap },
    yTitle: { color: colors.muted, fontSize: 11, fontWeight: '500' },
    spacer: { flex: 1 },
    legend: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 12, rowGap: 2 },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    swatch: { width: 8, height: 8, borderRadius: 4 },
    round: { borderRadius: 4 },
    legendText: { color: colors.muted, fontSize: 11 },
    plot: { position: 'relative' },
    xTitle: { alignSelf: 'center', paddingBottom: 6, color: colors.muted, fontSize: 11, fontWeight: '500' },
    tooltip: { ...island(), position: 'absolute', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, gap: 2 },
    tipHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    tipTitle: { color: colors.muted, fontSize: 11 },
    tipValue: { color: colors.fg, fontSize: 12.5 * type.codeScale, fontWeight: '600', fontFamily: type.monoFamily },
    selection: { ...island(), position: 'absolute', top: 8, right: 8, width: 220, maxWidth: '70%', padding: 12, gap: 8 },
    selTitle: { color: colors.muted, fontSize: 12 },
    selValue: { color: colors.fg, fontSize: 14 * type.codeScale, fontFamily: type.monoFamily },
  }),
);
