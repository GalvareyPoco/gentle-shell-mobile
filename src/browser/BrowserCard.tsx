import { forwardRef, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT, type Translate } from '../i18n';
import { colors, island, radius, space, touch, type } from '../theme';
import { themed, useTheme } from '../theme/store';
import { Button } from '../ui/common';
import type { BrowserViewHandle, BrowserWebViewProps, NavState } from './BrowserWebView';
import { BrowserIcon, type BrowserIconName } from './icons';
import type { Placement } from './placement';
import { resolvePage, type PageMachine, type Probe, type Reach } from './reach';
import type { BrowserPage } from './store';
import { designSlug, hostLabel, isLoopbackUrl, isWebUrl, shownAddress, typedAddress } from './url';

export interface BrowserCardProps {
  page: BrowserPage;
  placement: Placement;
  machine: PageMachine | null;
  probe: Probe;
  onAddress(url: string): void;
  onHide(): void;
  onClose(): void;
  onDock(docked: boolean): void;
  openExternal?(url: string): void;
}

const originOf = (url: string) => /^https?:\/\/[^/?#]*/i.exec(url)?.[0] ?? '';

function titleOf(page: BrowserPage, address: string, t: Translate): string {
  if (!page.url) return t('browser.new_page');
  if (page.design) {
    const slug = designSlug(page.url);
    return slug ? t('native.browser.design_title', slug) : t('workspace.browser.design_canvas');
  }
  return hostLabel(address);
}

/** The page's WebView module, loaded only when a page shows (as the shell's backdrop is): the shell never needs it otherwise. */
const PageView = forwardRef<BrowserViewHandle, BrowserWebViewProps>(function PageView(props, ref) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { BrowserWebView } = require('./BrowserWebView') as typeof import('./BrowserWebView');
  return <BrowserWebView ref={ref} {...props} />;
});

const defaultExternal = (url: string) => {
  if (isWebUrl(url)) Linking.openURL(url).catch(() => undefined);
};

export function BrowserCard({ page, placement, machine, probe, onAddress, onHide, onClose, onDock, openExternal = defaultExternal }: BrowserCardProps) {
  useTheme();
  const t = useT();
  const view = useRef<BrowserViewHandle | null>(null);
  const [editing, setEditing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Pages that aren't an agent's loopback load as they are, at once; the others after the probe.
  const direct = !page.agent || !isLoopbackUrl(page.url);
  const [probed, setProbed] = useState<{ key: string; reach: Reach } | null>(null);
  const probeRef = useRef(probe);
  useEffect(() => {
    probeRef.current = probe;
  });
  const key = `${page.url}|${machine?.name ?? ''}|${machine?.host ?? ''}|${attempt}`;
  useEffect(() => {
    if (!page.url || direct) return;
    let live = true;
    void resolvePage({ url: page.url, agent: page.agent }, machine, probeRef.current).then((reach) => {
      if (live) setProbed({ key, reach });
    });
    return () => {
      live = false;
    };
    // `key` names everything the answer depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, direct]);
  const reach: Reach | null = !page.url ? null : direct ? { kind: 'direct', url: page.url } : probed?.key === key ? probed.reach : null;
  const target = reach && reach.kind !== 'unreachable' ? reach.url : null;
  // A popup's page loads in this card, until the card's own page changes.
  const [popup, setPopup] = useState<{ base: string; url: string } | null>(null);
  const loaded = target && popup?.base === target ? popup.url : target;
  const [nav, setNav] = useState<{ base: string; state: NavState } | null>(null);
  const state = loaded && nav?.base === loaded ? nav.state : null;
  const showing = !!loaded && !editing;

  // A reload asked from outside (the agent opened it again, the canvas refreshed) reloads a page shown.
  const reloads = useRef(page.reloads);
  useEffect(() => {
    if (reloads.current === page.reloads) return;
    reloads.current = page.reloads;
    if (showing) view.current?.reload();
  }, [page.reloads, showing]);

  // The address shown: the page's current one, with the machine's address put back to the agent's.
  const current = state?.url ?? loaded ?? page.url;
  let address = current;
  if (reach?.kind === 'machine') {
    const from = originOf(reach.url);
    if (from && current.toLowerCase().startsWith(from.toLowerCase())) address = originOf(page.url) + current.slice(from.length);
  }
  const shown = reach?.kind === 'machine' ? t('native.browser.through', { address: shownAddress(address), host: reach.host }) : shownAddress(address);
  const title = titleOf(page, address, t);
  const wide = placement.kind !== 'sheet';
  const docked = placement.kind === 'docked';
  const blank = !page.url;

  return (
    <View testID="browser-card" style={[styles.card, docked ? styles.docked : styles.floating]}>
      <View style={styles.header}>
        <BrowserIcon name={page.design ? 'palette' : 'globe'} color={colors.petal} size={14} />
        <View style={styles.titles}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {!blank ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('native.browser.edit_address')} onPress={() => setEditing(true)} hitSlop={6}>
              <Text style={styles.address} numberOfLines={1}>
                {shown}
              </Text>
            </Pressable>
          ) : null}
        </View>
        <HeaderButton icon="arrow-left" label={t('native.browser.back')} disabled={!showing || !state?.canGoBack} onPress={() => view.current?.goBack()} />
        <HeaderButton icon="arrow-right" label={t('native.browser.forward')} disabled={!showing || !state?.canGoForward} onPress={() => view.current?.goForward()} />
        <HeaderButton icon="rotate-cw" label={t('browser.reload')} disabled={!showing} onPress={() => view.current?.reload()} />
        <HeaderButton icon="arrow-up-right" label={t('browser.open_external')} disabled={!showing} onPress={() => openExternal(current)} />
        {wide ? <HeaderButton icon={docked ? 'picture-in-picture-2' : 'panel-right'} label={docked ? t('browser.mode.float') : t('browser.mode.dock')} onPress={() => onDock(!docked)} /> : null}
        <HeaderButton icon="minus" label={t('workspace.browser.hide')} onPress={onHide} />
        <HeaderButton icon="x" label={t('browser.close')} onPress={onClose} />
      </View>
      <View style={styles.body}>
        {blank || editing ? (
          <AddressForm
            initial={blank ? '' : address}
            onOpen={(url) => {
              setEditing(false);
              onAddress(url);
            }}
            onCancel={blank ? undefined : () => setEditing(false)}
          />
        ) : reach === null ? (
          <View style={styles.note}>
            <Text style={styles.noteText}>{t('native.browser.checking', { address: shownAddress(page.url) })}</Text>
          </View>
        ) : reach.kind === 'unreachable' ? (
          <View style={styles.note}>
            <Text style={styles.noteTitle}>{t('native.browser.unreachable_title')}</Text>
            <Text style={styles.noteText}>
              {reach.reason === 'machine'
                ? t('native.browser.unreachable_machine', { address: reach.address })
                : t('native.browser.unreachable_loopback', { address: reach.address, machine: reach.machine, host: machine?.host ?? '' })}
            </Text>
            <Button small label={t('native.browser.retry')} onPress={() => setAttempt((n) => n + 1)} />
          </View>
        ) : loaded ? (
          <PageView
            ref={view}
            url={loaded}
            onNav={(s) => setNav({ base: loaded, state: s })}
            onOpen={(url) => target && setPopup({ base: target, url })}
          />
        ) : null}
      </View>
    </View>
  );
}

function HeaderButton({ icon, label, disabled, onPress }: { icon: BrowserIconName; label: string; disabled?: boolean; onPress(): void }) {
  useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: (touch - 32) / 2, bottom: (touch - 32) / 2 }}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <BrowserIcon name={icon} color={disabled ? colors.faint : colors.muted} size={14} />
    </Pressable>
  );
}

