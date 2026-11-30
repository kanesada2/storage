import { CONFIG, PANEL_STEP } from '../config';
import { PANEL } from '../game/types';

const RAD = Math.PI / 180;

type Wave = OscillatorType;

/**
 * Web Audio API で合成する仮の効果音。
 * 画面に結びついた音は PannerNode(HRTF) でその画面の方向に置き、リスナーを視点に合わせて回す。
 * 後ろの画面の音はローパスと音量減で前後を区別しやすくする。
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private yaw = 0;

  /** ユーザー操作のハンドラ内で呼ぶ */
  init() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = CONFIG.audio.masterVolume;
    this.master.connect(this.ctx.destination);
    void this.ctx.resume();
    this.setListenerYaw(0);
  }

  /** 視点の向き（度, 右回りに増加） */
  setListenerYaw(deg: number) {
    this.yaw = deg;
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    // 正面 = -Z、右 = +X
    const fx = Math.sin(deg * RAD), fz = -Math.cos(deg * RAD);
    if (l.forwardX) {
      const t = ctx.currentTime;
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(0, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else {
      (l as unknown as { setOrientation(...a: number[]): void }).setOrientation(fx, 0, fz, 0, 1, 0);
    }
  }

  /**
   * 出力先を作る。panel を指定するとその画面の方向に定位し、後ろなら高音と音量を削る。
   * 指定しなければ正面から鳴らす。
   */
  private out(panel?: number): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (panel === undefined) return this.master;

    const angle = panel * PANEL_STEP;
    const rel = Math.abs(((((angle - this.yaw + 180) % 360) + 360) % 360) - 180); // 0〜180
    const rear = Math.max(0, (rel - 90) / 90); // 横=0, 真後ろ=1

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 1;
    const x = Math.sin(angle * RAD), z = -Math.cos(angle * RAD);
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = 0;
      panner.positionZ.value = z;
    } else {
      (panner as unknown as { setPosition(...a: number[]): void }).setPosition(x, 0, z);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = rear > 0 ? 18000 * Math.pow(CONFIG.audio.rearLowpass / 18000, rear) : 20000;
    const g = ctx.createGain();
    g.gain.value = 1 - (1 - CONFIG.audio.rearGain) * rear;

    lp.connect(g).connect(panner).connect(this.master);
    return lp;
  }

  private tone(dest: AudioNode, freq: number, at: number, dur: number, wave: Wave, vol = 0.3, slideTo?: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = wave;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dest: AudioNode, at: number, dur: number, freq: number, vol = 0.4) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(dest);
    src.start(t);
  }

  /** 画面ごとに音色を変えた「準備できた」音 */
  ready(panel: number) {
    const d = this.out(panel);
    if (!d) return;
    switch (panel) {
      case 1: // 素材1: 高いベル
        this.tone(d, 1318, 0, 0.5, 'sine', 0.3);
        this.tone(d, 1976, 0, 0.35, 'sine', 0.12);
        break;
      case 3: // 素材2: 三角波の2音ポップ
        this.tone(d, 660, 0, 0.15, 'triangle', 0.35);
        this.tone(d, 990, 0.09, 0.22, 'triangle', 0.35);
        break;
      case 5: // 素材3: 柔らかい矩形波の連打
        this.tone(d, 523, 0, 0.08, 'square', 0.12);
        this.tone(d, 523, 0.1, 0.08, 'square', 0.12);
        this.tone(d, 784, 0.2, 0.14, 'square', 0.12);
        break;
      case 7: // 素材4: のこぎり波の上昇スライド
        this.tone(d, 330, 0, 0.3, 'sawtooth', 0.12, 990);
        break;
      case PANEL.PROCESSOR: // 加工完了: チャイム
        this.tone(d, 1046, 0, 0.6, 'sine', 0.25);
        this.tone(d, 1568, 0.12, 0.6, 'sine', 0.2);
        this.tone(d, 2093, 0.24, 0.7, 'sine', 0.15);
        break;
      case PANEL.BOX: // 箱の準備完了: 木のノック
        this.noise(d, 0, 0.06, 900, 0.6);
        this.tone(d, 200, 0, 0.1, 'sine', 0.4);
        this.noise(d, 0.13, 0.06, 900, 0.6);
        this.tone(d, 200, 0.13, 0.1, 'sine', 0.4);
        break;
    }
  }

  shipOk() {
    const d = this.out(PANEL.SHIPPING);
    if (!d) return;
    [523, 659, 784, 1046].forEach((f, i) => this.tone(d, f, i * 0.07, 0.25, 'triangle', 0.3));
    this.tone(d, 2637, 0.3, 0.4, 'sine', 0.15);
  }

  shipFail() {
    const d = this.out(PANEL.SHIPPING);
    if (!d) return;
    this.tone(d, 400, 0, 0.5, 'sawtooth', 0.15, 90);
    this.noise(d, 0, 0.35, 300, 0.3);
  }

  order() {
    const d = this.out();
    if (!d) return;
    this.tone(d, 1200, 0, 0.09, 'sine', 0.25);
    this.tone(d, 1600, 0.12, 0.12, 'sine', 0.25);
  }

  levelUp() {
    const d = this.out();
    if (!d) return;
    [392, 523, 659, 784, 1046].forEach((f, i) => this.tone(d, f, i * 0.05, 0.18, 'square', 0.1));
  }

  denied() {
    const d = this.out();
    if (!d) return;
    this.tone(d, 140, 0, 0.09, 'square', 0.15);
    this.tone(d, 120, 0.11, 0.12, 'square', 0.15);
  }

  action() {
    const d = this.out();
    if (!d) return;
    this.tone(d, 700, 0, 0.05, 'sine', 0.2, 500);
  }

  warning() {
    const d = this.out();
    if (!d) return;
    for (let i = 0; i < 3; i++) this.tone(d, 880, i * 0.2, 0.12, 'square', 0.15);
  }

  gameOver() {
    const d = this.out();
    if (!d) return;
    [523, 659, 784].forEach((f) => this.tone(d, f, 0, 1.2, 'triangle', 0.2));
  }
}
