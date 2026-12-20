export const SIDEBAR_DEFAULT_WIDTH = 260;
/** `SIDEBAR_MIN_WIDTH`: narrower, a sidebar's header no longer fits. */
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_MAX_SHARE = 0.4;
/** How far the handle's accessibility actions (increment, decrement) move the edge. */
export const SIDEBAR_STEP = 20;

/** The left sidebar as its icon rail. */
export const COMPACT_SIDEBAR_WIDTH = 42;

/** From this width the left sidebar docks. */
export const MEDIUM_MIN = 600;
/** From this width the right sidebar docks too. */
export const EXPANDED_MIN = 840;
/** The conversation's width the right sidebar yields to. */
export const CONVERSATION_MIN = 360;

export type WindowClass = 'compact' | 'medium' | 'expanded';

/** Where the tabs are listed on a wide window. */
export type TabLayout = 'vertical' | 'horizontal';

/** The sidebars' choices kept on the phone (state/layout.ts). */
export interface SidebarPrefs {
  /** The left sidebar is expanded where it docks; false: the compact icon rail. */
  left: boolean;
  /** The right sidebar is shown where it docks. */
  right: boolean;
  rightWidth: number;
  leftWidth: number;
  /** Vertical: tabs in the left sidebar (the default); horizontal: a strip atop the conversation's card. */
  tabs: TabLayout;
}

export interface ShellLayout {
  windowClass: WindowClass;
  /** The left sidebar's docked width (`COMPACT_SIDEBAR_WIDTH` as the compact rail), or null: a drawer. */
  left: number | null;
  /** The docked left sidebar is the compact icon rail. */
  compact: boolean;
  /** The right sidebar's docked width (0 when hidden or with nothing to show), or null: a drawer. */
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

/** One accessibility step wider (`1`) or narrower (`-1`), within the drag's bounds. */
export function stepSidebarWidth(width: number, direction: 1 | -1, window: number): number {
  return dragSidebarWidth(width + direction * SIDEBAR_STEP, window);
}

export function windowClass(width: number): WindowClass {
  if (width >= EXPANDED_MIN) return 'expanded';
  if (width >= MEDIUM_MIN) return 'medium';
  return 'compact';
}

/** The widest the right sidebar may show beside a left one `left` wide, keeping the conversation's minimum. */
export function rightRoom(window: number, left: number): number {
  return window - left - CONVERSATION_MIN;
}

/** Where the sidebars go in a window `width` wide, with the choices kept on the phone; `rightAvailable`. */
export function shellLayout(width: number, prefs: SidebarPrefs, rightAvailable: boolean): ShellLayout {
  const cls = windowClass(width);
  if (cls === 'compact') return { windowClass: cls, left: null, compact: false, right: null };
  const compact = prefs.tabs === 'vertical' && !prefs.left;
  const left = compact ? COMPACT_SIDEBAR_WIDTH : shownSidebarWidth(prefs.leftWidth, width);
  if (cls === 'medium') return { windowClass: cls, left, compact, right: null };
  const room = rightRoom(width, left);
  // Not even its minimum fits: a drawer, as the desktop floats it.
  if (room < SIDEBAR_MIN_WIDTH) return { windowClass: cls, left, compact, right: null };
  const right = prefs.right && rightAvailable ? Math.min(shownSidebarWidth(prefs.rightWidth, width), room) : 0;
  return { windowClass: cls, left, compact, right };
}
