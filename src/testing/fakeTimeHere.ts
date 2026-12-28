export interface FakeTimeOptions {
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
