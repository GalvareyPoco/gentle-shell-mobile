// The remote machine wrote the link, so only a plain link opens, after the user confirms the exact
// URL shown.

import { Linking, StyleSheet, Text, View } from 'react-native';

import { t, useT, type TextKey } from '../../i18n';
import { colors, space, type } from '../../theme';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button } from '../../ui/common';
import { themed, useTheme } from '../../theme/store';

/**
 * The longest link that opens: 2048 characters, the limit browsers and search engines have long
 * treated as the safe maximum, and far more than a link a person can read in a sheet.
 */
export const LINK_MAX_LENGTH = 2048;

export type LinkCheck = { ok: true; url: string; host: string } | { ok: false; reason: string };

/** A refusal's reason, in the active language when the link is checked. */
const refused = (key: TextKey, params?: Record<string, number>): LinkCheck => ({ ok: false, reason: t(key, params) });
const SCHEME_REASON = 'native.link.scheme';
const HOST_REASON = 'native.link.host';
const NUMERIC_REASON = 'native.link.numeric';
const MAPPED_REASON = 'native.link.mapped';

/** One DNS label: letters, digits and inner hyphens, 1 to 63 characters. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
/** One part of a plain dotted quad: 0 to 255 in decimal, no leading zero. */
const QUAD_PART = /^(?:0|[1-9][0-9]{0,2})$/;

/** Whether `host` is exactly four decimal parts from 0 to 255 with no leading zeros. */
function isDottedQuad(host: string): boolean {
  const parts = host.split('.');
  return parts.length === 4 && parts.every((part) => QUAD_PART.test(part) && Number(part) <= 255);
}

/** The eight 16-bit groups of the IPv6 address written inside the brackets, or null when it is malformed. */
function ipv6Groups(address: string): number[] | null {
  if (!/^[0-9a-f:.]+$/.test(address)) return null;
  let hex = address;
  let tail: number[] = [];
  if (address.includes('.')) {
    const at = address.lastIndexOf(':');
    if (at < 0) return null;
    const quad = address.slice(at + 1);
    if (!isDottedQuad(quad)) return null;
    const [a, b, c, d] = quad.split('.').map(Number);
    tail = [a * 256 + b, c * 256 + d];
    hex = address.slice(0, at);
    // `…::1.2.3.4`: the `::` lost its second colon with the quad.
    if (hex.endsWith(':')) hex += ':';
  }
  const halves = hex.split('::');
  if (halves.length > 2) return null;
  const parse = (half: string): number[] | null => {
    if (half === '') return [];
    const groups = half.split(':');
    return groups.every((group) => /^[0-9a-f]{1,4}$/.test(group)) ? groups.map((group) => parseInt(group, 16)) : null;
  };
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if (!head || !rest) return null;
  const known = head.length + rest.length + tail.length;
  if (halves.length === 1) return known === 8 ? [...head, ...tail] : null;
  return known <= 7 ? [...head, ...new Array<number>(8 - known).fill(0), ...rest, ...tail] : null;
}

/**
 * Whether an IPv6 address stands for an IPv4 one: IPv4-mapped (`::ffff:a.b.c.d`) or IPv4-compatible
 * (`::a.b.c.d`, other than `::` and `::1`).
 */
function standsForIpv4(groups: number[]): boolean {
  const zero = (count: number) => groups.slice(0, count).every((group) => group === 0);
  if (zero(5) && groups[5] === 0xffff) return true;
  return zero(6) && !(groups[6] === 0 && groups[7] <= 1);
}

