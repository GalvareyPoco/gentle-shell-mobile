import { useEffect, useState } from 'react';

import type { ConversationRelay } from '../conversation/relayPort';
import { DesktopLink } from './desktopLink';

export function useDesktopLink(relay: ConversationRelay, session: string): DesktopLink {
  const [link] = useState(() => new DesktopLink(relay, session));
  useEffect(() => () => link.stop(), [link]);
  return link;
}
