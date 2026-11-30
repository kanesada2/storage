import { CONFIG, PANEL_COUNT } from '../config';
import {
  type Box,
  type GameState,
  type Held,
  type Item,
  type Order,
  PANEL,
  materialPanel,
  panelMaterial,
} from './types';

const lv = (s: GameState, panel: number) => s.levels[panel] - 1;

export const isBox = (h: Held): h is Box => h !== null && h.kind === 'box';
export const isItem = (h: Held): h is Item => h !== null && h.kind !== 'box';

export function itemPrice(item: Item): number {
  const base = CONFIG.materials[item.mat].basePrice;
  return item.kind === 'proc' ? base * CONFIG.processedMultiplier : base;
}

/** 箱に詰められる品か（加工必須の素材は不可） */
export function isBoxable(item: Item): boolean {
  return !(item.kind === 'raw' && CONFIG.materials[item.mat].requiresProcessing);
}

/** レベル（1〜4）での待ち時間 */
const scaled = (base: number, level: number) => base * CONFIG.levelTimeMultiplier[level - 1];
export const growTime = (mat: number, level: number) => scaled(CONFIG.materials[mat].growTime, level);
export const processTime = (mat: number, level: number) => scaled(CONFIG.materials[mat].processTime, level);
export const boxPrepTime = (level: number) => scaled(CONFIG.boxPrepTime, level);

export function warehouseSlotCount(s: GameState): number {
  return CONFIG.warehouseSlots[lv(s, PANEL.WAREHOUSE)];
}

export function levelUpCost(s: GameState, panel: number): number | null {
  const level = s.levels[panel];
  return level >= CONFIG.maxLevel ? null : CONFIG.levelUpCost[level - 1];
}

const itemKey = (i: Item) => `${i.kind}${i.mat}`;
const multisetKey = (items: Item[]) => items.map(itemKey).sort().join(',');

/** 箱の中身と一致する最も古いオーダーの index。無ければ -1 */
export function findMatchingOrder(orders: Order[], items: Item[]): number {
  const key = multisetKey(items);
  return orders.findIndex((o) => multisetKey(o.items) === key);
}

export function generateOrder(s: GameState): Order {
  const { orderMinItems, orderMaxItems, orderProcessedRatio, materials } = CONFIG;
  const count = orderMinItems + Math.floor(s.rng() * (orderMaxItems - orderMinItems + 1));
  const items: Item[] = [];
  for (let i = 0; i < count; i++) {
    const proc = s.rng() < orderProcessedRatio;
    const mat = Math.floor(s.rng() * materials.length);
    const kind = proc || materials[mat].requiresProcessing ? 'proc' : 'raw';
    items.push({ kind, mat });
  }
  return { id: s.nextOrderId++, items };
}

export function createGame(rng: () => number = Math.random): GameState {
  const levels = new Array(PANEL_COUNT).fill(1);
  const s: GameState = {
    timeLeft: CONFIG.gameDuration,
    sales: 0,
    money: 0,
    shipped: 0,
    held: null,
    levels,
    materials: CONFIG.materials.map((_, i) => ({
      ready: CONFIG.startReady,
      timer: CONFIG.startReady ? 0 : growTime(i, 1),
      duration: growTime(i, 1),
    })),
    processor: { state: 'empty', mat: 0, timer: 0, duration: 0 },
    boxStation: {
      ready: CONFIG.startReady,
      timer: CONFIG.startReady ? 0 : boxPrepTime(1),
      duration: boxPrepTime(1),
    },
    warehouse: new Array(CONFIG.warehouseSlots[CONFIG.warehouseSlots.length - 1]).fill(null),
    orders: [],
    orderTimer: CONFIG.orderInterval[0],
    nextOrderId: 1,
    over: false,
    events: [],
    rng,
  };
  for (let i = 0; i < CONFIG.initialOrders; i++) s.orders.push(generateOrder(s));
  return s;
}

function restartGrowth(s: GameState, mat: number) {
  const m = s.materials[mat];
  m.ready = false;
  m.duration = growTime(mat, s.levels[materialPanel(mat)]);
  m.timer = m.duration;
}

export function tick(s: GameState, dt: number): void {
  if (s.over) return;
  const prev = s.timeLeft;
  s.timeLeft = Math.max(0, s.timeLeft - dt);
  if (prev > CONFIG.warningAt && s.timeLeft <= CONFIG.warningAt) s.events.push({ type: 'warning' });

  s.materials.forEach((m, i) => {
    if (m.ready) return;
    m.timer -= dt;
    if (m.timer <= 0) {
      m.timer = 0;
      m.ready = true;
      s.events.push({ type: 'ready', panel: materialPanel(i) });
    }
  });

  const p = s.processor;
  if (p.state === 'processing') {
    p.timer -= dt;
    if (p.timer <= 0) {
      p.timer = 0;
      p.state = 'done';
      s.events.push({ type: 'ready', panel: PANEL.PROCESSOR });
    }
  }

  const b = s.boxStation;
  if (!b.ready) {
    b.timer -= dt;
    if (b.timer <= 0) {
      b.timer = 0;
      b.ready = true;
      s.events.push({ type: 'ready', panel: PANEL.BOX });
    }
  }

  s.orderTimer -= dt;
  while (s.orderTimer <= 0) {
    s.orders.push(generateOrder(s));
    s.events.push({ type: 'order' });
    s.orderTimer += CONFIG.orderInterval[lv(s, PANEL.SHIPPING)];
  }

  if (s.timeLeft <= 0) {
    s.over = true;
    s.events.push({ type: 'gameOver' });
  }
}

