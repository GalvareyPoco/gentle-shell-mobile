import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, View } from 'react-native';

import { basename } from '../../conversation/ui/format';
import { formatCount, useT } from '../../i18n';
import { highlight, type TokenKind } from '../../markdown/highlight';
import { Markdown } from '../../markdown/Markdown';
import type { RelayClient } from '../../relay/client';
import { colors, palette, space, type } from '../../theme';
import { Button, EmptyState, styles as common } from '../../ui/common';
import { MachineGate } from '../../ui/MachineGate';
import { Spinner } from '../../ui/motion';
import { useAsync } from '../../ui/useAsync';
import { MAX_LINES, READ_LIMIT, classifyFile, formatSize, gutterWidth, isMarkdown } from '../view';
import { themed, useTheme } from '../../theme/store';
import { SideScroll } from '../../ui/SideScroll';

export function FileViewer({ machineId, path, line }: { machineId: string; path: string; line?: number }) {
  useTheme();
  const t = useT();
  return (
    <MachineGate machineId={machineId} needs="files" unavailable={t('native.files.files_unavailable')} icon="file">
      {(client) => <Viewer client={client} path={path} line={line} />}
    </MachineGate>
  );
}

const lineHeight = () => type.mono * 1.5;

const LINES_ABOVE = 3;

const SYNTAX: Record<TokenKind, string> = themed(() => ({
  plain: palette.syntax.variable,
  comment: palette.syntax.comment,
  keyword: palette.syntax.keyword,
  string: palette.syntax.string,
  number: palette.syntax.number,
  function: palette.syntax.function,
  type: palette.syntax.type,
  operator: palette.syntax.operator,
  punctuation: palette.syntax.punctuation,
}));

const extensionOf = (path: string) => {
  const name = basename(path);
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1) : '';
};

function Viewer({ client, path, line }: { client: RelayClient; path: string; line?: number }) {
  useTheme();
  const t = useT();
  const file = useAsync(() => client.fsRead(path, READ_LIMIT), [client, path]);
  const shown = useMemo(() => (file.data ? classifyFile(file.data) : null), [file.data]);
  const markdown = isMarkdown(path);
  const [source, setSource] = useState(line !== undefined);
  const tokens = useMemo(() => (shown?.kind === 'text' && !shown.cutLines ? highlight(shown.lines.join('\n'), extensionOf(path)) : null), [shown, path]);

  if (file.error) {
    return (
      <View style={[common.screen, styles.pad]}>
        <Text accessibilityRole="alert" style={styles.error}>{t('native.files.read_file_failed', { error: file.error })}</Text>
        <Button label={t('session.view.try_again')} onPress={file.reload} />
      </View>
    );
  }
  if (!file.data || !shown) {
    return (
      <View style={[common.screen, styles.row, styles.pad]}>
        <Spinner color={colors.muted} size={14} />
        <Text style={styles.muted}>{t('native.files.reading_file')}</Text>
      </View>
    );
  }
  if (shown.kind === 'binary') {
    return (
      <View style={common.screen}>
        <EmptyState icon="file" title={`${t('files.viewer.notice.binary')} · ${formatSize(file.data.len)}`} body={t('native.files.binary_body', { name: basename(path) })} />
      </View>
    );
  }
  if (shown.kind === 'empty') {
    return (
      <View style={common.screen}>
        {line ? <Text style={[styles.muted, styles.note]}>{t('native.files.line_past_end', { line: formatCount(line) })}</Text> : null}
        <EmptyState icon="file" title={t('native.files.empty_file')} body={t('native.files.empty_body', { name: basename(path) })} />
      </View>
    );
  }

  const past = line !== undefined && line > shown.lines.length;
  const notes = [
    past ? t(shown.truncated || shown.cutLines ? 'native.files.line_not_shown' : 'native.files.line_past_end', { line: formatCount(line) }) : '',
    shown.truncated ? t('native.files.first_bytes', { shown: formatSize(file.data.data.length), all: formatSize(file.data.len) }) : '',
    shown.cutLines ? t('native.files.first_lines', { n: formatCount(MAX_LINES) }) : '',
  ].filter(Boolean);
  const gutter = gutterWidth(shown.lines.length, type.mono, { left: space.inset, right: space.gap });

  return (
    <View style={common.screen}>
      <View accessibilityLabel={t('native.files.info')} style={[styles.bar, styles.row]}>
        <Text style={styles.meta} numberOfLines={1}>{`${formatCount(shown.lines.length)} ${t(shown.lines.length === 1 ? 'files.viewer.line_one' : 'files.viewer.line_other')} · ${formatSize(file.data.len)} · ${t('native.files.read_only')}`}</Text>
        <Button kind="ghost" label={t('files.tree.menu_copy_path')} onPress={() => void Clipboard.setStringAsync(path)} />
        {markdown ? (
          <Button
            kind="ghost"
            label={source ? t('native.files.rendered') : t('native.files.source')}
            accessibilityLabel={source ? t('native.files.show_rendered') : t('native.files.show_source')}
            onPress={() => setSource((s) => !s)}
          />
        ) : null}
      </View>
      {notes.map((note) => (
        <Text key={note} style={[styles.muted, styles.note]}>
          {note}
        </Text>
      ))}
      {markdown && !source ? (
        <ScrollView contentContainerStyle={styles.pad}>
          <Markdown text={shown.text} />
        </ScrollView>
      ) : (
        <SideScroll style={styles.well} contentContainerStyle={styles.wide}>
          <FlatList
            testID="file-lines"
            data={shown.lines}
            initialScrollIndex={line && !past ? Math.max(0, line - 1 - LINES_ABOVE) : 0}
            keyExtractor={(_, i) => String(i)}
            initialNumToRender={60}
            getItemLayout={(_, index) => ({ length: lineHeight(), offset: lineHeight() * index, index })}
            renderItem={({ item, index }) => (
              <View testID={index + 1 === line ? 'marked-line' : undefined} style={[styles.line, index + 1 === line && styles.marked]}>
                <Text testID="line-number" style={[styles.number, { width: gutter }]}>
                  {String(index + 1)}
                </Text>
                <Text style={styles.code}>
                  {tokens?.[index]
                    ? tokens[index].map((token, i) => (
                        <Text key={i} style={{ color: SYNTAX[token.kind] }}>
                          {token.text}
                        </Text>
                      ))
                    : item}
                </Text>
              </View>
            )}
          />
        </SideScroll>
      )}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  pad: { padding: space.inset, gap: space.gap },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.gap },
  bar: { justifyContent: 'space-between', paddingHorizontal: space.inset, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  meta: { flex: 1, color: colors.muted, fontSize: type.tab },
  muted: { color: colors.muted, fontSize: type.tab },
  note: { paddingHorizontal: space.inset, paddingTop: space.gutter },
  error: { color: colors.danger, fontSize: type.tab },
  well: { flex: 1, backgroundColor: colors.well },
  wide: { minWidth: '100%', paddingVertical: space.gutter },
  line: { flexDirection: 'row', height: lineHeight(), alignItems: 'center' },
  marked: { backgroundColor: colors.selection },
  number: { color: colors.faint, fontFamily: type.monoFamily, fontSize: type.mono, textAlign: 'right', paddingLeft: space.inset, paddingRight: space.gap },
  code: { color: colors.fg, fontFamily: type.monoFamily, fontSize: type.mono, paddingRight: space.section },
}));
