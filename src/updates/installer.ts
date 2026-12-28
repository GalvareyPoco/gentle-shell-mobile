import { releasePage, type AppRelease } from './appRelease';

export interface AppInstaller {
  download(release: AppRelease, person: { openLink(url: string): void }): void;
}

export const releasePageInstaller: AppInstaller = {
  download: ({ version }, { openLink }) => openLink(releasePage(version)),
};
