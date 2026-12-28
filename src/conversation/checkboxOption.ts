const MARKS = [
  ['[x] ', true],
  ['[X] ', true],
  ['[ ] ', false],
  ['☑ ', true],
  ['☐ ', false],
] as const;

export function checkboxOption(option: string): [boolean, string] | null {
  for (const [prefix, checked] of MARKS) if (option.startsWith(prefix)) return [checked, option.slice(prefix.length)];
  return null;
}
