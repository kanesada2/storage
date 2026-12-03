import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CONFIG } from '../config';
import { REPLAY_FORMAT, type ReplayAction, Session, buildViewPath, decodeReplay, encodeAction, encodeReplay, seededRng, upgradeHistory, yawAt } from './replay';
import { PANEL } from './types';

const original = { ...CONFIG.replay, simStep: CONFIG.simStep, levelUpCost: CONFIG.levelUpCost };
beforeEach(() => {
  // 調整値はテスト内で固定し、規則だけを確かめる
  CONFIG.simStep = 1 / 60;
  Object.assign(CONFIG.replay, { turnSpeed: 360, minTurnTime: 0.2, arriveLead: 0.15 });
});
afterEach(() => {
  CONFIG.simStep = original.simStep;
  CONFIG.levelUpCost = original.levelUpCost;
  Object.assign(CONFIG.replay, original);
});

/** 乱数の dt でフレームを進めながら、乱数で選んだ操作を行う */
function playRandom(seed: number, frameSeed: number) {
  const s = new Session(seed);
  const r = seededRng(frameSeed);
  while (!s.state.over) {
    s.advance(0.005 + r() * 0.05);
    if (r() < 0.3) {
      const panel = Math.floor(r() * 8);
      const x = r();
      const code = x < 0.1 ? encodeAction('levelup') : panel === PANEL.WAREHOUSE ? encodeAction('slot', Math.floor(r() * 4)) : encodeAction('tap');
      s.act(panel, code);
    }
  }
  return s;
}

const snapshot = (s: Session) => {
  const { rng: _rng, events: _events, ...rest } = s.state;
  return JSON.parse(JSON.stringify(rest));
};

describe('Session（記録と再生）', () => {
  it('操作はステップ番号・パネル・操作コードの組で記録される', () => {
    const s = new Session(1);
    s.advance(CONFIG.simStep * 3.5);
    s.act(PANEL.WAREHOUSE, encodeAction('slot', 2));
    s.act(PANEL.SHIPPING, encodeAction('levelup'));
    s.act(1, encodeAction('tap'));
    expect(s.data.actions).toEqual([
      [3, PANEL.WAREHOUSE, 3],
      [3, PANEL.SHIPPING, -1],
      [3, 1, 0],
    ]);
  });

  it('同じシードと操作履歴なら、フレームの刻みが違っても同じ結果になる', () => {
    const played = playRandom(12345, 99);
    expect(played.data.actions.length).toBeGreaterThan(100);

    const rep = Session.replay(played.data);
    const r = seededRng(7);
    while (!rep.state.over) rep.advance(r() * 0.2);

    expect(rep.steps).toBe(played.steps);
    expect(snapshot(rep)).toEqual(snapshot(played));
  });

  it('再生中は操作を受け付けず、適用した操作を返す', () => {
    const data = { seed: 3, actions: [[0, 1, 0], [10, 2, 0]] as ReplayAction[] };
    const rep = Session.replay(data);
    rep.act(5, 0);
    expect(rep.data.actions).toHaveLength(2);
    expect(rep.advance(CONFIG.simStep * 5)).toEqual([[0, 1, 0]]);
    expect(rep.advance(CONFIG.simStep * 5)).toEqual([[10, 2, 0]]);
  });
});

