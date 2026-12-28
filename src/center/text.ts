const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

export const clean = (text: string): string => text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/\t/g, ' ').replace(HIDDEN, '');

export const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most).replace(/[\ud800-\udbff]$/, '')}…` : text);

export function oneLine(text: string, most: number): string {
  const letters = Array.from(clean(text).replace(/\s+/g, ' ').trim());
  return letters.length > most ? `${letters.slice(0, most).join('')}…` : letters.join('');
}
