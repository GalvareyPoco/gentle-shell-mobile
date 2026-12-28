const HIDDEN = '[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]';

export const SHOWN_PATH_LIMIT = 4096;

export function hasHiddenCharacters(path: string): boolean {
  return new RegExp(HIDDEN).test(path);
}

export function shownPath(path: string): string {
  const text = path.replace(new RegExp(HIDDEN, 'g'), '');
  if (text.length <= SHOWN_PATH_LIMIT) return text;
  const start = Math.floor(SHOWN_PATH_LIMIT / 2);
  return `${text.slice(0, start)}…${text.slice(text.length - (SHOWN_PATH_LIMIT - start - 1))}`;
}
