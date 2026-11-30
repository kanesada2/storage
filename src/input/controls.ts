import { CONFIG } from '../config';
import type { ViewController } from './view-controller';

/** 画面下端のクラッチ帯: 押している間ジャイロ入力を無視 */
export function bindClutch(el: HTMLElement, vc: ViewController) {
  const on = (e: PointerEvent) => {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    vc.clutch = true;
    el.classList.add('pressed');
  };
  const off = () => {
    vc.clutch = false;
    el.classList.remove('pressed');
  };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('lostpointercapture', off);
}

export interface PcControls {
  /** 直前のポインタ操作がドラッグだったか（タップを無効にする判定用） */
  wasDrag(): boolean;
  /** タッチでのドラッグ回転を許可するか（ジャイロ無効時のみ） */
  setTouchDrag(enabled: boolean): void;
}

/** PC用の代替操作: ←→キー、左右ボタン、横ドラッグ */
export function bindPcControls(
  stage: HTMLElement,
  left: HTMLElement,
  right: HTMLElement,
  vc: ViewController,
): PcControls {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') vc.step(-1);
    else if (e.key === 'ArrowRight') vc.step(1);
    else return;
    e.preventDefault();
  });
  left.addEventListener('click', () => vc.step(-1));
  right.addEventListener('click', () => vc.step(1));

  let touchDrag = false;
  let drag: { id: number; x: number; total: number } | null = null;
  let lastWasDrag = false;

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' && !touchDrag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = { id: e.pointerId, x: e.clientX, total: 0 };
    lastWasDrag = false;
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    drag.x = e.clientX;
    drag.total += Math.abs(dx);
    if (drag.total > 6) {
      vc.hold = true;
      lastWasDrag = true;
    }
    // 左へドラッグ = 右を向く
    vc.addDelta(-dx * CONFIG.view.dragSensitivity);
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    vc.hold = false;
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);

  return {
    wasDrag: () => lastWasDrag,
    setTouchDrag: (v) => (touchDrag = v),
  };
}
