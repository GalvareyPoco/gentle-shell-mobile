import { useMemo } from 'react';

import { useT } from '../../i18n';
import { colors } from '../../theme';
import type { CenterSession } from '../rules';
import type { Message, Party } from './traffic';

export type Names = (message: Message) => readonly [string, string];

export function useNames(sessions: readonly CenterSession[]): Names {
  const t = useT();
  return useMemo(() => {
    const here = new Map(sessions.map((session) => [session.key, session]));
    const nameOf = (party: Party, then: string): string => {
      switch (party.at) {
        case 'you':
          return t('command_center.you');
        case 'session':
          return here.get(party.key)?.title || then || t('command_center.new_session');
        case 'agent':
          return here.get(party.key)?.subagents?.shown.find((one) => one.id === party.id)?.name || then || t('command_center.a_subagent');
        case 'away':
          return then || t('command_center.another_session');
      }
    };
    return ({ from, to, names: [writes, gets] }) => [nameOf(from, writes), nameOf(to, gets)];
  }, [sessions, t]);
}

export function messageColor({ from, to, kind }: Message): string {
  if (from.at !== 'agent' && to.at !== 'agent') return colors.petal;
  switch (kind) {
    case 'reply':
      return colors.info;
    case 'question':
      return colors.warning;
    case 'result':
      return colors.success;
    case 'failure':
      return colors.danger;
    default:
      return colors.petal;
  }
}
