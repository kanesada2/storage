import { CONFIG, PANEL_STEP } from '../config';
import { createGame, levelUp, tap, tick } from './game';
import type { GameState } from './types';

/**
 * リプレイ: 乱数シードとタップ履歴だけを記録し、再生時はシミュレーションを再実行する。
 * ジャイロ（視点）は記録せず、タップしたパネルの向きを時刻つきのキーとして補間する。
 *
 * 決定性のため、シミュレーションは固定ステップ（CONFIG.simStep）で進める。
 * タップは「何ステップ目の後に起きたか」で記録する。
 */

/** 操作コード: -1 = レベルアップ, 0 = タップ, n>=1 = 倉庫スロット n-1 のタップ */
export type ActionCode = number;
/** [ステップ番号, パネル番号, 操作コード] */
export type ReplayAction = [step: number, panel: number, code: ActionCode];

export interface ReplayData {
  seed: number;
  actions: ReplayAction[];
}

/** シード付きの乱数（mulberry32） */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const encodeAction = (action: string, slot?: number): ActionCode =>
  action === 'levelup' ? -1 : action === 'slot' ? (slot ?? 0) + 1 : 0;

export function applyAction(s: GameState, panel: number, code: ActionCode) {
  if (code === -1) levelUp(s, panel);
  else if (code > 0) tap(s, panel, code - 1);
  else tap(s, panel);
}

/**
 * 固定ステップで進むゲーム1回分。プレイ中は記録、リプレイ中は記録済みの操作を再適用する。
 */
export class Session {
  readonly state: GameState;
  readonly data: ReplayData;
  steps = 0;
  private acc = 0;
  private next = 0;

  constructor(seed: number, private replaying = false, actions: ReplayAction[] = []) {
    this.data = { seed, actions };
    this.state = createGame(seededRng(seed));
  }

  static replay(data: ReplayData) {
    return new Session(data.seed, true, data.actions);
  }

  get time() {
    return this.steps * CONFIG.simStep;
  }

  /** プレイ中の操作。ステップ番号とともに記録して即時適用する */
  act(panel: number, code: ActionCode) {
    if (this.replaying || this.state.over) return;
    this.data.actions.push([this.steps, panel, code]);
    applyAction(this.state, panel, code);
  }

  /** 実時間 dt（秒）だけ進める。リプレイ中は該当ステップの操作を適用し、適用した操作を返す */
  advance(dt: number): ReplayAction[] {
    const applied: ReplayAction[] = [];
    this.acc += dt;
    while (this.acc >= CONFIG.simStep && !this.state.over) {
      this.acc -= CONFIG.simStep;
      applied.push(...this.applyDue());
      tick(this.state, CONFIG.simStep);
      this.steps++;
    }
    applied.push(...this.applyDue());
    return applied;
  }

  private applyDue(): ReplayAction[] {
    if (!this.replaying) return [];
    const acts = this.data.actions;
    const out: ReplayAction[] = [];
    while (this.next < acts.length && acts[this.next][0] <= this.steps) {
      const a = acts[this.next++];
      applyAction(this.state, a[1], a[2]);
      out.push(a);
    }
    return out;
  }
}

// ---------- 視点の補間 ----------

const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** 視点の移動区間: start〜end 秒で from → to 度 */
export interface ViewSegment {
  start: number;
  end: number;
  from: number;
  to: number;
}

/**
 * タップ履歴から視点の移動区間を作る。
 * 開始時は正面（パネル0, yaw 0）。各タップの時点でそのパネルを正面に向けている。
 * 前のパネルから最短方向に回し、回転量に応じた時間をかけてタップの少し前に到着する。
 * 間隔が足りなければ、回転時間と到着の余裕を同じ比率で縮めて前のタップ直後から回す。
 */
export function buildViewPath(actions: ReplayAction[]): ViewSegment[] {
  const r = CONFIG.replay;
  const segs: ViewSegment[] = [];
  let yaw = 0;
  let prevTime = 0;
  for (const [step, panel] of actions) {
    const t = step * CONFIG.simStep;
    const delta = wrap(panel * PANEL_STEP - yaw);
    if (Math.abs(delta) > 0.01) {
      const want = r.minTurnTime + Math.abs(delta) / r.turnSpeed;
      const gap = t - prevTime;
      // 足りなければ回転時間と到着の余裕を同じ比率で縮める
      const k = Math.min(1, gap / (want + r.arriveLead));
      const end = t - r.arriveLead * k;
      segs.push({ start: end - want * k, end, from: yaw, to: yaw + delta });
      yaw += delta;
    }
    prevTime = t;
  }
  return segs;
}

/** 時刻 t（秒）での視点の向き */
export function yawAt(segs: ViewSegment[], t: number): number {
  let yaw = 0;
  for (const s of segs) {
    if (t < s.start) break;
    if (t >= s.end) {
      yaw = s.to;
      continue;
    }
    const k = (t - s.start) / (s.end - s.start);
    return s.from + (s.to - s.from) * easeInOutCubic(k);
  }
  return yaw;
}
