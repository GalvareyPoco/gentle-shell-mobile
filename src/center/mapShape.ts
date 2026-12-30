import type { SessionSubagent } from '../relay/protocol';
import type { CenterSession, MachineBox } from './rules';

export const INSET = 12;
export const BETWEEN_CARDS = 16;
export const PART = 30;

export interface Spot {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Standing extends Spot {
  key: string;
  machineId: string;
  sessions: readonly CenterSession[];
}

export type Kind =
  | { kind: 'card' | 'quiet'; session: CenterSession; told?: string; why?: string }
  | { kind: 'agent'; session: CenterSession; subagent: SessionSubagent }
  | { kind: 'more'; session: CenterSession; count: number }
  | { kind: 'retry'; name: string }
  | { kind: 'fold'; open: boolean }
  | { kind: 'rest'; list: string };

export type MapItem = Standing & Kind;

type Point = readonly [x: number, y: number];

export interface MapLine {
  key: string;
  from: string;
  to: string;
  points: readonly [Point, Point, Point];
}

export interface BoxSpot extends Spot {
  box: MachineBox;
  head: number;
}

export interface MapLayout {
  boxes: readonly BoxSpot[];
  items: readonly MapItem[];
  lines: readonly MapLine[];
  width: number;
  height: number;
  scale: number;
  titleLines: number;
  head: number;
  rail: { left: number; right: number };
  columns: { count: number; left: number; step: number };
}

export const cardList = (machineId: string): string => `${machineId}/cards`;

export const cardsShown = ({ machineId, cards }: MachineBox, most: ReadonlyMap<string, number>): CenterSession[] => cards.slice(0, most.get(cardList(machineId)) ?? PART);

export const agentKey = (sessionKey: string, id: string): string => JSON.stringify([sessionKey, id]);
