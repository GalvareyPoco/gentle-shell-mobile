import { BackHandler } from 'react-native';

export function fakeBack() {
  const handlers: (() => boolean | null | undefined)[] = [];
  const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    const h = handler as () => boolean | null | undefined;
    handlers.push(h);
    return {
      remove: () => {
        const at = handlers.lastIndexOf(h);
        if (at >= 0) handlers.splice(at, 1);
      },
    };
  });
  return {
    press(): boolean {
      for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i]()) return true;
      return false;
    },
    count: () => handlers.length,
    restore: () => spy.mockRestore(),
  };
}
