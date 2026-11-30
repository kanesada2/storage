import { describe, expect, it } from 'vitest';
import { headingFromOrientation } from './gyro';
import { ViewController } from './view-controller';

describe('headingFromOrientation', () => {
  it('平置き: alpha が増える（左回り）と方位は減る', () => {
    expect(headingFromOrientation(0, 0, 0)).toBeCloseTo(0);
    expect(headingFromOrientation(30, 0, 0)).toBeCloseTo(-30);
  });
  it('縦持ちでも同じ方位を返す（傾きは無視）', () => {
    expect(headingFromOrientation(-40, 90, 0)).toBeCloseTo(40);
    expect(headingFromOrientation(-40, 60, 0)).toBeCloseTo(40);
  });
});

/** 60fps で n フレーム、毎フレーム heading を step ずつ動かす */
function run(vc: ViewController, start: number, step: number, frames: number) {
  let h = start;
  for (let i = 0; i < frames; i++) {
    h += step;
    vc.onHeading(h);
    vc.update(1000 / 60);
  }
  return h;
}

describe('ViewController', () => {
  it('右に回すと yaw が増える', () => {
    const vc = new ViewController();
    vc.onHeading(100);
    run(vc, 100, 1, 30);
    expect(vc.yaw).toBeGreaterThan(20);
  });

  it('クラッチ中は視点が止まり、離した後は飛ばずに追従再開', () => {
    const vc = new ViewController();
    vc.onHeading(0);
    let h = run(vc, 0, 1, 10);
    const before = vc.yaw;
    vc.clutch = true;
    h = run(vc, h, 3, 20); // 60度ぶん持ち直し
    expect(vc.yaw).toBeCloseTo(before, 5);
    vc.clutch = false;
    run(vc, h, 1, 1);
    expect(vc.yaw - before).toBeCloseTo(1, 5);
  });

  it('静止すると最寄りのパネル中心に吸着し、次の回転開始で飛ばない', () => {
    const vc = new ViewController();
    vc.onHeading(0);
    let h = run(vc, 0, 1, 40); // 40度
    h = run(vc, h, 0, 60); // 1秒静止
    expect(vc.yaw).toBeCloseTo(45, 3);
    expect(vc.activePanel).toBe(1);
    run(vc, h, 0.5, 1);
    expect(vc.yaw).toBeCloseTo(45.5, 3);
  });

  it('PC: step で45度ずつ回転し、一周すると番号が戻る', () => {
    const vc = new ViewController();
    for (let i = 0; i < 8; i++) {
      vc.step(1);
      for (let f = 0; f < 30; f++) vc.update(1000 / 60);
    }
    expect(vc.yaw).toBeCloseTo(360);
    expect(vc.activePanel).toBe(0);
    vc.step(-1);
    for (let f = 0; f < 30; f++) vc.update(1000 / 60);
    expect(vc.activePanel).toBe(7);
  });
});
