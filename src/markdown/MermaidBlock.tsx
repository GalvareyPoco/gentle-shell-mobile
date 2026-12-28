import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DiagramView } from '../genui/kinds/DiagramView';
import { mermaidDiagram } from '../genui/layout/mermaid';
import type { SurfaceOf } from '../genui/types';
import { useT } from '../i18n';
import { colors, radius, space, type } from '../theme';
import { Copyable, HeldText } from '../ui/Copyable';
import { CodeBlock, codeStyles, CopyButton } from './CodeBlock';
import { themed, useTheme } from '../theme/store';

export function MermaidBlock({ code }: { code: string }) {
  useTheme();
  const t = useT();
  const spec = useMemo(() => mermaidDiagram(code), [code]);
  const [source, setSource] = useState(false);
  if (!spec) return <CodeBlock code={code} lang="mermaid" />;
  const surface = { id: 'mermaid', version: 0, kind: 'diagram', title: '', spec, closed: false } as unknown as SurfaceOf<'diagram'>;
  return (
    <Copyable text={code} mono style={codeStyles.code}>
      <View style={codeStyles.head}>
        <Text style={codeStyles.lang} numberOfLines={1}>
          Mermaid
        </Text>
        <View style={codeStyles.end}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={source ? t('native.markdown.show_diagram') : t('native.files.show_source')}
            onPress={() => setSource((was) => !was)}
            hitSlop={4}
            style={({ pressed }) => [styles.toggle, pressed && { backgroundColor: colors.surfaceHover }]}
          >
            <Text style={styles.toggleText}>{source ? t('genui.panel.title.diagram') : t('native.files.source')}</Text>
          </Pressable>
          <CopyButton code={code} />
        </View>
      </View>
      {source ? (
        <HeldText style={codeStyles.body}>{code}</HeldText>
      ) : (
        <View style={styles.figure} onStartShouldSetResponder={keepsItsTouches}>
          <DiagramView surface={surface} />
          <Text style={styles.caption}>{t('native.markdown.mermaid_diagram')}</Text>
        </View>
      )}
    </Copyable>
  );
}

const keepsItsTouches = () => true;

const styles = themed(() => StyleSheet.create({
  toggle: { height: 32, paddingHorizontal: space.inset, justifyContent: 'center', borderRadius: radius.row },
  toggleText: { color: colors.muted, fontSize: type.tab, fontWeight: '600' },
  figure: { gap: space.gap, padding: space.gap },
  caption: { color: colors.muted, fontSize: type.meta, textAlign: 'center' },
}));
