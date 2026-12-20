import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { alpha, colors, mix } from '../../theme';
import { ICON_ROOM, type GraphLayout, type PlacedEdge, type PlacedNode } from '../layout/diagram';
import { type GroupBox, labelBox, PAD, type Point } from '../layout/graph';
import { clip } from '../util';
import { GenIcon } from './parts';
import { useTheme } from '../../theme/store';

export function EdgeLabel({ at, text }: { at: Point; text: string }) {
  useTheme();
  if (!text) return null;
  const box = labelBox(at, text);
  return (
    <G>
      <Rect x={box.x} y={box.y} width={box.w} height={18} rx={4} fill={colors.well} />
      <SvgText x={at.x} y={at.y + 4} textAnchor="middle" fill={colors.fg} fontSize={11}>
        {box.text}
      </SvgText>
    </G>
  );
}

const DASH: Record<PlacedEdge['style'], string | undefined> = { sync: undefined, async: '6 4', return: '6 4' };

export function EdgeView({ edge }: { edge: PlacedEdge }) {
  useTheme();
  const stroke = edge.tint ?? colors.muted;
  return (
    <G>
      <Path d={edge.d} fill="none" stroke={stroke} strokeWidth={1.5} strokeDasharray={DASH[edge.style]} />
      {edge.style === 'async' ? (
        <Polyline points={openArrow(edge.arrow)} fill="none" stroke={stroke} strokeWidth={1.5} />
      ) : (
        <Polygon points={edge.arrow} fill={stroke} />
      )}
      <EdgeLabel at={edge.labelAt} text={edge.label} />
    </G>
  );
}

export function openArrow(points: string): string {
  const [tip, a, b] = points.split(' ');
  return `${a} ${tip} ${b}`;
}

export function GroupView({ group }: { group: GroupBox }) {
  useTheme();
  return (
    <G>
      <Rect
        x={group.x}
        y={group.y}
        width={group.w}
        height={group.h}
        rx={10}
        fill={alpha(colors.fg, 0.03)}
        stroke={group.tint}
        strokeDasharray="4 3"
        strokeWidth={1}
      />
      <SvgText x={group.x + 8 + (group.icon ? 16 : 0)} y={group.y + 14} fill={group.tint} fontSize={11} fontWeight="700">
        {group.label}
      </SvgText>
    </G>
  );
}

export function NodeView({ node }: { node: PlacedNode }) {
  useTheme();
  const n = node;
  const x = n.x - n.w / 2;
  const y = n.y - n.h / 2;
  const fill = n.strong ? mix(n.tint, colors.surface, 0.22) : colors.surface;
  const strokeWidth = n.strong ? 3 : 1.5;
  let shape;
  switch (n.shape) {
    case 'circle':
      shape = <Circle cx={n.x} cy={n.y} r={n.w / 2} fill={colors.fg} stroke={colors.fg} strokeWidth={strokeWidth} />;
      break;
    case 'final':
      shape = (
        <G>
          <Circle cx={n.x} cy={n.y} r={n.w / 2} fill={colors.surface} stroke={n.tint} strokeWidth={strokeWidth} />
          <Circle cx={n.x} cy={n.y} r={n.w / 2 - 5} fill={colors.fg} stroke={colors.fg} />
        </G>
      );
      break;
    case 'diamond':
      shape = <Path d={`M${n.x},${y} L${x + n.w},${n.y} L${n.x},${y + n.h} L${x},${n.y} z`} fill={fill} stroke={n.tint} strokeWidth={strokeWidth} />;
      break;
    default:
      shape = (
        <Rect
          x={x}
          y={y}
          width={n.w}
          height={n.h}
          rx={n.shape === 'db' ? 14 : n.shape === 'pill' ? n.h / 2 : 8}
          fill={n.shape === 'note' ? mix(colors.warning, colors.surface, 0.14) : fill}
          stroke={n.tint}
          strokeWidth={strokeWidth}
          strokeDasharray={n.dashed ? '5 4' : undefined}
        />
      );
  }
  const shift = n.icon ? ICON_ROOM / 2 : 0;
  return (
    <G opacity={n.faded ? 0.45 : 1}>
      {shape}
      {n.label ? (
        <SvgText x={n.x + shift} y={n.sub ? n.y - 3 : n.y + 4} textAnchor="middle" fill={colors.fg} fontSize={13} fontWeight="600">
          {clip(n.label, 30)}
        </SvgText>
      ) : null}
      {n.sub ? (
        <SvgText x={n.x + shift} y={n.y + 13} textAnchor="middle" fill={colors.muted} fontSize={11}>
          {clip(n.sub, 34)}
        </SvgText>
      ) : null}
    </G>
  );
}

export function IconLayer({ icons }: { icons: { key: string; name: string; x: number; y: number; tint: string; size?: number }[] }) {
  useTheme();
  return (
    <>
      {icons.map((i) => {
        const size = i.size ?? 14;
        return (
          <View key={i.key} pointerEvents="none" style={[styles.icon, { left: i.x + PAD - size / 2, top: i.y + PAD - size / 2 }]}>
            <GenIcon name={i.name} tint={i.tint} size={size} />
          </View>
        );
      })}
    </>
  );
}

export function GraphDrawing({ layout, label }: { layout: GraphLayout; label: string }) {
  useTheme();
  const w = Math.ceil(layout.width + 2 * PAD);
  const h = Math.ceil(layout.height + 2 * PAD);
  const icons = [
    ...layout.groups.filter((g) => g.icon).map((g) => ({ key: `g:${g.id}`, name: g.icon!, x: g.x + 14, y: g.y + 10, tint: g.tint, size: 12 })),
    ...layout.nodes
      .filter((n) => n.icon)
      .map((n) => ({ key: `n:${n.id}`, name: n.icon!, x: n.x - n.w / 2 + 6 + ICON_ROOM / 2, y: n.y, tint: n.tint })),
  ];
  return (
    <View style={{ width: w, height: h }}>
      <Svg width={w} height={h} viewBox={`${-PAD} ${-PAD} ${w} ${h}`} accessibilityLabel={label}>
        {layout.groups.map((g) => (
          <GroupView key={g.id} group={g} />
        ))}
        {layout.edges.map((e, i) => (
          <EdgeView key={`${e.from}-${e.to}-${i}`} edge={e} />
        ))}
        {layout.nodes.map((n) => (
          <NodeView key={n.id} node={n} />
        ))}
      </Svg>
      <IconLayer icons={icons} />
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { position: 'absolute' },
});
