import { Keyboard, TextInput } from 'react-native';

export function focusCalls(): number {
  const focus = (TextInput as unknown as { prototype: { focus?: { mock?: { calls: unknown[] } } } }).prototype.focus;
  return focus?.mock?.calls.length ?? 0;
}

export function keyboardUp(): { dismiss: jest.SpyInstance; restore(): void } {
  const visible = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true);
  const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {
    visible.mockReturnValue(false);
  });
  return {
    dismiss,
    restore: () => {
      visible.mockRestore();
      dismiss.mockRestore();
    },
  };
}
