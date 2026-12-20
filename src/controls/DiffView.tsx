import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useT, type TextKey } from '../i18n';
import { alpha, codeSize, colors, space, type } from '../theme';
import { DIFF_ROWS, type DiffRow, unifiedRows, type DiffKind } from './diff';
import { themed, useTheme } from '../theme/store';
import { gutterWidth } from '../files/view';

const LABEL: Record<DiffKind, TextKey> = { add: 'files.viewer.status_added', del: 'native.diff.removed', ctx: 'session.composer.context_title', gap: 'native.diff.hunk' };
const SIGN: Record<DiffKind, string> = { add: '+', del: '−', ctx: ' ', gap: '' };
/** Each gutter's padding: the numbers stay clear of the block's edge and of the line's text. */
const GUTTER_PAD = { left: 6, right: 6 };
/** The narrowest gutter holds two digits; a larger number widens it. */
const NARROWEST = 99;

const HEAD = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function lineNumbers(rows: DiffRow[]): { old: string; now: string }[] {
  let o = 0;
  let n = 0;
  let known = false;
  return rows.map((row) => {
    if (row.kind === 'gap') {
      const m = HEAD.exec(row.text);
      known = !!m;
      if (m) {
        o = Number(m[1]);
        n = Number(m[2]);
      }
      return { old: '', now: '' };
    }
    if (!known) return { old: '', now: '' };
    const old = row.kind === 'add' ? '' : String(o++);
    const now = row.kind === 'del' ? '' : String(n++);
    return { old, now };
  });
}

export function DiffView({ data }: { data: { diff: string; truncated?: boolean } }) {
  useTheme();
  const t = useT();
  const rows = unifiedRows(data.diff).slice(0, DIFF_ROWS);
  const numbers = lineNumbers(rows);
  const largest = numbers.reduce((most, n) => Math.max(most, Number(n.old) || 0, Number(n.now) || 0), NARROWEST);
  const width = { width: gutterWidth(largest, codeSize(10.5), GUTTER_PAD) };
  return (
    <View style={styles.wrap}>
      {rows.length ? (
        <ScrollView testID="diff-scroll" horizontal showsHorizontalScrollIndicator style={styles.block}>
          <View style={styles.lines}>
            {rows.map((row, i) => (
              <View key={i} style={[styles.row, styles[`${row.kind}Row`]]}>
                <Text testID={`diff-old-${i}`} accessible={false} importantForAccessibility="no" style={[styles.gutter, width]}>
                  {numbers[i].old}
                </Text>
                <Text testID={`diff-new-${i}`} accessible={false} importantForAccessibility="no" style={[styles.gutter, width, styles.gutterEdge]}>
                  {numbers[i].now}
                </Text>
                <Text accessibilityLabel={`${t(LABEL[row.kind])}: ${row.text}`} style={[styles.line, styles[row.kind]]}>
                  {row.kind === 'gap' ? row.text : `${SIGN[row.kind]} ${row.text}`}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      ) : (
        <Text style={styles.note}>{t('native.diff.none')}</Text>
      )}
      {data.truncated ? <Text style={styles.note}>{t('native.diff.truncated')}</Text> : null}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  wrap: { gap: space.gutter },
  block: { backgroundColor: colors.well, borderRadius: 6 },
  lines: { paddingVertical: space.gutter, minWidth: '100%' },
  row: { flexDirection: 'row' },
  gutter: { paddingLeft: GUTTER_PAD.left, paddingRight: GUTTER_PAD.right, textAlign: 'right', color: colors.faint, fontFamily: type.monoFamily, fontSize: codeSize(10.5), lineHeight: codeSize(11.5) * 1.55 },
  gutterEdge: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
  line: { fontFamily: type.monoFamily, fontSize: codeSize(11.5), lineHeight: codeSize(11.5) * 1.55, paddingHorizontal: space.gap },
  add: { color: colors.success },
  del: { color: colors.error },
  ctx: { color: colors.muted },
  gap: { color: colors.info },
  addRow: { backgroundColor: alpha(colors.success, 0.1) },
  delRow: { backgroundColor: alpha(colors.error, 0.1) },
  ctxRow: {},
  gapRow: { backgroundColor: alpha(colors.info, 0.08) },
  note: { color: colors.muted, fontSize: type.tab },
}));
