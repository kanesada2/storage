export type ItemKind = 'raw' | 'proc';

/** 素材（raw）または加工品（proc）。mat は素材番号 0〜3 */
export interface Item {
  kind: ItemKind;
  mat: number;
}

export interface Box {
  kind: 'box';
  items: Item[];
}

export type Thing = Item | Box;
export type Held = Thing | null;

export interface Order {
  id: number;
  items: Item[];
}

export interface MaterialState {
  ready: boolean;
  timer: number;
  duration: number;
}

export interface ProcessorState {
  state: 'empty' | 'processing' | 'done';
  mat: number;
  timer: number;
  duration: number;
}

export interface BoxStationState {
  ready: boolean;
  timer: number;
  duration: number;
}

export type GameEvent =
  | { type: 'ready'; panel: number }
  | { type: 'order' }
  | { type: 'shipOk'; amount: number }
  | { type: 'shipFail' }
  | { type: 'levelUp'; panel: number }
  | { type: 'denied' }
  | { type: 'action'; panel: number }
  | { type: 'warning' }
  | { type: 'gameOver' };

export interface GameState {
  timeLeft: number;
  sales: number;
  money: number;
  shipped: number;
  held: Held;
  /** パネル番号ごとのレベル（1〜4） */
  levels: number[];
  materials: MaterialState[];
  processor: ProcessorState;
  boxStation: BoxStationState;
  /** 長さは最大スロット数。使えるのは先頭から倉庫レベル分 */
  warehouse: Held[];
  /** 古い順 */
  orders: Order[];
  orderTimer: number;
  nextOrderId: number;
  over: boolean;
  /** tick / tap で発生したイベント。呼び出し側が取り出して消費する */
  events: GameEvent[];
  rng: () => number;
}

/** パネル番号 */
export const PANEL = {
  BOX: 0,
  PROCESSOR: 2,
  WAREHOUSE: 4,
  SHIPPING: 6,
} as const;

export const materialPanel = (mat: number): number => 1 + mat * 2;
export const panelMaterial = (panel: number): number | null => (panel % 2 === 1 ? (panel - 1) / 2 : null);
