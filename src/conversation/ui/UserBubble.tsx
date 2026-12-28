import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { Markdown } from '../../markdown/Markdown';
import { colors, radius } from '../../theme';
import { Glyph } from '../../theme/Glyph';
import { Copyable } from '../../ui/Copyable';
import { foldMessage } from '../display';
import { cleanName, splitFiles } from '../files';
import type { TranscriptImage, UserItem } from '../types';
import { useExpanded } from './hooks';
import { TranscriptPicture } from './RefImage';
import { themed, useTheme } from '../../theme/store';


export function UserBubble({ item }: { item: UserItem }) {
  useTheme();
  const t = useT();
  const [open, toggle] = useExpanded(`${item.key}/fold`);
  const { text, files } = useMemo(() => splitFiles(item.text, item.images.length), [item.text, item.images.length]);
  const folded = useMemo(() => foldMessage(text), [text]);
  const shown = folded && !open ? folded.head : text;
  const toggleLabel = folded ? (open ? t('session.cards.show_less') : `${folded.hidden} ${t('session.cards.more_lines')}`) : '';
  return (
    <View style={styles.line}>
      <Copyable text={text} style={styles.bubble}>
        {item.images.length ? <Tiles images={item.images} /> : null}
        {shown.trim() ? <Markdown text={shown} /> : null}
        {files.length ? <Files names={files.map(cleanName)} /> : null}
        {folded ? (
          <Pressable accessibilityRole="button" accessibilityLabel={toggleLabel} accessibilityState={{ expanded: open }} onPress={toggle} hitSlop={8} style={styles.toggle}>
            <Text style={styles.toggleText}>{toggleLabel}</Text>
            <Glyph name={open ? 'chevron-up' : 'chevron-down'} color={colors.muted} size={12} />
          </Pressable>
        ) : null}
      </Copyable>
    </View>
  );
}

function Files({ names }: { names: string[] }) {
  useTheme();
  const t = useT();
  return (
    <View accessible accessibilityLabel={`${t('phone.ui.sent_files')}: ${names.join(', ')}`} style={styles.files}>
      {names.map((name, i) => (
        <View key={i} style={styles.file}>
          <Glyph name="file-text" color={colors.muted} size={12} />
          <Text style={styles.fileName} numberOfLines={1} ellipsizeMode="middle">
            {name}
          </Text>
        </View>
      ))}
    </View>
  );
}

function Tiles({ images }: { images: TranscriptImage[] }) {
  useTheme();
  const t = useT();
  return (
    <View style={styles.tiles} accessibilityLabel={t('native.conversation.images')}>
      {images.map((img, i) => (
        <View key={i} style={styles.tile}>
          <TranscriptPicture image={img} label={t('native.conversation.image_n', { n: i + 1 })} style={styles.image} placeholder={[styles.image, styles.ref]} />
          <Text style={styles.badge}>{`#${i + 1}`}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  line: { flexDirection: 'row', justifyContent: 'flex-end' },
  bubble: { maxWidth: '85%', minWidth: 0, gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderRadius: radius.card, backgroundColor: colors.raised },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: -4, paddingVertical: 2 },
  toggleText: { color: colors.muted, fontSize: 11 },
  files: { gap: 4 },
  file: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fileName: { flexShrink: 1, color: colors.muted, fontSize: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: { width: 160, height: 120 },
  image: { width: 160, height: 120, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.borderStrong, resizeMode: 'cover' },
  ref: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    left: 3,
    bottom: 3,
    paddingHorizontal: 4,
    borderRadius: 4,
    overflow: 'hidden',
    fontFamily: 'monospace',
    fontSize: 10,
    color: colors.info,
    backgroundColor: colors.well,
  },
}));
