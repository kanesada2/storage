import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { boxPrepTime, createGame, drainEvents, growTime, processTime, findMatchingOrder, generateOrder, levelUp, tap, tick } from './game';
import { type GameState, type Item, PANEL, materialPanel } from './types';

const raw = (mat: number): Item => ({ kind: 'raw', mat });
const proc = (mat: number): Item => ({ kind: 'proc', mat });
const box = (...items: Item[]) => ({ kind: 'box' as const, items });

/** 決定的な乱数列 */
function seq(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

/** 既存テストは「育成中・準備中から開始」を前提にする */
function newGame(): GameState {
  CONFIG.startReady = false;
  const s = createGame(seq([0.5]));
  s.orders = [];
  drainEvents(s);
  return s;
}

const eventTypes = (s: GameState) => drainEvents(s).map((e) => e.type);

// テスト中に書き換えた設定値を元に戻す。
// 調整値（単価・費用など）に依存するテストは、テスト内で値を固定して仕様の規則だけを確かめる。
const originalMaterials = CONFIG.materials.map((m) => ({ ...m }));
const originalStartReady = CONFIG.startReady;
const originalMultiplier = CONFIG.processedMultiplier;
const originalLevelUpCost = [...CONFIG.levelUpCost];
afterEach(() => {
  CONFIG.materials.forEach((m, i) => Object.assign(m, originalMaterials[i]));
  CONFIG.startReady = originalStartReady;
  CONFIG.processedMultiplier = originalMultiplier;
  CONFIG.levelUpCost.splice(0, CONFIG.levelUpCost.length, ...originalLevelUpCost);
});

describe('倉庫のタップ表', () => {
  let s: GameState;
  beforeEach(() => {
    s = newGame();
    s.levels[PANEL.WAREHOUSE] = 4;
  });

  it('素手 × 空き → 何もしない（音も鳴らさない）', () => {
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toBeNull();
    expect(s.warehouse[0]).toBeNull();
    expect(eventTypes(s)).toEqual([]);
  });

  it('素手 × 品 → 取る', () => {
    s.warehouse[1] = raw(2);
    tap(s, PANEL.WAREHOUSE, 1);
    expect(s.held).toEqual(raw(2));
    expect(s.warehouse[1]).toBeNull();
  });

  it('素手 × 箱 → 取る', () => {
    s.warehouse[0] = box(raw(1));
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box(raw(1)));
    expect(s.warehouse[0]).toBeNull();
  });

  it('品 × 空き → 置く', () => {
    s.held = proc(0);
    tap(s, PANEL.WAREHOUSE, 2);
    expect(s.held).toBeNull();
    expect(s.warehouse[2]).toEqual(proc(0));
  });

  it('品 × 品 → 入れ替え', () => {
    s.held = raw(0);
    s.warehouse[0] = proc(3);
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(proc(3));
    expect(s.warehouse[0]).toEqual(raw(0));
  });

  it('品 × 箱 → 入れ替え', () => {
    s.held = raw(0);
    s.warehouse[0] = box(proc(1));
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box(proc(1)));
    expect(s.warehouse[0]).toEqual(raw(0));
  });

  it('箱 × 空き → 置く', () => {
    s.held = box(raw(1));
    tap(s, PANEL.WAREHOUSE, 3);
    expect(s.held).toBeNull();
    expect(s.warehouse[3]).toEqual(box(raw(1)));
  });

  it('箱 × 品 → その品を箱に詰める', () => {
    s.held = box(raw(1));
    s.warehouse[0] = proc(2);
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box(raw(1), proc(2)));
    expect(s.warehouse[0]).toBeNull();
  });

  it('箱 × 加工必須の素材 → 詰められない', () => {
    CONFIG.materials[2].requiresProcessing = true;
    s.held = box();
    s.warehouse[0] = raw(2);
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box());
    expect(s.warehouse[0]).toEqual(raw(2));
    expect(eventTypes(s)).toEqual(['denied']);
  });

  it('箱 × 加工必須素材の加工品 → 詰められる', () => {
    CONFIG.materials[2].requiresProcessing = true;
    s.held = box();
    s.warehouse[0] = proc(2);
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box(proc(2)));
  });

  it('満杯の箱 × 品 → 何も起きない（操作できない音）', () => {
    s.held = box(raw(0), raw(0), raw(0), raw(0));
    s.warehouse[0] = raw(1);
    tap(s, PANEL.WAREHOUSE, 0);
    expect((s.held as { items: Item[] }).items).toHaveLength(4);
    expect(s.warehouse[0]).toEqual(raw(1));
    expect(eventTypes(s)).toEqual(['denied']);
  });

  it('箱 × 箱 → 入れ替え', () => {
    s.held = box(raw(0));
    s.warehouse[0] = box(proc(3));
    tap(s, PANEL.WAREHOUSE, 0);
    expect(s.held).toEqual(box(proc(3)));
    expect(s.warehouse[0]).toEqual(box(raw(0)));
  });

  it('レベル外のスロットは操作できない', () => {
    s.levels[PANEL.WAREHOUSE] = 2;
    s.held = raw(0);
    tap(s, PANEL.WAREHOUSE, 2);
    expect(s.held).toEqual(raw(0));
    expect(s.warehouse[2]).toBeNull();
  });
});

