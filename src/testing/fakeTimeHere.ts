export interface FakeTimeOptions {
  /** The wall clock's start (`Date.now`), when the test reads it. */
  now?: number | Date;
}

export function fakeTimeHere(options: FakeTimeOptions = {}): void {
  beforeEach(() => {
    jest.useFakeTimers(options.now === undefined ? {} : { now: options.now });
  });
  afterEach(() => {
    jest.useRealTimers();
  });
}
