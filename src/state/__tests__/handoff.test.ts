import { createFlag, createHandoff, resetForTests } from '../handoff';

describe('a handoff store', () => {
  it('keeps a value by key: peek leaves it, take hands it over once', () => {
    const store = createHandoff<string>();
    store.set('a', 'one');
    expect(store.peek('a')).toBe('one');
    expect(store.peek('b')).toBeNull();
    expect(store.take('a')).toBe('one');
    expect(store.take('a')).toBeNull();
    expect(store.peek('a')).toBeNull();
  });

  it('a newer value replaces the one before; clear drops it', () => {
    const store = createHandoff<string>();
    store.set('a', 'one');
    store.set('a', 'two');
    expect(store.peek('a')).toBe('two');
    store.clear('a');
    expect(store.peek('a')).toBeNull();
  });

  it('takes only what the caller accepts, leaving the rest', () => {
    const store = createHandoff<{ id: string }>();
    store.set('a', { id: 'q9' });
    expect(store.take('a', undefined, (v) => v.id === 'q8')).toBeNull();
    expect(store.take('a', undefined, (v) => v.id === 'q9')).toEqual({ id: 'q9' });
    expect(store.take('a')).toBeNull();
  });

  describe('with a time to live, on its own clock', () => {
    let clock = 0;
    const now = () => clock;
    beforeEach(() => {
      clock = 1000;
    });

    it('a value is there up to its time to live, then gone', () => {
      const store = createHandoff<string>({ ttlMs: 100, now });
      store.set('a', 'one');
      clock = 1100;
      expect(store.peek('a')).toBe('one');
      clock = 1101;
      expect(store.peek('a')).toBeNull();
      expect(store.take('a')).toBeNull();
    });

    it('a stale value taken is dropped, not handed over', () => {
      const store = createHandoff<string>({ ttlMs: 100, now });
      store.set('a', 'one');
      clock = 2000;
      expect(store.take('a')).toBeNull();
      clock = 1000;
      expect(store.peek('a')).toBeNull();
    });

    it('an explicit time overrides the clock', () => {
      const store = createHandoff<string>({ ttlMs: 100, now });
      store.set('a', 'one', 0);
      expect(store.peek('a', 100)).toBe('one');
      expect(store.peek('a')).toBeNull();
      expect(store.take('a', 50)).toBe('one');
    });
  });

  it('without a clock, follows Date.now as it is when read (a replaced Date.now too)', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const store = createHandoff<string>({ ttlMs: 100 });
      store.set('a', 'one');
      now.mockReturnValue(100);
      expect(store.peek('a')).toBe('one');
      now.mockReturnValue(101);
      expect(store.peek('a')).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it('a snapshot is the same map until something changes', () => {
    const store = createHandoff<string>();
    const empty = store.snapshot();
    expect(empty.size).toBe(0);
    expect(store.snapshot()).toBe(empty);
    store.set('a', 'one');
    const one = store.snapshot();
    expect(one).not.toBe(empty);
    expect([...one]).toEqual([['a', 'one']]);
    expect(store.snapshot()).toBe(one);
    store.peek('a');
    expect(store.snapshot()).toBe(one);
    store.take('a');
    expect(store.snapshot().size).toBe(0);
  });

  it('tells its subscribers of each change, and only of a change', () => {
    const store = createHandoff<{ id: string }>({ same: (a, b) => a.id === b.id });
    const heard = jest.fn();
    const stop = store.subscribe(heard);
    store.set('a', { id: '1' });
    store.set('a', { id: '1' });
    expect(heard).toHaveBeenCalledTimes(1);
    store.set('a', { id: '2' });
    store.clear('b');
    store.take('b');
    expect(heard).toHaveBeenCalledTimes(2);
    store.take('a');
    store.set('a', { id: '3' });
    store.clear('a');
    expect(heard).toHaveBeenCalledTimes(5);
    stop();
    store.set('a', { id: '4' });
    expect(heard).toHaveBeenCalledTimes(5);
  });

  it('resetForTests empties every store and tells the subscribers of those that held something', () => {
    const full = createHandoff<string>();
    const empty = createHandoff<string>();
    const flag = createFlag();
    full.set('a', 'one');
    flag.raise();
    const heardFull = jest.fn();
    const heardEmpty = jest.fn();
    const heardFlag = jest.fn();
    full.subscribe(heardFull);
    empty.subscribe(heardEmpty);
    flag.subscribe(heardFlag);
    resetForTests();
    expect(full.peek('a')).toBeNull();
    expect(full.snapshot().size).toBe(0);
    expect(flag.isRaised()).toBe(false);
    expect(heardFull).toHaveBeenCalledTimes(1);
    expect(heardFlag).toHaveBeenCalledTimes(1);
    expect(heardEmpty).not.toHaveBeenCalled();
    // Still subscribed after a reset.
    full.set('b', 'two');
    expect(heardFull).toHaveBeenCalledTimes(2);
  });
});

describe('a flag', () => {
  it('is lowered until raised, tells of each change only', () => {
    const flag = createFlag();
    const heard = jest.fn();
    flag.subscribe(heard);
    expect(flag.isRaised()).toBe(false);
    flag.raise();
    flag.raise();
    expect(flag.isRaised()).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    flag.lower();
    flag.lower();
    expect(flag.isRaised()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});