describe('リプレイの視点補間', () => {
  const at = (sec: number) => Math.round(sec / CONFIG.simStep);

  it('最短方向に回す（パネル0 → 7 は左に45度）', () => {
    const path = buildViewPath([[at(5), 7, 0]]);
    expect(path).toHaveLength(1);
    expect(path[0].from).toBe(0);
    expect(path[0].to).toBe(-45);
  });

  it('回転量に応じた時間をかけ、タップの少し前に到着する', () => {
    // 90度: 0.2 + 90/360 = 0.45秒、タップ（10秒）の 0.15秒前に到着
    const [seg] = buildViewPath([[at(10), 2, 0]]);
    expect(seg.end).toBeCloseTo(9.85);
    expect(seg.start).toBeCloseTo(9.4);
    expect(yawAt([seg], 9)).toBe(0);
    expect(yawAt([seg], (seg.start + seg.end) / 2)).toBeCloseTo(45);
    expect(yawAt([seg], 10)).toBe(90);
  });

  it('タップ間隔が足りなければ回転時間と到着の余裕を同じ比率で縮める', () => {
    const path = buildViewPath([
      [at(2), 4, 0],
      [at(2.3), 0, 0],
    ]);
    // 180度: 0.7秒 + 余裕 0.15秒 = 0.85秒 を 0.3秒に縮める
    const k = 0.3 / 0.85;
    expect(path[1].start).toBeCloseTo(2);
    expect(path[1].end).toBeCloseTo(2.3 - 0.15 * k);
    expect(yawAt(path, 2)).toBe(path[1].from);
    expect(yawAt(path, 2.3)).toBe(path[1].to);
  });

  it('同じパネルの連続タップでは動かない', () => {
    const path = buildViewPath([
      [at(1), 3, 0],
      [at(2), 3, 0],
      [at(3), 3, -1],
    ]);
    expect(path).toHaveLength(1);
    expect(yawAt(path, 2.5)).toBe(135);
  });

  it('向きは累積する（一周して戻っても飛ばない）', () => {
    const path = buildViewPath([1, 2, 3, 4, 5, 6, 7, 0].map((p, i): ReplayAction => [at(i + 1), p, 0]));
    expect(yawAt(path, 100)).toBe(360);
  });

  it('タップ時点ではそのパネルが正面にある', () => {
    const acts: ReplayAction[] = [[at(0.1), 6, 0], [at(0.2), 2, 0], [at(3), 5, 0], [at(3.05), 1, -1]];
    const path = buildViewPath(acts);
    for (const [step, panel] of acts) {
      const yaw = yawAt(path, step * CONFIG.simStep);
      expect((((yaw / 45) % 8) + 8) % 8).toBeCloseTo(panel);
    }
  });
});

describe('URL 共有用の文字列化', () => {
  it('文字列にして戻すと同じ記録になり、URL に使える文字だけで構成される', () => {
    const played = playRandom(4294967295, 5);
    const text = encodeReplay(played.data);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeReplay(text)).toEqual(played.data);
  });

  it('1操作あたり数文字に収まる', () => {
    const actions: ReplayAction[] = Array.from({ length: 600 }, (_, i) => [i * 30, i % 8, (i % 6) - 1]);
    expect(encodeReplay({ seed: 1, actions }).length).toBeLessThan(600 * 4);
  });

  it('壊れた文字列や版違いは null', () => {
    expect(decodeReplay('!!!')).toBeNull();
    expect(decodeReplay('')).toBeNull();
    const ok = encodeReplay({ seed: 9, actions: [[3, 2, 0]] });
    expect(decodeReplay(ok.slice(0, -2))).toBeNull();
    const other = btoa(String.fromCharCode(REPLAY_FORMAT + 1, 0, 0, 0, 0)).replace(/=+$/, '');
    expect(decodeReplay(other)).toBeNull();
  });
});

describe('タイムラインのアップグレード履歴', () => {
  it('成功したレベルアップだけを、時刻・パネル・上がった後のレベルで返す', () => {
    CONFIG.levelUpCost = [0, 0, 0];
    const s = new Session(5);
    const r = seededRng(9);
    const expected: { time: number; panel: number; level: number }[] = [];
    while (!s.state.over) {
      s.advance(0.005 + r() * 0.05);
      if (r() < 0.05) {
        const panel = Math.floor(r() * 8);
        const before = s.state.levels[panel];
        s.act(panel, encodeAction('levelup'));
        if (s.state.levels[panel] > before) expected.push({ time: s.time, panel, level: s.state.levels[panel] });
      }
    }
    // 最大レベルで拒否された操作も記録には残っている
    expect(s.data.actions.length).toBeGreaterThan(expected.length);
    expect(expected.length).toBeGreaterThan(0);
    expect(upgradeHistory(s.data)).toEqual(expected);
  });

  it('お金が足りずに拒否されたレベルアップは含めない', () => {
    CONFIG.levelUpCost = [300, 600, 1000];
    const data = { seed: 1, actions: [[10, PANEL.BOX, encodeAction('levelup')]] as ReplayAction[] };
    expect(upgradeHistory(data)).toEqual([]);
  });

  it('ゲーム終了後の操作は含めない', () => {
    CONFIG.levelUpCost = [0, 0, 0];
    const end = Math.ceil(CONFIG.gameDuration / CONFIG.simStep) + 10;
    const data = { seed: 1, actions: [[end, PANEL.BOX, encodeAction('levelup')]] as ReplayAction[] };
    expect(upgradeHistory(data)).toEqual([]);
  });
});
