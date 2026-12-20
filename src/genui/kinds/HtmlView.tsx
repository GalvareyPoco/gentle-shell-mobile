import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useT } from '../../i18n';
import { colors, radius, space, type } from '../../theme';
import type { HtmlSpec } from '../types';
import { str } from '../util';
import type { KindProps } from './props';
import { themed, useTheme } from '../../theme/store';

export interface HtmlPage {
  id: string;
  version: number;
  document: string;
  html: string;
  height: number;
  data: unknown;
  full: boolean;
}

export type RenderHtml = (page: HtmlPage) => ReactNode;

/**
 * The page's whole sandbox: a WebView has no iframe `sandbox` attribute, so what `default-src` does
 * not cover (forms, the base URL) is closed here, as the desktop's policy does.
 */
export const HTML_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";

export function htmlDocument(spec: HtmlSpec): string {
  const data = JSON.stringify(spec.data ?? null).replace(/</g, '\\u003c');
  return (
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${HTML_CSP}">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1"><script>window.gentleUi={data:${data}};</script>${str(spec.html)}`
  );
}

export const htmlHeight = (spec: HtmlSpec): number => Math.min(1200, Math.max(160, Number(spec.height) || 420));

export function HtmlView({ surface, full, renderHtml }: KindProps<'html'> & { renderHtml?: RenderHtml }) {
  useTheme();
  const t = useT();
  const spec = surface.spec;
  if (!renderHtml) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{t('native.genui.page_unshown')}</Text>
        <Text style={styles.body}>{t('native.genui.page_unshown_why')}</Text>
      </View>
    );
  }
  const height = htmlHeight(spec);
  return (
    <View style={[styles.page, full ? styles.full : { height }]}>
      {renderHtml({
        id: surface.id,
        version: surface.version,
        document: htmlDocument(spec),
        html: str(spec.html),
        height,
        data: spec.data ?? null,
        full: !!full,
      })}
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { gap: 4, padding: space.inset, borderRadius: radius.row, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.edge },
  title: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  body: { color: colors.muted, fontSize: type.meta },
  page: { borderRadius: radius.row, overflow: 'hidden', backgroundColor: colors.surface },
  full: { flex: 1 },
}));
