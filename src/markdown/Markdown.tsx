import { createContext, memo, useContext, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { useT } from '../i18n';
import { colors, space, type } from '../theme';
import { Glyph } from '../theme/Glyph';
import { Copyable, HeldText, useHeld } from '../ui/Copyable';
import { READING_MAX } from '../shell/layout';
import { Reading } from '../ui/Reading';
import { CodeBlock, codeWidth } from './CodeBlock';
import { MermaidBlock } from './MermaidBlock';
import { incrementalParser, type Align, type Inline, type ListItem, type MdBlock } from './parse';
import { themed, useTheme } from '../theme/store';

const Tone = createContext<string | null>(null);

type OpenLink = (url: string) => void;

const openOutside: OpenLink = (url) => void Linking.openURL(url).catch(() => undefined);
const Links = createContext<OpenLink>(openOutside);

export const Markdown = memo(function Markdown({ text, onLink = openOutside }: { text: string; onLink?: OpenLink }) {
  useTheme();
  const [parse] = useState(incrementalParser);
  const parsed = useMemo(() => parse(text), [parse, text]);
  const blocks = (
    <Links.Provider value={onLink}>
      <Blocks blocks={parsed.blocks} />
    </Links.Provider>
  );
  return useHeld() ? blocks : <Copyable text={text} markdown>{blocks}</Copyable>;
});

const PARAGRAPH_GAP = 16;
const NESTED_GAP = 8;

const takesTheWidth = (block: MdBlock) => block.type === 'table' || (block.type === 'code' && (block.lang === 'mermaid' || codeWidth(block.code) > READING_MAX));

function Blocks({ blocks, nested }: { blocks: MdBlock[]; nested?: boolean }) {
  useTheme();
  return (
    <View style={[styles.blocks, { gap: nested ? NESTED_GAP : PARAGRAPH_GAP }]}>
      {blocks.map((block, i) =>
        takesTheWidth(block) ? (
          <Block key={i} block={block} />
        ) : (
          <Reading key={i}>
            <Block block={block} />
          </Reading>
        ),
      )}
    </View>
  );
}

const Block = memo(function Block({ block }: { block: MdBlock }) {
  useTheme();
  const tone = useContext(Tone) ?? colors.fg;
  switch (block.type) {
    case 'heading':
      return (
        <HeldText accessibilityRole="header" style={[styles.heading, HEADING[Math.min(block.level, 3) - 1]]}>
          <Inlines nodes={block.children} />
        </HeldText>
      );
    case 'paragraph':
      return (
        <HeldText style={[styles.text, { color: tone }]}>
          <Inlines nodes={block.children} />
        </HeldText>
      );
    case 'rule':
      return <View style={styles.rule} />;
    case 'code':
      return block.lang === 'mermaid' ? <MermaidBlock code={block.code} /> : <CodeBlock code={block.code} lang={block.lang} />;
    case 'quote':
      return (
        <View style={styles.quote}>
          <Tone.Provider value={colors.muted}>
            <Blocks blocks={block.blocks} nested />
          </Tone.Provider>
        </View>
      );
    case 'list':
      return (
        <View style={styles.list}>
          {block.items.map((item, i) => (
            <Item key={i} item={item} marker={block.ordered ? `${block.start + i}.` : '•'} />
          ))}
        </View>
      );
    case 'table':
      return <Table head={block.head} rows={block.rows} align={block.align} />;
    default:
      return null;
  }
});

function Item({ item, marker }: { item: ListItem; marker: string }) {
  useTheme();
  const t = useT();
  const tone = useContext(Tone) ?? colors.fg;
  const done = item.task?.done === true;
  return (
    <View style={styles.item}>
      {item.task ? (
        <View style={[styles.box, done && styles.boxOn]} accessible accessibilityRole="image" accessibilityLabel={done ? t('native.markdown.done') : t('native.markdown.not_done')}>
          {done ? <Glyph name="check" color={colors.well} size={11} strokeWidth={2.5} /> : null}
        </View>
      ) : (
        <Text style={styles.marker}>{marker}</Text>
      )}
      <View style={styles.itemBody}>
        <Tone.Provider value={done ? colors.muted : tone}>
          <Blocks blocks={item.blocks} nested />
        </Tone.Provider>
      </View>
    </View>
  );
}

function columnWidths(head: Inline[][], rows: Inline[][][]): number[] {
  const length = (nodes: Inline[]): number => nodes.reduce((n, node) => n + ('text' in node ? node.text.length : 'children' in node ? length(node.children) : 1), 0);
  return head.map((_, i) => {
    const chars = Math.max(length(head[i]), ...rows.map((r) => length(r[i] ?? [])));
    return Math.max(64, Math.min(260, chars * 7.5 + space.inset * 2));
  });
}

function Table({ head, rows, align }: { head: Inline[][]; rows: Inline[][][]; align: Align[] }) {
  useTheme();
  const t = useT();
  const widths = columnWidths(head, rows);
  const cell = (nodes: Inline[], i: number, bold: boolean) => (
    <View key={i} style={[styles.cell, { width: widths[i] }]}>
      <HeldText style={[styles.cellText, bold && styles.bold, bold && styles.headText, { textAlign: align[i] ?? 'left' }]}>
        <Inlines nodes={nodes} />
      </HeldText>
    </View>
  );
  return (
    <ScrollView horizontal accessibilityLabel={t('genui.panel.title.table')} showsHorizontalScrollIndicator style={styles.table}>
      <View>
        <View style={[styles.row, styles.headRow]}>{head.map((c, i) => cell(c, i, true))}</View>
        {rows.map((r, k) => (
          <View key={k} style={[styles.row, k === rows.length - 1 && styles.lastRow]}>
            {r.map((c, i) => cell(c, i, false))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function Inlines({ nodes }: { nodes: Inline[] }) {
  useTheme();
  return (
    <>
      {nodes.map((node, i) => (
        <InlineNode key={i} node={node} />
      ))}
    </>
  );
}

function InlineNode({ node }: { node: Inline }) {
  useTheme();
  const held = useHeld();
  const openLink = useContext(Links);
  switch (node.type) {
    case 'text':
      return <>{node.text}</>;
    case 'break':
      return <>{'\n'}</>;
    case 'code':
      return <Text style={styles.inlineCode}>{node.text}</Text>;
    case 'strong':
      return (
        <Text style={styles.bold}>
          <Inlines nodes={node.children} />
        </Text>
      );
    case 'em':
      return (
        <Text style={styles.italic}>
          <Inlines nodes={node.children} />
        </Text>
      );
    case 'del':
      return (
        <Text style={styles.del}>
          <Inlines nodes={node.children} />
        </Text>
      );
    case 'link': {
      const url = node.url;
      if (!url) return <Inlines nodes={node.children} />;
      return (
        <Text accessibilityRole="link" style={styles.link} onPress={() => openLink(url)} onLongPress={held?.hold}>
          <Inlines nodes={node.children} />
        </Text>
      );
    }
    default:
      return null;
  }
}

const HEADING: TextStyle[] = [{ fontSize: 19, lineHeight: 26 }, { fontSize: 16.5, lineHeight: 23 }, { fontSize: 14.5, lineHeight: 21 }];

const styles = themed(() => StyleSheet.create({
  blocks: { minWidth: 0 },
  text: { fontSize: type.body, lineHeight: type.body * 1.55 },
  heading: { fontWeight: '600', color: colors.champagne },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  quote: { paddingLeft: 12, paddingVertical: 2, borderLeftWidth: 2, borderLeftColor: colors.borderStrong },
  list: { gap: 4 },
  item: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  marker: { minWidth: 14, color: colors.info, fontSize: type.body, lineHeight: type.body * 1.55, textAlign: 'right' },
  itemBody: { flex: 1, minWidth: 0 },
  box: {
    width: 16,
    height: 16,
    marginTop: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.well,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 8 },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  headRow: { backgroundColor: colors.surface },
  lastRow: { borderBottomWidth: 0 },
  cell: { paddingHorizontal: space.inset, paddingVertical: 6 },
  cellText: { color: colors.fg, fontSize: 13, lineHeight: 13 * 1.45 },
  headText: { color: colors.muted },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  del: { textDecorationLine: 'line-through', color: colors.muted },
  link: { color: colors.accent, textDecorationLine: 'underline', textDecorationColor: colors.accentDeep },
  inlineCode: { fontFamily: type.monoFamily, fontSize: type.body * 0.9, backgroundColor: colors.codeBacking, color: colors.codeTint },
}));
