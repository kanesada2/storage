/**
 * 円筒の内側にパネルを並べて中心から見回す汎用部品。題材に依存しない。
 * パネル定義の配列を受け取り、状態 S をそれぞれの render / update で描画する。
 */

export interface PanelDef<S> {
  key: string;
  /**
   * パネルの構造HTML。前回と文字列が変わったときだけ DOM を差し替える。
   * 毎フレーム変わる値（タイマー等）は含めず update で書き換えること。
   */
  render(state: S): string;
  /** 毎フレームの軽い更新（textContent やスタイルの書き換え） */
  update?(root: HTMLElement, state: S): void;
}

export interface CylinderOptions {
  /** 操作対象パネル内の [data-action] 要素がタップされたとき */
  onAction(panel: number, action: string, el: HTMLElement): void;
  /** false を返すとタップを無視（ドラッグ直後など） */
  canTap?(): boolean;
  /** 正面からこの角度以上離れたパネルは非表示（カメラ背後の描画崩れ対策） */
  hideAngle?: number;
  /** パネル幅 = 表示領域の幅 × この比率 */
  widthRatio?: number;
  maxWidth?: number;
}

export class Cylinder<S> {
  readonly step: number;
  private scene: HTMLElement;
  private panels: HTMLElement[] = [];
  private cache: string[] = [];
  private radius = 0;
  private yaw = 0;
  private active = -1;

  constructor(
    private host: HTMLElement,
    private defs: PanelDef<S>[],
    private opts: CylinderOptions,
  ) {
    this.step = 360 / defs.length;
    host.classList.add('cyl-host');
    this.scene = document.createElement('div');
    this.scene.className = 'cyl-scene';
    host.appendChild(this.scene);

    defs.forEach((def, i) => {
      const el = document.createElement('div');
      el.className = `cyl-panel panel-${def.key}`;
      el.dataset.index = String(i);
      el.addEventListener('click', (e) => this.handleClick(i, e));
      this.scene.appendChild(el);
      this.panels.push(el);
      this.cache.push('');
    });

    this.layout();
    window.addEventListener('resize', () => this.layout());
  }

  layout() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const pw = Math.min(w * (this.opts.widthRatio ?? 0.74), this.opts.maxWidth ?? 420);
    const ph = Math.min(h * 0.94, pw * 1.6);
    // 正多角形の内接円の半径
    this.radius = pw / 2 / Math.tan(Math.PI / this.defs.length);
    // perspective = 半径 にすると正面のパネルが等倍で見える
    this.host.style.perspective = `${this.radius}px`;
    this.panels.forEach((el, i) => {
      el.style.width = `${pw}px`;
      el.style.height = `${ph}px`;
      el.style.marginLeft = `${-pw / 2}px`;
      el.style.marginTop = `${-ph / 2}px`;
      el.style.transform = `rotateY(${-i * this.step}deg) translateZ(${-this.radius}px)`;
    });
    this.applyYaw();
  }

  /** 視点の向き（度）。右に回すと増え、番号の大きいパネルが正面に来る */
  setYaw(deg: number) {
    this.yaw = deg;
    this.applyYaw();
  }

  setActive(index: number) {
    if (index === this.active) return;
    if (this.active >= 0) this.panels[this.active].classList.remove('active');
    this.active = index;
    this.panels[index].classList.add('active');
  }

  render(state: S) {
    this.defs.forEach((def, i) => {
      const el = this.panels[i];
      if (el.style.visibility === 'hidden') return;
      const html = def.render(state);
      if (html !== this.cache[i]) {
        el.innerHTML = html;
        this.cache[i] = html;
      }
      def.update?.(el, state);
    });
  }

  /**
   * パネル内の要素の位置に波紋を出す（リプレイのタップ表示用）。
   * 中身は再描画で差し替わるので、パネル本体の ::after に位置を渡して描く。
   */
  markTap(index: number, selector: string) {
    const panel = this.panels[index];
    const target = panel.querySelector<HTMLElement>(selector);
    let x = panel.clientWidth / 2;
    let y = panel.clientHeight / 2;
    if (target) {
      x = target.offsetWidth / 2;
      y = target.offsetHeight / 2;
      let el: HTMLElement | null = target;
      while (el && el !== panel) {
        x += el.offsetLeft;
        y += el.offsetTop;
        el = el.offsetParent as HTMLElement | null;
      }
    }
    panel.style.setProperty('--tap-x', `${x}px`);
    panel.style.setProperty('--tap-y', `${y}px`);
    panel.classList.remove('tap-mark');
    void panel.offsetWidth; // アニメーションを最初から再生する
    panel.classList.add('tap-mark');
  }

  private applyYaw() {
    this.scene.style.transform = `translateZ(${this.radius}px) rotateY(${this.yaw}deg)`;
    const hide = this.opts.hideAngle ?? 67.5;
    this.panels.forEach((el, i) => {
      const rel = ((((i * this.step - this.yaw + 180) % 360) + 360) % 360) - 180;
      el.style.visibility = Math.abs(rel) > hide ? 'hidden' : 'visible';
    });
  }

  private handleClick(index: number, e: MouseEvent) {
    if (index !== this.active) return;
    if (this.opts.canTap && !this.opts.canTap()) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target || !this.panels[index].contains(target)) return;
    this.opts.onAction(index, target.dataset.action!, target);
  }
}
