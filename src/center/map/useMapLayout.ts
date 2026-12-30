import { useCallback, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import type { MachineView } from '../../machines/fleet';
import { type } from '../../theme';
import type { Names } from '../live/names';
import type { Tie } from '../live/traffic';
import { tiedKeys, toldInWords } from '../live/ways';
import { PART, type MapLayout } from '../mapShape';
import { machineBoxes, type CenterSession, type MachineBox } from '../rules';
import { layoutMap } from './mapLayout';

const BODY = 14;

export interface MapShown {
  machines: readonly MachineView[];
  sessions: readonly CenterSession[];
  query: string;
  chosen: string | null;
  open: ReadonlySet<string>;
  ties: readonly Tie[];
  names: Names;
  width: number;
  across?: number;
}

export function useMapLayout({ machines, sessions, query, chosen, open, ties, names, width, across }: MapShown): { boxes: readonly MachineBox[]; layout: MapLayout; more(list: string): void } {
  const { fontScale } = useWindowDimensions();
  const [most, setMost] = useState<ReadonlyMap<string, number>>(new Map());
  const boxes = useMemo(() => machineBoxes(machines, sessions, query, chosen, tiedKeys(ties, sessions)), [machines, sessions, query, chosen, ties]);
  const told = useMemo(() => toldInWords(ties, boxes, most, names), [ties, boxes, most, names]);
  const scale = (fontScale * type.body) / BODY;
  const layout = useMemo(() => layoutMap({ boxes, open, most, told, width, scale, across }), [boxes, open, most, told, width, scale, across]);
  const more = useCallback((list: string) => setMost((was) => new Map(was).set(list, (was.get(list) ?? PART) + PART)), []);
  return { boxes, layout, more };
}
