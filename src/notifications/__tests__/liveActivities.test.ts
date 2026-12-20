import { setPhoneNotifications } from '..';
import { startLiveActivities, stopLiveActivities } from '../../liveActivity';
import type { PhoneNotifications } from '../service';

jest.mock('../../liveActivity', () => ({ startLiveActivities: jest.fn(() => null), stopLiveActivities: jest.fn() }));

const fleet = { snapshot: () => ({ machines: [] }), subscribe: () => () => undefined };
const service = { options: { fleet }, stop: jest.fn() } as unknown as PhoneNotifications;

afterEach(() => {
  setPhoneNotifications(null);
  jest.clearAllMocks();
});

describe('setPhoneNotifications and the Live Activities', () => {
  it('starts them with the service’s fleet', () => {
    setPhoneNotifications(service);
    expect(startLiveActivities).toHaveBeenCalledTimes(1);
    expect(startLiveActivities).toHaveBeenCalledWith({ fleet });
  });

  it('stops them when the service is removed, without starting again', () => {
    setPhoneNotifications(service);
    jest.clearAllMocks();
    setPhoneNotifications(null);
    expect(stopLiveActivities).toHaveBeenCalledTimes(1);
    expect(startLiveActivities).not.toHaveBeenCalled();
  });

  it('installing the same service again starts nothing new', () => {
    setPhoneNotifications(service);
    setPhoneNotifications(service);
    expect(startLiveActivities).toHaveBeenCalledTimes(1);
  });
});
