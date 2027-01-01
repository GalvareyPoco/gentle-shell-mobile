export const SIDEBAR_DEFAULT_WIDTH = 260;
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_MAX_SHARE = 0.4;
export const SIDEBAR_STEP = 20;

export const COMPACT_SIDEBAR_WIDTH = 42;

export const MEDIUM_MIN = 600;
export const EXPANDED_MIN = 840;
export const CONVERSATION_MIN = 360;
export const READING_MAX = 760;
export const SHEET_MAX = 560;

export type WindowClass = 'compact' | 'medium' | 'expanded';

export type TabLayout = 'vertical' | 'horizontal';

export interface SidebarPrefs {
  left: boolean;
  right: boolean;
  rightWidth: number;
  leftWidth: number;
  tabs: TabLayout;
}

export interface ShellLayout {
  windowClass: WindowClass;
  left: number | null;
  compact: boolean;
  right: number | null;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function savedSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return SIDEBAR_DEFAULT_WIDTH;
  return clamp(width, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH);
}

export function shownSidebarWidth(saved: number, window: number): number {
  const cap = clamp(window * SIDEBAR_MAX_SHARE, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH);
  return Math.min(savedSidebarWidth(saved), cap);
}

export function dragSidebarWidth(pointer: number, window: number): number {
  if (!Number.isFinite(pointer)) return SIDEBAR_MIN_WIDTH;
  return Math.min(clamp(pointer, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH), shownSidebarWidth(Math.max(pointer, SIDEBAR_MIN_WIDTH), window));
}

export function stepSidebarWidth(width: number, direction: 1 | -1, window: number): number {
  return dragSidebarWidth(width + direction * SIDEBAR_STEP, window);
}

export function windowClass(width: number): WindowClass {
  if (width >= EXPANDED_MIN) return 'expanded';
  if (width >= MEDIUM_MIN) return 'medium';
  return 'compact';
}

export function rightRoom(window: number, left: number): number {
  return window - left - CONVERSATION_MIN;
}

export function shellLayout(width: number, prefs: SidebarPrefs, rightAvailable: boolean): ShellLayout {
  const cls = windowClass(width);
  if (cls === 'compact') return { windowClass: cls, left: null, compact: false, right: null };
  const compact = prefs.tabs === 'vertical' && !prefs.left;
  const left = compact ? COMPACT_SIDEBAR_WIDTH : shownSidebarWidth(prefs.leftWidth, width);
  if (cls === 'medium') return { windowClass: cls, left, compact, right: null };
  const room = rightRoom(width, left);
  if (room < SIDEBAR_MIN_WIDTH) return { windowClass: cls, left, compact, right: null };
  const right = prefs.right && rightAvailable ? Math.min(shownSidebarWidth(prefs.rightWidth, width), room) : 0;
  return { windowClass: cls, left, compact, right };
}
