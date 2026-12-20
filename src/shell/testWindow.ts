import { act } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

export const PHONE = { width: 412, height: 915 };

const size = (width: number, height: number) => ({ width, height, scale: 2, fontScale: 1 });

export function phoneWindow(): void {
  Dimensions.set({ window: size(PHONE.width, PHONE.height), screen: size(PHONE.width, PHONE.height) });
}

export async function setWindow(width: number, height = 900): Promise<void> {
  await act(async () => Dimensions.set({ window: size(width, height), screen: size(width, height) }));
}

export async function restoreWindow(): Promise<void> {
  await act(async () => phoneWindow());
}