describe('発送の一致判定', () => {
  it('種類と数の組み合わせが一致すれば順序は問わない', () => {
    const orders = [{ id: 1, items: [raw(0), proc(1), raw(0)] }];
    expect(findMatchingOrder(orders, [proc(1), raw(0), raw(0)])).toBe(0);
  });

  it('数が違えば不一致', () => {
    const orders = [{ id: 1, items: [raw(0), raw(0)] }];
    expect(findMatchingOrder(orders, [raw(0)])).toBe(-1);
    expect(findMatchingOrder(orders, [raw(0), raw(0), raw(0)])).toBe(-1);
  });

  it('素材と加工品は区別する', () => {
    const orders = [{ id: 1, items: [raw(0)] }];
    expect(findMatchingOrder(orders, [proc(0)])).toBe(-1);
  });

  it('複数一致なら最も古いもの', () => {
    const orders = [
      { id: 1, items: [raw(1)] },
      { id: 2, items: [raw(0), proc(2)] },
      { id: 3, items: [proc(2), raw(0)] },
    ];
    expect(findMatchingOrder(orders, [proc(2), raw(0)])).toBe(1);
  });

  it('一致したオーダーを消化し、単価合計を売上と所持金に加える', () => {
    CONFIG.materials[0].basePrice = 200;
    CONFIG.materials[1].basePrice = 100;
    CONFIG.processedMultiplier = 1.5;
    const s = newGame();
    s.orders = [
      { id: 1, items: [raw(3)] },
      { id: 2, items: [raw(0), proc(1)] },
      { id: 3, items: [proc(1), raw(0)] },
    ];
    s.held = box(proc(1), raw(0));
    tap(s, PANEL.SHIPPING);
    expect(s.held).toBeNull();
    expect(s.orders.map((o) => o.id)).toEqual([1, 3]);
    // 素材0: 200、加工品1: 100 × 1.5 = 150
    expect(s.sales).toBe(350);
    expect(s.money).toBe(350);
    expect(s.shipped).toBe(1);
    expect(drainEvents(s)).toEqual([{ type: 'shipOk', amount: 350 }]);
  });

  it('不一致なら箱ごと消滅し、ペナルティなし', () => {
    const s = newGame();
    s.orders = [{ id: 1, items: [raw(3)] }];
    s.money = 50;
    s.held = box(raw(2));
    tap(s, PANEL.SHIPPING);
    expect(s.held).toBeNull();
    expect(s.orders).toHaveLength(1);
    expect(s.money).toBe(50);
    expect(s.shipped).toBe(0);
    expect(eventTypes(s)).toEqual(['shipFail']);
  });

  it('空箱や品では何もしない', () => {
    const s = newGame();
    s.held = box();
    tap(s, PANEL.SHIPPING);
    expect(s.held).toEqual(box());
    s.held = raw(0);
    tap(s, PANEL.SHIPPING);
    expect(s.held).toEqual(raw(0));
    expect(eventTypes(s)).toEqual([]);
  });

  it('レベルアップで所持金を払っても売上は減らない', () => {
    CONFIG.levelUpCost[0] = 300;
    const s = newGame();
    s.sales = 500;
    s.money = 500;
    levelUp(s, PANEL.SHIPPING);
    expect(s.money).toBe(200);
    expect(s.sales).toBe(500);
    expect(s.levels[PANEL.SHIPPING]).toBe(2);
  });
});

