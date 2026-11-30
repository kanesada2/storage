import { CONFIG, PANEL_COUNT, PANEL_STEP } from '../config';

/** -180〜180 に正規化 */
export const wrapAngle = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

interface Anim {
  kind: 'snap' | 'step';
  from: number;
  to: number;
  elapsed: number;
  duration: number;
  /** アニメーション中に入った回転入力の合計（飛ばないように加算し続ける） */
  extra: number;
}

/**
 * 視点の向き（yaw, 度）を管理する。右に回すと増える。
 * 入力（ジャイロ・ドラッグ）は差分として加算するだけなので、
 * クラッチや吸着の補正で基準が変わっても視点が飛ばない。
 */
export class ViewController {
  yaw = 0;
  clutch = false;
  /** ドラッグ中など、吸着させたくない間 true */
  hold = false;

  private pending = 0;
  private velocity = 0;
  private stillMs = 0;
  private lastHeading: number | null = null;
  private anim: Anim | null = null;

  reset() {
    this.yaw = 0;
    this.pending = 0;
    this.velocity = 0;
    this.stillMs = 0;
    this.anim = null;
    // lastHeading は残す: 今の向きが新しい正面になる
  }

  /** ジャイロの水平方位（度, 右回りに増加） */
  onHeading(heading: number) {
    if (this.lastHeading !== null && !this.clutch) {
      this.pending += wrapAngle(heading - this.lastHeading);
    }
    // クラッチ中も基準は更新し続ける → 離した時点の向きから追従再開
    this.lastHeading = heading;
  }

  addDelta(deg: number) {
    this.pending += deg;
  }

  /** PC用: 45度ずつ回転 */
  step(dir: 1 | -1) {
    const base = this.anim ? this.anim.to : Math.round(this.yaw / PANEL_STEP) * PANEL_STEP;
    this.startAnim('step', base + dir * PANEL_STEP, CONFIG.view.stepDuration);
  }

  /** 画面中央に最も近いパネル番号 */
  get activePanel(): number {
    const i = Math.round(this.yaw / PANEL_STEP);
    return ((i % PANEL_COUNT) + PANEL_COUNT) % PANEL_COUNT;
  }

  update(dtMs: number) {
    const v = CONFIG.view;
    const d = this.pending;
    this.pending = 0;
    if (dtMs > 0) {
      const inst = Math.abs(d) / (dtMs / 1000);
      const k = 1 - Math.exp(-dtMs / v.velocitySmoothing);
      this.velocity += (inst - this.velocity) * k;
    }

    if (this.anim) {
      const a = this.anim;
      if (a.kind === 'snap' && (this.velocity > v.snapVelocityThreshold || this.hold)) {
        // 回し始めたら吸着をやめて、今の位置から追従する
        this.anim = null;
      } else {
        a.extra += d;
        a.elapsed += dtMs;
        const t = Math.min(1, a.elapsed / a.duration);
        this.yaw = a.from + (a.to - a.from) * easeOutCubic(t) + a.extra;
        if (t >= 1) this.anim = null;
        this.stillMs = 0;
        return;
      }
    }

    this.yaw += d;

    // クラッチ中は視点を止めたままにする（吸着もしない）
    if (this.velocity <= v.snapVelocityThreshold && !this.hold && !this.clutch) this.stillMs += dtMs;
    else this.stillMs = 0;

    if (this.stillMs >= v.snapStillTime) {
      const target = Math.round(this.yaw / PANEL_STEP) * PANEL_STEP;
      if (Math.abs(target - this.yaw) > 0.2) this.startAnim('snap', target, v.snapEaseDuration);
      this.stillMs = 0;
    }
  }

  private startAnim(kind: Anim['kind'], to: number, duration: number) {
    this.anim = { kind, from: this.yaw, to, elapsed: 0, duration, extra: 0 };
  }
}
