export type SeenKeyboard = { is: 'up'; top: number | null; shown: 'here' | 'before' | 'away' } | { is: 'down' | 'leftOver' | 'away' };

export interface Remembered {
  visible: boolean;
  top: number | null;
}

interface Watched {
  keyboard: SeenKeyboard;
  active: boolean | null;
}

export interface Keyboards<View> {
  screens: number;
  trusted: boolean;
  views: ReadonlyMap<View, Watched>;
}

export type Happening<View> =
  | { it: 'begins' }
  | { it: 'shows'; top: number | null }
  | { it: 'hides' }
  | { it: 'goes' }
  | { it: 'returns'; remembered: Remembered }
  | { it: 'comes'; view: View; drawn: SeenKeyboard; remembered: Remembered }
  | { it: 'leaves'; view: View };

const HIDDEN = { here: { is: 'down' }, before: { is: 'leftOver' }, away: { is: 'away' } } as const;

export const noKeyboards = <View>(): Keyboards<View> => ({ screens: 0, trusted: true, views: new Map() });

export const topOf = (keyboard: SeenKeyboard): number | null => (keyboard.is === 'up' ? keyboard.top : null);

export const madeAgain = ({ screens }: Keyboards<unknown>): boolean => screens > 1;

export const worthHearing = ({ trusted, views }: Keyboards<unknown>): boolean => !trusted || views.size > 0;

export const firstDrawn = ({ trusted }: Keyboards<unknown>, remembered: Remembered): SeenKeyboard => upNow(trusted, remembered, 'before') ?? HIDDEN.before;

export function takesFrame(is: SeenKeyboard['is'], frameMoved: boolean, frameOpen: boolean): boolean {
  'worklet';
  return is !== 'away' && frameMoved && !(is === 'leftOver' && frameOpen);
}

export function movesViews<View>(was: Keyboards<View>, event: Happening<View>, view: View): boolean {
  return event.it === 'shows' || (event.it === 'returns' && was.views.get(view)?.active !== true);
}

export function after<View>(was: Keyboards<View>, event: Happening<View>): Keyboards<View> {
  switch (event.it) {
    case 'begins':
      return { ...was, screens: was.screens + 1, trusted: false };
    case 'shows':
      return { ...was, trusted: was.trusted || event.top != null, views: each(was, (view) => ({ ...view, keyboard: onShown(view.keyboard, event.top) })) };
    case 'hides':
      return { ...was, views: each(was, (view) => ({ ...view, keyboard: onHidden(view.keyboard) })) };
    case 'goes':
      return { ...was, views: each(was, (view) => (view.active === false ? view : { active: false, keyboard: HIDDEN.away })) };
    case 'returns':
      return { ...was, views: each(was, (view) => (view.active === true ? view : { active: true, keyboard: upNow(was.trusted, event.remembered, 'away') ?? HIDDEN.away })) };
    case 'comes':
      return { ...was, views: new Map(was.views).set(event.view, { active: null, keyboard: sinceDrawn(event.drawn, upNow(was.trusted, event.remembered, 'before')) }) };
    case 'leaves':
      return { ...was, views: new Map([...was.views].filter(([view]) => view !== event.view)) };
  }
}

function each<View>({ views }: Keyboards<View>, next: (view: Watched) => Watched): ReadonlyMap<View, Watched> {
  return new Map(
    [...views].map(([view, was]) => {
      const now = next(was);
      return [view, { ...now, keyboard: keptIfSame(was.keyboard, now.keyboard) }];
    }),
  );
}

function upNow(trusted: boolean, { visible, top }: Remembered, shown: 'before' | 'away'): SeenKeyboard | null {
  return trusted && visible ? { is: 'up', top, shown } : null;
}

function onShown(was: SeenKeyboard, top: number | null): SeenKeyboard {
  if (top != null) return { is: 'up', top, shown: 'here' };
  return was.is === 'up' ? { ...was, top } : was;
}

const onHidden = (was: SeenKeyboard): SeenKeyboard => (was.is === 'up' ? HIDDEN[was.shown] : was);

function sinceDrawn(drawn: SeenKeyboard, now: SeenKeyboard | null): SeenKeyboard {
  if (!now) return onHidden(drawn);
  return keptIfSame(drawn, now) === drawn ? drawn : keptIfSame(drawn, onShown(drawn, topOf(now)));
}

function keptIfSame(was: SeenKeyboard, now: SeenKeyboard): SeenKeyboard {
  const same = was.is === 'up' && now.is === 'up' ? was.top === now.top && was.shown === now.shown : was.is === now.is;
  return same ? was : now;
}
