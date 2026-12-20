import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../i18n';
import { alpha, colors, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { BottomSheet } from '../ui/BottomSheet';
import { BrowserIcon, type BrowserIconName } from './icons';
import type { BrowserPage } from './store';
import { designSlug, hostLabel, shownAddress } from './url';

export interface BrowserTrayProps {
  pages: readonly BrowserPage[];
  onNewPage(): void;
  onOpen(id: number): void;
  onShow(id: number): void;
  onHide(id: number): void;
  onHideAll(): void;
  onCloseTray(): void;
  onClosePage(id: number): void;
}

export function BrowserTray({ pages, onNewPage, onOpen, onShow, onHide, onHideAll, onCloseTray, onClosePage }: BrowserTrayProps) {
  useTheme();
  const t = useT();
  const titleOf = (page: BrowserPage) => {
    if (!page.url) return t('browser.new_page');
    if (page.design) {
      const slug = designSlug(page.url);
      return slug ? t('native.browser.design_title', slug) : t('workspace.browser.design_canvas');
    }
    return hostLabel(page.url);
  };
  return (
    <BottomSheet title={t('workspace.browser.pages')} onClose={onCloseTray}>
      {pages.some((p) => p.shown) ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('workspace.browser.hide_all')} onPress={onHideAll} style={({ pressed }) => [styles.hideAll, pressed && styles.pressed]}>
          <Text style={styles.hideAllText}>{t('workspace.browser.hide_all')}</Text>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={t('browser.new_page')} onPress={onNewPage} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
        <View style={styles.newIcon}>
          <BrowserIcon name="plus" color={colors.muted} size={12} />
        </View>
        <Text style={styles.newText}>{t('browser.new_page')}</Text>
      </Pressable>
      {pages.map((page) => {
        const title = titleOf(page);
        const tint = page.shown ? colors.accent : colors.faint;
        const meta = [page.source, page.url ? shownAddress(page.url) : ''].filter(Boolean).join('  ·  ');
        const icon: BrowserIconName = page.design ? 'palette' : 'globe';
        return (
          <View key={page.id} style={styles.row}>
            <View style={[styles.iconBox, { backgroundColor: alpha(tint, 0.12) }]}>
              <BrowserIcon name={icon} color={tint} size={12} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ selected: page.shown }} onPress={() => onOpen(page.id)} style={styles.text}>
              <Text style={[styles.title, page.shown && styles.titleShown]} numberOfLines={1}>
                {title}
              </Text>
              {meta ? (
                <Text style={styles.meta} numberOfLines={1}>
                  {meta}
                </Text>
              ) : null}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={page.shown ? t('native.browser.hide_page', title) : t('native.browser.show_page', title)}
              onPress={() => (page.shown ? onHide(page.id) : onShow(page.id))}
              style={({ pressed }) => [styles.small, pressed && styles.pressed]}
            >
              <BrowserIcon name={page.shown ? 'eye-off' : 'eye'} color={colors.muted} size={14} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('native.browser.close_page', title)} onPress={() => onClosePage(page.id)} style={({ pressed }) => [styles.small, pressed && styles.pressed]}>
              <BrowserIcon name="x" color={colors.muted} size={14} />
            </Pressable>
          </View>
        );
      })}
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  hideAll: { alignSelf: 'flex-end', height: 32, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6 },
  hideAllText: { color: colors.muted, fontSize: type.meta },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, minHeight: 48, borderRadius: 8 },
  pressed: { backgroundColor: colors.surfaceHover },
  newIcon: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  newText: { color: colors.fg, fontSize: type.tab },
  iconBox: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, paddingVertical: 8, gap: 2 },
  title: { color: colors.muted, fontSize: type.tab },
  titleShown: { color: colors.fg },
  meta: { color: colors.faint, fontSize: 11 },
  small: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
}));
