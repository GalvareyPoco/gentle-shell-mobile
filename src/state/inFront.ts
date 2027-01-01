import { AppState } from 'react-native';

type Subscribe = (onChange: () => void) => () => void;

export function whileInFront(subscribe: Subscribe): Subscribe {
  return (onChange) => {
    let missed = false;
    const off = subscribe(() => {
      if (AppState.currentState === 'background') missed = true;
      else onChange();
    });
    const watch = AppState.addEventListener?.('change', (state) => {
      if (state === 'background' || !missed) return;
      missed = false;
      onChange();
    });
    return () => {
      off();
      watch?.remove();
    };
  };
}