function AddressForm({ initial, onOpen, onCancel }: { initial: string; onOpen(url: string): void; onCancel?: () => void }) {
  useTheme();
  const t = useT();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    const result = typedAddress(text);
    if (result.ok) {
      setError(null);
      onOpen(result.url);
    } else setError(result.reason === 'scheme' ? t('native.browser.scheme_refused', { scheme: result.scheme }) : t('browser.address_error'));
  };
  return (
    <View style={styles.form}>
      <TextInput
        value={text}
        onChangeText={(v) => {
          setText(v);
          setError(null);
        }}
        onSubmitEditing={submit}
        placeholder={t('browser.address_placeholder')}
        placeholderTextColor={colors.faint}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        keyboardType="url"
        returnKeyType="go"
        selectTextOnFocus
        style={[styles.field, error ? styles.fieldBad : null]}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button small kind="primary" label={t('native.browser.open')} onPress={submit} />
        {onCancel ? <Button small label={t('browser.cancel')} onPress={onCancel} /> : null}
      </View>
    </View>
  );
}

const styles = themed(() => StyleSheet.create({
  card: { flex: 1 },
  floating: island(),
  docked: { backgroundColor: colors.panel, borderRadius: radius.row + 4, borderWidth: 1, borderColor: colors.panelEdge, overflow: 'hidden' },
  header: { minHeight: 38, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 4 },
  titles: { flex: 1, minWidth: 0, marginLeft: 2 },
  title: { color: colors.fg, fontSize: type.tab, fontWeight: '500' },
  address: { color: colors.faint, fontSize: type.meta, fontFamily: type.monoFamily },
  button: { width: 30, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  pressed: { backgroundColor: colors.surfaceHover },
  body: { flex: 1, marginHorizontal: 6, marginBottom: 6, borderRadius: 12, backgroundColor: colors.well, overflow: 'hidden' },
  form: { padding: 12, gap: 6 },
  field: { minHeight: 34, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.well, borderWidth: 1, borderColor: colors.border, color: colors.fg, fontSize: type.body },
  fieldBad: { borderColor: colors.danger },
  error: { color: colors.danger, fontSize: type.meta },
  actions: { flexDirection: 'row', gap: space.gap, paddingTop: 4 },
  note: { padding: space.inset, gap: 8, alignItems: 'flex-start' },
  noteTitle: { color: colors.fg, fontSize: type.tab, fontWeight: '600' },
  noteText: { color: colors.muted, fontSize: type.meta, lineHeight: type.meta * 1.5 },
}));
