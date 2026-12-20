import {
  COMPACT_SIDEBAR_WIDTH,
  CONVERSATION_MIN,
  dragSidebarWidth,
  EXPANDED_MIN,
  MEDIUM_MIN,
  savedSidebarWidth,
  shellLayout,
  shownSidebarWidth,
  SIDEBAR_DEFAULT_WIDTH,
  SIDEBAR_MAX_WIDTH,
  SIDEBAR_MIN_WIDTH,
  SIDEBAR_STEP,
  stepSidebarWidth,
  windowClass,
} from '../layout';

const open = { left: true, right: true, rightWidth: SIDEBAR_DEFAULT_WIDTH, leftWidth: SIDEBAR_DEFAULT_WIDTH, tabs: 'vertical' as const };

describe('the desktop’s sidebar widths', () => {
  it('are 260 by default, 200 at least and 480 at most', () => {
    expect([SIDEBAR_DEFAULT_WIDTH, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH]).toEqual([260, 200, 480]);
  });

  it('keeps a saved width between the minimum and the maximum, the default when it is not a number', () => {
    expect(savedSidebarWidth(120)).toBe(200);
    expect(savedSidebarWidth(900)).toBe(480);
    expect(savedSidebarWidth(321)).toBe(321);
    expect(savedSidebarWidth(NaN)).toBe(260);
    expect(savedSidebarWidth(Infinity)).toBe(260);
  });

  it('shows the saved width held to 40 % of the window, never under the minimum', () => {
    expect(shownSidebarWidth(480, 1600)).toBe(480);
    expect(shownSidebarWidth(480, 1000)).toBe(400);
    expect(shownSidebarWidth(300, 300)).toBe(200);
    expect(shownSidebarWidth(NaN, 1600)).toBe(260);
  });

  it('drags between the minimum and the maximum: dragging never collapses', () => {
    expect(dragSidebarWidth(700, 1600)).toBe(480);
    expect(dragSidebarWidth(140, 1600)).toBe(200);
    expect(dragSidebarWidth(10, 1600)).toBe(200);
    expect(dragSidebarWidth(-20, 1600)).toBe(200);
    expect(dragSidebarWidth(NaN, 1600)).toBe(200);
    expect(dragSidebarWidth(350, 1600)).toBe(350);
    // Held to the window's share.
    expect(dragSidebarWidth(470, 1000)).toBe(400);
  });

  it('steps by 20 for the accessibility actions, within the same bounds', () => {
    expect(SIDEBAR_STEP).toBe(20);
    expect(stepSidebarWidth(260, 1, 1600)).toBe(280);
    expect(stepSidebarWidth(260, -1, 1600)).toBe(240);
    expect(stepSidebarWidth(470, 1, 1600)).toBe(480);
    expect(stepSidebarWidth(210, -1, 1600)).toBe(200);
  });
});

describe('the breakpoints', () => {
  it('are compact under 600, medium from 600, expanded from 840', () => {
    expect([MEDIUM_MIN, EXPANDED_MIN, CONVERSATION_MIN]).toEqual([600, 840, 360]);
    expect(windowClass(360)).toBe('compact');
    expect(windowClass(599)).toBe('compact');
    expect(windowClass(600)).toBe('medium');
    expect(windowClass(839)).toBe('medium');
    expect(windowClass(840)).toBe('expanded');
    expect(windowClass(1366)).toBe('expanded');
  });
});

