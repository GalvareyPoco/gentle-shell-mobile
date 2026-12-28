import { NavigationContext } from '@react-navigation/native';
import { useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

export function useAppInFront(): boolean {
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const watch = AppState.addEventListener?.('change', (state) => setFront(state !== 'background'));
    return () => watch?.remove();
  }, []);
  return front;
}

export function useOnScreen(covered: boolean): boolean {
  const navigation = useContext(NavigationContext);
  const front = useAppInFront();
  const [focused, setFocused] = useState(() => navigation?.isFocused() ?? true);
  useEffect(() => {
    if (!navigation) return;
    const offs = [navigation.addListener('focus', () => setFocused(true)), navigation.addListener('blur', () => setFocused(false))];
    return () => offs.forEach((off) => off());
  }, [navigation]);
  return front && focused && !covered;
}
