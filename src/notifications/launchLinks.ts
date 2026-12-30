import { Linking } from 'react-native';

import { loadLaunchModule } from '../../modules/gentle-unifiedpush';
import type { PushLinking } from './push/controller';

let opened: { link: string | null } | null = null;

export function readLaunchLink(): void {
  try {
    const phone = loadLaunchModule();
    opened = phone && { link: phone.takeLaunchLink() };
  } catch {
    opened = null;
  }
}

export const launchLinks: PushLinking = {
  getInitialURL: async () => (opened ? opened.link : Linking.getInitialURL()),
  addEventListener: (event, listener) => Linking.addEventListener(event, listener),
};
