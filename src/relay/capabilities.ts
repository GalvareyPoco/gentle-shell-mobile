import type { TextKey } from '../i18n';
import type { RelayMessage } from './protocol';

export interface Capabilities {
  exec: boolean;
  terminalSessions: boolean;
  files: boolean;
  engram: boolean;
  botDefinitions: boolean;
  botDelete: boolean;
  botAssignments: boolean;
  botAssignmentReplies: boolean;
  botAssignmentRuns: boolean;
  botActivations: boolean;
  host: boolean;
  login: boolean;
  restartIfIdle: boolean;
}

export type Capability = keyof Capabilities;

const FLAGS: Capability[] = [
  'exec',
  'terminalSessions',
  'files',
  'engram',
  'botDefinitions',
  'botDelete',
  'botAssignments',
  'botAssignmentReplies',
  'botAssignmentRuns',
  'botActivations',
  'host',
  'login',
  'restartIfIdle',
];

export function parseCapabilities(hello: RelayMessage | null | undefined): Capabilities {
  const out = {} as Capabilities;
  for (const flag of FLAGS) out[flag] = hello?.[flag] === true;
  return out;
}

export const NO_CAPABILITIES: Capabilities = parseCapabilities(null);

export const OFFERS: Record<Capability, TextKey> = {
  exec: 'native.relay.offer.exec',
  terminalSessions: 'native.relay.offer.terminal_sessions',
  files: 'native.relay.offer.files',
  engram: 'native.relay.offer.engram',
  botDefinitions: 'native.relay.offer.bot_definitions',
  botDelete: 'native.relay.offer.bot_delete',
  botAssignments: 'native.relay.offer.bot_assignments',
  botAssignmentReplies: 'native.relay.offer.bot_assignment_replies',
  botAssignmentRuns: 'native.relay.offer.bot_assignment_runs',
  botActivations: 'native.relay.offer.bot_activations',
  host: 'native.relay.offer.host',
  login: 'native.relay.offer.login',
  restartIfIdle: 'native.relay.offer.restart',
};
