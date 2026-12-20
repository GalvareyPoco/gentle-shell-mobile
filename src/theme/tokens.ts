const BASE_TYPE = {
  group: 10,
  meta: 10.5,
  tab: 12.5,
  body: 14,
  title: 16,
  mono: 13,
  lineHeight: 1.5,
  monoFamily: 'monospace',
  terminal: 13,
  terminalFamily: 'monospace',
  /** Times the interface size: code text of `px` at the defaults is `px × codeScale`. */
  codeScale: 1,
};

export const type: typeof BASE_TYPE = { ...BASE_TYPE };

const SIZES = ['group', 'meta', 'tab', 'body', 'title'] as const;

export const DEFAULT_CODE_SIZE = 13;

/**
 * The text sizes at `percent` of the design, code text at the code font size `code` and the
 * terminal at `terminal` (px at 100 %).
 */
export function scaleType(percent: number, code = DEFAULT_CODE_SIZE, terminal = DEFAULT_CODE_SIZE): void {
  for (const key of SIZES) type[key] = Math.round(BASE_TYPE[key] * percent) / 100;
  type.mono = Math.round(code * percent) / 100;
  type.terminal = Math.round(terminal * percent) / 100;
  type.codeScale = (code / DEFAULT_CODE_SIZE) * (percent / 100);
}

/** Code text drawn at `px` with the default code size and 100 %, at the chosen ones. */
export function codeSize(px: number): number {
  return Math.round(px * type.codeScale * 100) / 100;
}

export const space = {
  gutter: 6,
  gap: 8,
  inset: 12,
  section: 16,
} as const;

export const radius = {
  small: 6,
  row: 8,
  panel: 12,
  pill: 999,
  card: 16,
  island: 18,
} as const;

export const touch = 44;