describe('素材画面', () => {
  it('育成完了で収穫可になり、素手で収穫すると育成を再開する', () => {
    const s = newGame();
    tick(s, growTime(0, 1));
    expect(s.materials[0].ready).toBe(true);
    expect(drainEvents(s).filter((e) => e.type === 'ready' && e.panel % 2 === 1).length).toBe(4);
    tap(s, materialPanel(0));
    expect(s.held).toEqual(raw(0));
    expect(s.materials[0].ready).toBe(false);
    expect(s.materials[0].timer).toBe(growTime(0, 1));
  });

  it('箱を持って収穫すると箱に詰める。加工必須は不可', () => {
    const s = newGame();
    CONFIG.materials[1].requiresProcessing = true;
    tick(s, growTime(0, 1));
    s.held = box();
    tap(s, materialPanel(0));
    expect(s.held).toEqual(box(raw(0)));
    drainEvents(s);
    tap(s, materialPanel(1));
    expect(s.held).toEqual(box(raw(0)));
    expect(s.materials[1].ready).toBe(true);
    expect(eventTypes(s)).toEqual(['denied']);
  });

  it('品を持っていると収穫できない', () => {
    const s = newGame();
    tick(s, growTime(0, 1));
    s.held = proc(2);
    tap(s, materialPanel(0));
    expect(s.held).toEqual(proc(2));
    expect(s.materials[0].ready).toBe(true);
  });

  it('レベルアップは進行中のタイマーに影響せず次の周期から反映', () => {
    const s = newGame();
    s.money = 1000;
    levelUp(s, materialPanel(0));
    expect(s.materials[0].timer).toBe(growTime(0, 1));
    tick(s, growTime(0, 1));
    tap(s, materialPanel(0));
    expect(s.materials[0].timer).toBe(growTime(0, 2));
  });
});

describe('待ち時間', () => {
  it('素材ごとの基準時間にレベル倍率がかかる', () => {
    const m = CONFIG.materials[1];
    const orig = { g: m.growTime, p: m.processTime };
    m.growTime = 20;
    m.processTime = 12;
    try {
      expect(growTime(1, 1)).toBe(20 * CONFIG.levelTimeMultiplier[0]);
      expect(growTime(1, 3)).toBe(20 * CONFIG.levelTimeMultiplier[2]);
      const s = newGame();
      expect(s.materials[1].timer).toBe(20);
      s.held = raw(1);
      s.levels[PANEL.PROCESSOR] = 2;
      tap(s, PANEL.PROCESSOR);
      expect(s.processor.duration).toBe(12 * CONFIG.levelTimeMultiplier[1]);
    } finally {
      m.growTime = orig.g;
      m.processTime = orig.p;
    }
  });
});

describe('加工所', () => {
  it('素材を入れると加工し、完成品を受け取れる', () => {
    const s = newGame();
    s.held = raw(2);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toBeNull();
    expect(s.processor.state).toBe('processing');
    tick(s, processTime(2, 1));
    expect(s.processor.state).toBe('done');
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(proc(2));
    expect(s.processor.state).toBe('empty');
  });

  it('加工中に素手でタップすると素材を取り出せる（加工は中止）', () => {
    const s = newGame();
    s.held = raw(1);
    tap(s, PANEL.PROCESSOR);
    tick(s, 1);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(raw(1));
    expect(s.processor.state).toBe('empty');
  });

  it('加工中に素材を持ってタップすると入れ替え、新しい素材の加工を最初から始める', () => {
    const s = newGame();
    s.held = raw(1);
    tap(s, PANEL.PROCESSOR);
    tick(s, 3);
    s.held = raw(3);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(raw(1));
    expect(s.processor).toMatchObject({ state: 'processing', mat: 3, timer: processTime(3, 1) });
  });

  it('完成品ありで素材を持ってタップすると、完成品を受け取り素材の加工を始める', () => {
    const s = newGame();
    s.processor = { state: 'done', mat: 0, timer: 0, duration: 10 };
    s.held = raw(2);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(proc(0));
    expect(s.processor).toMatchObject({ state: 'processing', mat: 2 });
  });

  it('加工中に箱や加工品を持ってタップしても何もしない', () => {
    const s = newGame();
    s.held = raw(1);
    tap(s, PANEL.PROCESSOR);
    drainEvents(s);
    s.held = box();
    tap(s, PANEL.PROCESSOR);
    s.held = proc(0);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(proc(0));
    expect(s.processor).toMatchObject({ state: 'processing', mat: 1 });
    expect(eventTypes(s)).toEqual(['denied', 'denied']);
  });

  it('完成品を箱に詰められる', () => {
    const s = newGame();
    s.processor = { state: 'done', mat: 3, timer: 0, duration: 10 };
    s.held = box(raw(0));
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(box(raw(0), proc(3)));
    expect(s.processor.state).toBe('empty');
  });

  it('加工品と箱は入れられない', () => {
    const s = newGame();
    s.held = proc(0);
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(proc(0));
    s.held = box();
    tap(s, PANEL.PROCESSOR);
    expect(s.held).toEqual(box());
    expect(s.processor.state).toBe('empty');
  });
});

