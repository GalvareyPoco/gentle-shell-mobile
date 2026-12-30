import { Linking } from 'react-native';

import { launchLinks, readLaunchLink } from '../launchLinks';

let mockNative: { takeLaunchLink(): string | null } | null = null;
jest.mock('../../../modules/gentle-unifiedpush', () => ({ loadLaunchModule: () => mockNative }));

const TAPPED = 'gentlemobile://live?machine=m&session=s&title=';
const STALE = 'gentlemobile://live?machine=m&session=old&title=';
beforeEach(() => jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(STALE));
afterEach(() => jest.restoreAllMocks());

const phone = (...links: (string | null)[]) => {
  mockNative = { takeLaunchLink: () => links.shift() ?? null };
};

it('gives everyone who asks at a start the link the phone says opened the app', async () => {
  phone(TAPPED);
  readLaunchLink();
  await expect(Promise.all([launchLinks.getInitialURL(), launchLinks.getInitialURL()])).resolves.toEqual([TAPPED, TAPPED]);
});

it('an old link that Android brings back with the screen, or one already followed, points nowhere', async () => {
  phone(null, TAPPED);
  readLaunchLink();
  await expect(launchLinks.getInitialURL()).resolves.toBeNull();
  readLaunchLink();
  await expect(launchLinks.getInitialURL()).resolves.toBe(TAPPED);
  readLaunchLink();
  await expect(launchLinks.getInitialURL()).resolves.toBeNull();
});

it('without that module, or if it breaks, asks the system as before', async () => {
  mockNative = null;
  readLaunchLink();
  await expect(launchLinks.getInitialURL()).resolves.toBe(STALE);
  mockNative = {
    takeLaunchLink: () => {
      throw new Error('gone');
    },
  };
  readLaunchLink();
  await expect(launchLinks.getInitialURL()).resolves.toBe(STALE);
});

it('later links are heard from the system', () => {
  const listener = jest.fn();
  const add = jest.spyOn(Linking, 'addEventListener');
  launchLinks.addEventListener('url', listener);
  expect(add).toHaveBeenCalledWith('url', listener);
});
