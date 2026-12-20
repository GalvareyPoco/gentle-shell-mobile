import { Platform } from 'react-native';

import { t } from '../i18n';
import type { PairingStartErrorKind } from './transport';

export type PairingFailureKind =
  | 'code'
  | 'declined'
  | 'unanswered'
  | 'not_paired'
  | 'fingerprint'
  | 'unreachable'
  | 'timeout'
  | 'refused'
  | 'failed';

const KINDS: readonly PairingFailureKind[] = ['code', 'declined', 'unanswered', 'not_paired', 'fingerprint', 'unreachable', 'timeout', 'refused', 'failed'];

export function pairingFailureKind(reason: string): PairingFailureKind {
  const colon = reason.indexOf(': ');
  const head = colon < 0 ? '' : reason.slice(0, colon);
  return (KINDS as readonly string[]).includes(head) ? (head as PairingFailureKind) : 'failed';
}

export function isPairingRefusal(reason: string): boolean {
  const kind = pairingFailureKind(reason);
  return kind === 'not_paired' || kind === 'fingerprint' || kind === 'declined' || kind === 'code';
}

export function describePairingFailure(kind: PairingFailureKind | PairingStartErrorKind, host: string): string {
  switch (kind) {
    case 'code':
      return t('native.pairing.fail_code', { host });
    case 'declined':
      return t('native.pairing.fail_declined', { host });
    case 'unanswered':
      return t('native.pairing.fail_unanswered', { host });
    case 'not_paired':
      return t('native.pairing.fail_not_paired', { host });
    case 'fingerprint':
      return t('native.pairing.fail_fingerprint', { host });
    case 'unreachable':
      return t('native.pairing.fail_unreachable', { host });
    case 'timeout':
      return t('native.pairing.fail_timeout', { host });
    case 'refused':
      return t('native.pairing.fail_refused', { host });
    case 'link':
      return t('native.pairing.fail_link');
    case 'name':
      return t('native.pairing.fail_name');
    case 'identity':
      return t('native.pairing.fail_identity');
    case 'unsupported':
      return t('native.pairing.fail_unsupported');
    default:
      return t('native.pairing.fail_failed', { host });
  }
}

export function defaultDeviceName(): string {
  if (Platform.OS === 'ios') return Platform.isPad ? 'iPad' : 'iPhone';
  const constants = (Platform.constants ?? {}) as { Manufacturer?: unknown; Model?: unknown };
  const model = typeof constants.Model === 'string' ? constants.Model.trim() : '';
  const maker = typeof constants.Manufacturer === 'string' ? constants.Manufacturer.trim() : '';
  const name = [maker, model].filter(Boolean).join(' ');
  return name || 'Android';
}
