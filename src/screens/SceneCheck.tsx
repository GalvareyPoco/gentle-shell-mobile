import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { SCENE_CELL_SCALES, SCENE_NAMES, type SceneCellScale, type SceneStats } from '../scenes';
import { colors, space, type } from '../theme';
import { useStyle } from '../theme/appearance';
import { SceneBackdrop } from '../theme/SceneBackdrop';
import { Button } from '../ui/common';
import { themed, useTheme } from '../theme/store';

interface Report {
  scene: string;
  scale: SceneCellScale;
  stats?: SceneStats;
  error?: string;
}

export function SceneCheck() {
  useTheme();
  const t = useT();
  const [index, setIndex] = useState(0);
  const scene = SCENE_NAMES[index];
  const chosen = useStyle().sceneScale;
  const [scale, setScale] = useState<SceneCellScale>(chosen);
  const [report, setReport] = useState<Report>({ scene, scale });
  const mine = report.scene === scene && report.scale === scale ? report : { scene, scale };
  const line = mine.error
    ? t('native.scene_check.stopped', { scene, error: mine.error })
    : mine.stats
      ? t('native.scene_check.cost', { scene, average: mine.stats.average, worst: mine.stats.worst, interval: mine.stats.interval })
      : t('native.scene_check.waiting', { scene });
  return (
    <View testID="scene-check" style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <SceneBackdrop key={`${scene}:${scale}`} scene={scene} cellScale={scale} onStats={(stats) => setReport({ scene, scale, stats })} onError={(error) => setReport({ scene, scale, error })} />
      <View style={styles.card}>
        <Text style={styles.title}>{t('native.scene_check.title')}</Text>
        <Text style={styles.line} accessibilityLiveRegion="polite">
          {line}
        </Text>
        {mine.stats && !mine.error ? (
          <Text style={styles.line}>{`with painting: average ${mine.stats.totalAverage} ms, worst ${mine.stats.totalWorst} ms`}</Text>
        ) : null}
        <View style={styles.row}>
          <Button small icon="chevron-right" label={t('native.scene_check.next')} onPress={() => setIndex((index + 1) % SCENE_NAMES.length)} />
          {SCENE_CELL_SCALES.map((option) => {
            const on = option === scale;
            return (
              <Pressable
                key={option}
                accessibilityRole="button"
                accessibilityLabel={`Cell scale ${option}`}
                accessibilityState={{ selected: on }}
                hitSlop={6}
                onPress={() => setScale(option)}
                style={[styles.scale, on && styles.scaleOn]}
              >
                <Text style={[styles.scaleText, on && styles.scaleTextOn]}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { position: 'absolute', left: space.section, right: space.section, bottom: space.section, gap: space.gap, padding: space.inset, borderRadius: 12, backgroundColor: colors.popover, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  title: { color: colors.fg, fontSize: type.body, fontWeight: '600' },
  line: { color: colors.muted, fontSize: 12, fontFamily: type.monoFamily },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.gap },
  scale: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  scaleOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  scaleText: { color: colors.fg, fontSize: 12, fontFamily: type.monoFamily },
  scaleTextOn: { color: colors.onAccent, fontWeight: '600' },
}));
