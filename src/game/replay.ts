import { CONFIG, PANEL_STEP } from '../config';
import { createGame, drainEvents, levelUp, tap, tick } from './game';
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

// ---------- タイムライン ----------

/** 成功したレベルアップ: time 秒に panel が level になった */
export interface UpgradeMark {
  time: number;
  panel: number;
  level: number;
}

/**
 * 記録を最後まで再シミュレーションして、成功したレベルアップだけを時刻順に返す。
 * お金が足りずに拒否された操作は含めない。
 */
export function upgradeHistory(data: ReplayData): UpgradeMark[] {
  const s = createGame(seededRng(data.seed));
  const out: UpgradeMark[] = [];
  let step = 0;
  for (const [at, panel, code] of data.actions) {
    while (step < at && !s.over) {
      tick(s, CONFIG.simStep);
      drainEvents(s);
      step++;
    }
    if (s.over) break;
    const before = s.levels[panel];
    applyAction(s, panel, code);
    if (s.levels[panel] > before) out.push({ time: at * CONFIG.simStep, panel, level: s.levels[panel] });
  }
  return out;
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

// ---------- URL 共有用の文字列化 ----------

/** 形式の版。シミュレーションの規則や設定値を変えて古い記録が再現できなくなったら上げる */
export const REPLAY_FORMAT = 1;

/**
 * バイト列: [版, シード(4バイト), 操作...]
 * 操作 = ステップ差分（LEB128 の可変長整数） + 1バイト（下位3ビット: パネル, 上位: 操作コード+1）
 * これを base64url にする。1操作あたり 2〜3 バイト。
 */
export function encodeReplay(data: ReplayData): string {
  const bytes: number[] = [REPLAY_FORMAT];
  const seed = data.seed >>> 0;
  bytes.push(seed & 0xff, (seed >>> 8) & 0xff, (seed >>> 16) & 0xff, (seed >>> 24) & 0xff);
  let prev = 0;
  for (const [step, panel, code] of data.actions) {
    let d = step - prev;
    prev = step;
    while (d >= 0x80) {
      bytes.push((d & 0x7f) | 0x80);
      d >>>= 7;
    }
    bytes.push(d);
    bytes.push(panel | ((code + 1) << 3));
  }
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 壊れた文字列や版違いは null */
export function decodeReplay(text: string): ReplayData | null {
  let bin: string;
  try {
    bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return null;
  }
  const b = Array.from(bin, (c) => c.charCodeAt(0));
  if (b.length < 5 || b[0] !== REPLAY_FORMAT) return null;
  const seed = (b[1] | (b[2] << 8) | (b[3] << 16) | (b[4] << 24)) >>> 0;
  const actions: ReplayAction[] = [];
  let i = 5;
  let step = 0;
  while (i < b.length) {
    let d = 0;
    let shift = 0;
    for (;;) {
      if (i >= b.length || shift > 28) return null;
      const x = b[i++];
      d += (x & 0x7f) * 2 ** shift;
      shift += 7;
      if (x < 0x80) break;
    }
    if (i >= b.length) return null;
    const pc = b[i++];
    const code = (pc >> 3) - 1;
    if (code > CONFIG.warehouseSlots[CONFIG.warehouseSlots.length - 1]) return null;
    step += d;
    actions.push([step, pc & 7, code]);
  }
  return { seed, actions };
}