describe('箱画面', () => {
  it('準備完了で空箱を受け取り、次の準備を始める', () => {
    const s = newGame();
    tap(s, PANEL.BOX);
    expect(s.held).toBeNull();
    tick(s, boxPrepTime(1));
    tap(s, PANEL.BOX);
    expect(s.held).toEqual(box());
    expect(s.boxStation.ready).toBe(false);
    expect(s.boxStation.timer).toBe(boxPrepTime(1));
  });

  it('品を持って受け取ると、その品が入った箱が手持ちになる', () => {
    const s = newGame();
    s.boxStation.ready = true;
    s.held = raw(1);
    tap(s, PANEL.BOX);
    expect(s.held).toEqual(box(raw(1)));
    expect(s.boxStation.ready).toBe(false);
    s.boxStation.ready = true;
    s.held = proc(3);
    tap(s, PANEL.BOX);
    expect(s.held).toEqual(box(proc(3)));
  });

  it('加工必須の素材を持っていると箱を受け取れない', () => {
    CONFIG.materials[0].requiresProcessing = true;
    const s = newGame();
    s.boxStation.ready = true;
    s.held = raw(0);
    tap(s, PANEL.BOX);
    expect(s.held).toEqual(raw(0));
    expect(s.boxStation.ready).toBe(true);
    expect(eventTypes(s)).toEqual(['denied']);
  });

  it('箱は箱画面に戻せない', () => {
    const s = newGame();
    s.boxStation.ready = true;
    s.held = box();
    tap(s, PANEL.BOX);
    expect(s.held).toEqual(box());
    expect(s.boxStation.ready).toBe(true);
  });
});

describe('オーダーと進行', () => {
  it('開始時: 素材と箱が準備完了、オーダーが届いている', () => {
    CONFIG.startReady = true;
    const s = createGame();
    expect(s.materials.every((m) => m.ready)).toBe(true);
    expect(s.boxStation.ready).toBe(true);
    expect(s.processor.state).toBe('empty');
    expect(s.orders).toHaveLength(CONFIG.initialOrders);
    expect(s.events).toEqual([]);
  });

  it('発送所のレベルで決まる間隔でオーダーが届く', () => {
    const s = newGame();
    tick(s, CONFIG.orderInterval[0] - 0.01);
    expect(s.orders).toHaveLength(0);
    tick(s, 0.02);
    expect(s.orders).toHaveLength(1);
  });

  it('加工必須の素材は素材の形ではオーダーに出ない', () => {
    CONFIG.materials.forEach((m) => (m.requiresProcessing = true));
    const s = createGame(Math.random);
    for (let i = 0; i < 200; i++) {
      const o = generateOrder(s);
      expect(o.items.length).toBeGreaterThanOrEqual(CONFIG.orderMinItems);
      expect(o.items.length).toBeLessThanOrEqual(CONFIG.orderMaxItems);
      expect(o.items.every((it) => it.kind === 'proc')).toBe(true);
    }
  });

  it('倉庫のスロット追加は即時', () => {
    const s = newGame();
    s.money = 300;
    s.held = raw(0);
    tap(s, PANEL.WAREHOUSE, 1);
    expect(s.held).toEqual(raw(0));
    levelUp(s, PANEL.WAREHOUSE);
    tap(s, PANEL.WAREHOUSE, 1);
    expect(s.warehouse[1]).toEqual(raw(0));
  });

  it('所持金不足・最大レベルではレベルアップできない', () => {
    CONFIG.levelUpCost[0] = 300;
    const s = newGame();
    s.money = 299;
    levelUp(s, PANEL.BOX);
    expect(s.levels[PANEL.BOX]).toBe(1);
    s.levels[PANEL.BOX] = 4;
    s.money = 99999;
    levelUp(s, PANEL.BOX);
    expect(s.levels[PANEL.BOX]).toBe(4);
    expect(s.money).toBe(99999);
  });

  it('残り30秒で警告、時間切れで終了', () => {
    const s = newGame();
    tick(s, CONFIG.gameDuration - CONFIG.warningAt - 0.5);
    drainEvents(s);
    tick(s, 1);
    expect(eventTypes(s)).toContain('warning');
    tick(s, CONFIG.warningAt);
    expect(s.over).toBe(true);
    expect(eventTypes(s)).toContain('gameOver');
    s.held = null;
    s.boxStation.ready = true;
    tap(s, PANEL.BOX);
    expect(s.held).toBeNull();
  });
});
