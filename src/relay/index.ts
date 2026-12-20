// Uses the native relay module when it is linked; otherwise (Jest, Expo Go) the app runs on the
// demo relay.

import { Paths } from 'expo-file-system';
import { Platform, TurboModuleRegistry } from 'react-native';

import type * as Bindings from 'gentle-shell-mobile-relay';

import { t } from '../i18n';
import { demoTransport } from './demo';
import { FakeTransport } from './fakeTransport';
import { PairingStartError, type PairingStartErrorKind, type RelayConnection, type RelayListener, type RelayTransport } from './transport';

export const NATIVE_RELAY_MODULE = 'GentleShellMobileRelay';

export type NativeRelayModule = Pick<typeof Bindings, 'connectTailnet'> &
  Partial<Pick<typeof Bindings, 'parsePairingLink' | 'pairHost' | 'connectPaired'>>;

/**
 * Where this phone's pairing key lives: `remote-identity` in a private folder the platform does not
 * back up, found beside the app's cache.
 */
export function identityDir(cache: string = Paths.cache.uri, os: string = Platform.OS): string {
  const path = decodeURIComponent(cache.replace(/^file:\/\//, '')).replace(/\/+$/, '');
  const parent = path.slice(0, path.lastIndexOf('/'));
  return `${parent}/${os === 'ios' ? 'Application Support' : 'no_backup'}/remote-identity`;
}

export function loadNativeRelay(): NativeRelayModule | null {
  if (!TurboModuleRegistry.get(NATIVE_RELAY_MODULE)) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('gentle-shell-mobile-relay') as typeof Bindings;
  } catch (error) {
    console.warn('The native relay failed to load; using the demo relay.', error);
    return null;
  }
}

const parse = (json: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(json);
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
};

function relayErrorText(error: unknown): string | null {
  if (!(error instanceof Error) || !('tag' in error)) return null;
  switch ((error as { tag: unknown }).tag) {
    case 'InvalidMessage': {
      const inner = (error as { inner?: { reason?: unknown } }).inner;
      return t('native.relay.not_json_object', { reason: String(inner?.reason ?? '') });
    }
    case 'NotConnected':
      return t('native.relay.not_up_yet');
    case 'Closed':
      return t('native.relay.connection_closed');
    default:
      return null;
  }
}

/** A `PairingError` from `pair_host` as the app's error; the bridge's own words never carry the link. */
function pairingStartError(error: unknown): PairingStartError | null {
  if (!(error instanceof Error) || !('tag' in error)) return null;
  const kinds: Record<string, PairingStartErrorKind> = { InvalidLink: 'link', InvalidName: 'name', Identity: 'identity' };
  const kind = kinds[String((error as { tag: unknown }).tag)];
  if (!kind) return null;
  return new PairingStartError(kind, t(`native.pairing.fail_${kind}`));
}

type NativeConnection = ReturnType<NativeRelayModule['connectTailnet']>;

function nativeListener(listener: RelayListener & { onPairingCode?(code: string): void }) {
  return {
    onConnected: (json: string) => listener.onConnected(parse(json)),
    onMessage: (json: string) => listener.onMessage(parse(json)),
    onClosed: (reason: string) => listener.onClosed(reason),
    onPairingCode: (code: string) => listener.onPairingCode?.(code),
  };
}

function wrap(conn: NativeConnection): RelayConnection {
  return {
    send: (message) => {
      try {
        conn.send(JSON.stringify(message));
      } catch (error) {
        const text = relayErrorText(error);
        throw text === null ? error : new Error(text);
      }
    },
    close: () => conn.close(),
  };
}

export function fromNative(native: NativeRelayModule, identity: () => string = identityDir): RelayTransport {
  return {
    connectTailnet(host, port, listener) {
      return wrap(native.connectTailnet(host, port, nativeListener(listener)));
    },
    pair(link, deviceName, listener) {
      if (!native.parsePairingLink || !native.pairHost) throw new PairingStartError('unsupported', t('native.pairing.fail_unsupported'));
      try {
        const { host, port, fingerprint } = native.parsePairingLink(link);
        const conn = native.pairHost(link, deviceName, identity(), nativeListener(listener));
        return { connection: wrap(conn), host: { host, port, fingerprint } };
      } catch (error) {
        throw pairingStartError(error) ?? error;
      }
    },
    connectPaired({ host, port, fingerprint }, listener) {
      if (!native.connectPaired) {
        // Never called back synchronously, as the contract says.
        let closed = false;
        setTimeout(() => {
          if (!closed) listener.onClosed(`failed: ${t('native.pairing.fail_unsupported')}`);
          closed = true;
        }, 0);
        return {
          send: () => {
            throw new Error(t('native.relay.connection_closed'));
          },
          close: () => {
            if (closed) return;
            closed = true;
            setTimeout(() => listener.onClosed('closed'), 0);
          },
        };
      }
      return wrap(native.connectPaired(host, port, fingerprint, identity(), nativeListener(listener)));
    },
  };
}

let demo: FakeTransport | null = null;

/** A build made with EXPO_PUBLIC_DEMO=1 runs on the demo relay even with the native module (for screenshots). */
const DEMO_BUILD = process.env.EXPO_PUBLIC_DEMO === '1';

export function getTransport(native: NativeRelayModule | null = loadNativeRelay(), demoBuild: boolean = DEMO_BUILD): RelayTransport {
  if (native && !demoBuild) return fromNative(native);
  demo ??= demoTransport();
  return demo;
}

export function isDemoTransport(transport: RelayTransport): boolean {
  return transport instanceof FakeTransport;
}
