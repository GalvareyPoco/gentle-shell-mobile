type Toggle = () => void;

const listeners: Toggle[] = [];

export function onDictationToggle(fn: Toggle): () => void {
  const entry: Toggle = () => fn();
  listeners.push(entry);
  return () => {
    const at = listeners.indexOf(entry);
    if (at >= 0) listeners.splice(at, 1);
  };
}

export function requestDictationToggle(): boolean {
  const newest = listeners[listeners.length - 1];
  if (!newest) return false;
  newest();
  return true;
}
