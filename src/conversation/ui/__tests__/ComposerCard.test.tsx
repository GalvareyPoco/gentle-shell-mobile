import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { colors } from '../../../theme';
import { Composer } from '../Composer';

type Element = ReturnType<typeof screen.getByTestId>;

jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-image-manipulator', () => ({ SaveFormat: {}, ImageManipulator: {} }));

const opacityOf = (node: Element): number => {
  const style = StyleSheet.flatten(node.props.style as never) as { opacity?: number } | undefined;
  return style?.opacity ?? 1;
};

/** The opacities from `node` up to the composer's outermost view. */
function opacitiesUp(node: Element): number[] {
  const out: number[] = [];
  for (let n: Element | null = node; n; n = n.parent) out.push(opacityOf(n));
  return out;
}

const props = { working: false, waits: false, onSend: async () => undefined, onStop: async () => undefined };

describe('the composer card while disabled', () => {
  it('keeps the card opaque (nothing above its surface is translucent) and dims only its content', async () => {
    await render(<Composer {...props} disabled />);
    const shell = screen.getByTestId('composer-shell');
    expect(opacitiesUp(shell).filter((o) => o < 1)).toEqual([]);
    expect(StyleSheet.flatten(shell.props.style as never)).toMatchObject({ backgroundColor: colors.surface });
    // The content still reads as off.
    const input = screen.getByLabelText('Message to the agent');
    expect(opacitiesUp(input).some((o) => o < 1)).toBe(true);
  });

  it('enabled, nothing is dimmed', async () => {
    await render(<Composer {...props} disabled={false} />);
    expect(opacitiesUp(screen.getByTestId('composer-shell')).filter((o) => o < 1)).toEqual([]);
    expect(opacitiesUp(screen.getByLabelText('Message to the agent')).filter((o) => o < 1)).toEqual([]);
  });
});