describe('where the sidebars go', () => {
  it('keeps both drawers on a compact window, whatever was chosen', () => {
    expect(shellLayout(412, open, true)).toEqual({ windowClass: 'compact', left: null, compact: false, right: null });
    expect(shellLayout(599, { ...open, left: false }, true)).toEqual({ windowClass: 'compact', left: null, compact: false, right: null });
  });

  it('docks the left sidebar at its saved width on a medium window, the right one stays a drawer', () => {
    expect(shellLayout(700, open, true)).toEqual({ windowClass: 'medium', left: 260, compact: false, right: null });
    // 40 % of 600 is 240.
    expect(shellLayout(600, open, true)).toEqual({ windowClass: 'medium', left: 240, compact: false, right: null });
    expect(shellLayout(1000, { ...open, leftWidth: 380 }, true).left).toBe(380);
    // Held to 40 % of the window: 280 at 700.
    expect(shellLayout(700, { ...open, leftWidth: 380 }, true).left).toBe(280);
  });

  it('shows the compact rail at the activity rail’s 42 with vertical tabs, never with horizontal ones', () => {
    expect(COMPACT_SIDEBAR_WIDTH).toBe(42);
    expect(shellLayout(700, { ...open, left: false }, true)).toEqual({ windowClass: 'medium', left: 42, compact: true, right: null });
    expect(shellLayout(700, { ...open, left: false, tabs: 'horizontal' }, true)).toEqual({ windowClass: 'medium', left: 260, compact: false, right: null });
  });

  it('docks both on an expanded window, the right one at its saved width', () => {
    expect(shellLayout(1366, { ...open, rightWidth: 400 }, true)).toEqual({ windowClass: 'expanded', left: 260, compact: false, right: 400 });
    expect(shellLayout(1366, { ...open, right: false }, true)).toEqual({ windowClass: 'expanded', left: 260, compact: false, right: 0 });
    // Nothing to show on the right (no live session): docked and empty.
    expect(shellLayout(1366, open, false)).toEqual({ windowClass: 'expanded', left: 260, compact: false, right: 0 });
  });

  it('lets the right sidebar yield first so the conversation keeps its minimum, down to the sidebar’s own minimum', () => {
    // 900 − 260 − 360 = 280 for a saved 360.
    expect(shellLayout(900, { ...open, rightWidth: 360 }, true).right).toBe(280);
    expect(shellLayout(840, { ...open, rightWidth: 480 }, true).right).toBe(220);
    // The compact rail gives the room back.
    expect(shellLayout(900, { ...open, left: false, rightWidth: 360 }, true).right).toBe(360);
    // A wider left sidebar leaves the right one under its minimum: a drawer (`coexist`).
    expect(shellLayout(900, { ...open, leftWidth: 360 }, true)).toEqual({ windowClass: 'expanded', left: 360, compact: false, right: null });
  });
});

describe('over every window', () => {
  it('keeps the sidebars within their bounds and the conversation at 360 over every window', () => {
    // Every breach named, one assertion at the end (an expect per window costs seconds).
    const bad: string[] = [];
    for (let w = 0; w <= 2400; w += 1)
      for (const left of [true, false])
        for (const rw of [200, 260, 480])
          for (const lw of [200, 260, 480]) {
            const l = shellLayout(w, { left, right: true, rightWidth: rw, leftWidth: lw, tabs: 'vertical' }, true);
            const at = `w=${w} left=${left} rw=${rw} lw=${lw}`;
            if (w < 600 && (l.left !== null || l.right !== null)) bad.push(`${at}: docked on a compact window`);
            if (l.left && l.left > Math.max(200, Math.min(480, w * 0.4)) + 1e-9) bad.push(`${at}: left ${l.left}`);
            if (l.right) {
              if (l.right < 200 || l.right > 480 || l.right > w * 0.4 + 1e-9) bad.push(`${at}: right ${l.right}`);
              if (w - (l.left ?? 0) - l.right < 360 - 1e-9) bad.push(`${at}: conversation ${w - (l.left ?? 0) - l.right}`);
            }
          }
    expect(bad.slice(0, 10)).toEqual([]);
    expect(shownSidebarWidth(480, 500)).toBe(200);
  });

  it('an earlier version’s hidden left sidebar is the compact rail on a wide window', () => {
    expect(shellLayout(1000, { left: false, right: false, rightWidth: 333, leftWidth: 260, tabs: 'vertical' }, true)).toMatchObject({ compact: true, left: 42, right: 0 });
  });

  it('with horizontal tabs a hidden left sidebar is not compact; a wide left one sends the right to its drawer where both do not fit', () => {
    const base = { left: false, right: true, rightWidth: 260, leftWidth: 260, tabs: 'horizontal' as const };
    expect(shellLayout(1000, base, true).compact).toBe(false);
    const wide = { ...base, left: true, tabs: 'vertical' as const, leftWidth: 480 };
    expect(shellLayout(840, wide, true).right).toBeNull();
    const l = shellLayout(1200, wide, true);
    expect(l.left! + l.right! + 360).toBeLessThanOrEqual(1200);
  });
});
