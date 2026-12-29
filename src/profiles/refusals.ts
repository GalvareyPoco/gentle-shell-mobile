import { t } from '../i18n';
import type { Unwritten } from '../settings/desktopConfig';

export const withoutPeriod = (why: string) => why.replace(/\.$/, '');

export function notSaved(store: string, { kind, why }: Unwritten, unreachable: string, gone: boolean): string {
  switch (kind) {
    case 'conflict':
      return `${t('profiles.error.conflict_prefix')}${store}${t(gone ? 'profiles.error.conflict_deleted_suffix' : 'profiles.error.conflict_suffix')}`;
    case 'busy':
      return `${t('profiles.error.busy_save_prefix')}${store}${t('profiles.error.busy_save_suffix')}`;
    case 'unknown':
      return t(gone ? 'native.profiles.write_unknown_gone' : 'native.profiles.write_unknown', { why: withoutPeriod(why), store });
    case 'blocked':
      return why;
    case 'unreachable':
      return `${t('profiles.error.not_saved_prefix')} ${unreachable}${store === 'profiles' ? t('native.profiles.edits_stay_until_back') : ''}`;
    case 'refused':
      return `${t('profiles.error.not_saved_prefix')} ${why}`;
  }
}

export function notWrittenAfterSave(store: string, { kind, why }: Unwritten, unreachable: string): string {
  const notWritten = (reason: string) => t('native.profiles.store_not_written', { store, why: withoutPeriod(reason) });
  switch (kind) {
    case 'conflict':
      return notWritten(t('native.profiles.pins_store_changed'));
    case 'busy':
      return notWritten(t('native.profiles.applying_now'));
    case 'unknown':
      return t('native.profiles.store_write_unknown', { store, why: withoutPeriod(why) });
    case 'blocked':
      return why;
    case 'unreachable':
      return notWritten(unreachable);
    case 'refused':
      return notWritten(why);
  }
}

export const followUpReason = ({ kind, why }: Unwritten, changed: string): string => (kind === 'conflict' ? changed : withoutPeriod(why));