const deny = (s: GameState) => {
  s.events.push({ type: 'denied' });
};
const ok = (s: GameState, panel: number) => {
  s.events.push({ type: 'action', panel });
};

/** 手持ちの箱に品を詰める。成功したら true */
function packIntoHeldBox(s: GameState, item: Item): boolean {
  const box = s.held;
  if (!isBox(box) || !isBoxable(item) || box.items.length >= CONFIG.boxCapacity) return false;
  box.items.push({ ...item });
  return true;
}

function tapMaterial(s: GameState, mat: number) {
  const m = s.materials[mat];
  const panel = materialPanel(mat);
  if (!m.ready) return deny(s);
  const item: Item = { kind: 'raw', mat };
  if (s.held === null) {
    s.held = item;
  } else if (isBox(s.held)) {
    if (!packIntoHeldBox(s, item)) return deny(s);
  } else {
    return deny(s);
  }
  restartGrowth(s, mat);
  ok(s, panel);
}

function startProcessing(s: GameState, mat: number) {
  const p = s.processor;
  p.state = 'processing';
  p.mat = mat;
  p.duration = processTime(mat, s.levels[PANEL.PROCESSOR]);
  p.timer = p.duration;
}

/**
 * 加工所:
 * - 素材を持ってタップ: 空なら加工開始。中身があれば入れ替え（加工中の素材 or 完成品を受け取り、持っていた素材の加工を開始）
 * - 素手で加工中をタップ: 素材を取り出す（加工は中止）
 * - 素手 / 箱で完成品をタップ: 加工品を受け取る / 箱に詰める
 */
function tapProcessor(s: GameState) {
  const p = s.processor;
  const h = s.held;
  const holdingRaw = isItem(h) && h.kind === 'raw';

  if (p.state === 'empty') {
    if (!holdingRaw) return deny(s);
    startProcessing(s, h.mat);
    s.held = null;
    return ok(s, PANEL.PROCESSOR);
  }

  const content: Item = { kind: p.state === 'done' ? 'proc' : 'raw', mat: p.mat };
  if (holdingRaw) {
    startProcessing(s, h.mat);
    s.held = content;
    return ok(s, PANEL.PROCESSOR);
  }
  if (h === null) {
    s.held = content;
    p.state = 'empty';
    return ok(s, PANEL.PROCESSOR);
  }
  // 箱で詰められるのは完成品だけ（加工中に箱でタップしても中止しない）
  if (p.state === 'done' && packIntoHeldBox(s, content)) {
    p.state = 'empty';
    return ok(s, PANEL.PROCESSOR);
  }
  deny(s);
}

function tapBoxStation(s: GameState) {
  const b = s.boxStation;
  const h = s.held;
  if (!b.ready || isBox(h)) return deny(s);
  // 品を持っていたら、その品を詰めた状態で箱を受け取る（加工必須の素材は不可）
  if (isItem(h) && !isBoxable(h)) return deny(s);
  s.held = { kind: 'box', items: isItem(h) ? [{ ...h }] : [] };
  b.ready = false;
  b.duration = boxPrepTime(s.levels[PANEL.BOX]);
  b.timer = b.duration;
  ok(s, PANEL.BOX);
}

function tapWarehouse(s: GameState, slot: number | undefined) {
  if (slot === undefined || slot < 0 || slot >= warehouseSlotCount(s)) return;
  const content = s.warehouse[slot];
  const h = s.held;
  if (h === null) {
    if (content === null) return; // 何もしない
    s.held = content;
    s.warehouse[slot] = null;
    return ok(s, PANEL.WAREHOUSE);
  }
  if (content === null) {
    s.warehouse[slot] = h;
    s.held = null;
    return ok(s, PANEL.WAREHOUSE);
  }
  if (isBox(h) && isItem(content)) {
    if (!packIntoHeldBox(s, content)) return deny(s);
    s.warehouse[slot] = null;
    return ok(s, PANEL.WAREHOUSE);
  }
  // 入れ替え
  s.warehouse[slot] = h;
  s.held = content;
  ok(s, PANEL.WAREHOUSE);
}

function tapShipping(s: GameState) {
  const h = s.held;
  if (!isBox(h) || h.items.length === 0) return; // 何もしない
  s.held = null;
  const idx = findMatchingOrder(s.orders, h.items);
  if (idx < 0) {
    s.events.push({ type: 'shipFail' });
    return;
  }
  s.orders.splice(idx, 1);
  const amount = h.items.reduce((sum, it) => sum + itemPrice(it), 0);
  s.sales += amount;
  s.money += amount;
  s.shipped += 1;
  s.events.push({ type: 'shipOk', amount });
}

export function tap(s: GameState, panel: number, slot?: number): void {
  if (s.over) return;
  const mat = panelMaterial(panel);
  if (mat !== null) return tapMaterial(s, mat);
  switch (panel) {
    case PANEL.BOX:
      return tapBoxStation(s);
    case PANEL.PROCESSOR:
      return tapProcessor(s);
    case PANEL.WAREHOUSE:
      return tapWarehouse(s, slot);
    case PANEL.SHIPPING:
      return tapShipping(s);
  }
}

/** レベルアップ。進行中のタイマーには影響せず次の周期から反映（倉庫スロットは即時） */
export function levelUp(s: GameState, panel: number): void {
  if (s.over) return;
  const cost = levelUpCost(s, panel);
  if (cost === null || s.money < cost) return deny(s);
  s.money -= cost;
  s.levels[panel] += 1;
  s.events.push({ type: 'levelUp', panel });
}

export function drainEvents(s: GameState) {
  const e = s.events;
  s.events = [];
  return e;
}