/** Whether `url` may be handed to the browser, and the host it goes to. */
export function checkLink(url: string, options: { maxLength?: number } = {}): LinkCheck {
  const max = options.maxLength ?? LINK_MAX_LENGTH;
  if (url.length > max) return refused('native.link.too_long', { max });
  if (!/^[\x21-\x7e]*$/.test(url)) {
    return refused('native.link.not_ascii');
  }
  if (url.includes('\\')) return refused('native.link.backslash');
  const parts = /^https?:\/\/([^/?#]*)(?:[/?#].*)?$/i.exec(url);
  if (!parts) return refused(SCHEME_REASON);
  const authority = parts[1];
  if (authority.includes('@')) {
    return refused('native.link.userinfo');
  }
  const hostPort = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(authority);
  if (!hostPort) return refused(HOST_REASON);
  const [, rawHost, port] = hostPort;
  if (port !== undefined && !(/^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535)) {
    return refused('native.link.port');
  }
  const host = rawHost.toLowerCase();
  if (host.startsWith('[')) {
    const groups = ipv6Groups(host.slice(1, -1));
    if (!groups) return refused(HOST_REASON);
    if (standsForIpv4(groups)) return refused(MAPPED_REASON);
    return { ok: true, url, host };
  }
  const labels = host.split('.');
  if (!host || host.length > 253 || !labels.every((label) => LABEL.test(label))) return refused(HOST_REASON);
  const last = labels[labels.length - 1];
  if ((/^[0-9]+$/.test(last) || last.startsWith('0x')) && !isDottedQuad(host)) return refused(NUMERIC_REASON);
  if (labels.some((label) => label.startsWith('xn--'))) {
    return refused('native.link.punycode');
  }
  return { ok: true, url, host };
}

/** How a refused link is shown: its text, and what the app says about a cut. */
export interface VisibleLink {
  /** The link's first `LINK_MAX_LENGTH` characters, every one outside printable ASCII and space written as `\u{…}`. */
  text: string;
  /** Said apart from `text` when the link was cut; null when it was not. */
  cut: string | null;
}

export function visibleLink(url: string): VisibleLink {
  let end = Math.min(url.length, LINK_MAX_LENGTH);
  const last = url.charCodeAt(end - 1);
  if (end < url.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
  // Character by character, not a `/u` regex: a transpiled one misplaces a lone surrogate, and an
  // escape must stand exactly where its character is.
  const text = Array.from(url.slice(0, end), (char) =>
    char.length === 1 && char >= ' ' && char <= '~' ? char : `\\u{${char.codePointAt(0)!.toString(16).toUpperCase()}}`,
  ).join('');
  const cut = end < url.length ? t('native.link.cut', { more: url.length - end, all: url.length }) : null;
  return { text, cut };
}

export function LinkSheet({ url, onClose }: { url: string; onClose(): void }) {
  useTheme();
  const tr = useT();
  const link = checkLink(url);
  if (link.ok) {
    return (
      <BottomSheet title={tr('native.link.open_title')} onClose={onClose}>
        <Text accessibilityLabel={tr('native.link.goes_to', { host: link.host })} style={styles.host}>
          {link.host}
        </Text>
        <Text selectable style={styles.url}>
          {link.url}
        </Text>
        <View style={styles.actions}>
          <Button
            kind="danger"
            label={tr('native.link.open')}
            onPress={() => {
              onClose();
              void Linking.openURL(link.url).catch(() => undefined);
            }}
          />
          <Button kind="secondary" label={tr('session.dialogs.cancel')} onPress={onClose} />
        </View>
      </BottomSheet>
    );
  }
  const shown = visibleLink(url);
  return (
    <BottomSheet title={tr('native.link.not_opened')} onClose={onClose}>
      <Text style={styles.body}>{link.reason}</Text>
      <Text style={styles.body}>{tr('native.link.output_had')}</Text>
      <Text selectable style={styles.url}>
        {shown.text}
      </Text>
      {shown.cut ? <Text style={styles.cut}>{shown.cut}</Text> : null}
      <View style={styles.actions}>
        <Button kind="secondary" label={tr('native.common.ok')} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

const styles = themed(() => StyleSheet.create({
  host: { color: colors.fg, fontSize: type.title, fontWeight: '600' },
  body: { color: colors.muted, fontSize: type.body, lineHeight: type.body * 1.5 },
  url: { color: colors.muted, fontSize: type.mono, fontFamily: type.monoFamily },
  // The app's words about the cut, in the body font and the warning color: never mistaken for the link's text.
  cut: { color: colors.warning, fontSize: type.tab, fontStyle: 'italic' },
  actions: { gap: space.gap, marginTop: space.gap },
}));
