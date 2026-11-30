import { CONFIG } from '../config';

const RAD = Math.PI / 180;

/**
 * deviceorientation から水平方向の向き（度, 右回りに増加）だけを取り出す。
 * 傾きは無視する。alpha 単体だと縦に立てたときにジンバルロックで乱れるため、
 * 端末の「背面方向 + 上方向」を水平面に投影した方位を使う（平置き〜縦持ちまで安定）。
 */
export function headingFromOrientation(alpha: number, beta: number, gamma: number): number | null {
  const sa = Math.sin(alpha * RAD), ca = Math.cos(alpha * RAD);
  const sb = Math.sin(beta * RAD), cb = Math.cos(beta * RAD);
  const sg = Math.sin(gamma * RAD), cg = Math.cos(gamma * RAD);
  // R = Rz(alpha) Rx(beta) Ry(gamma) の列ベクトル: 端末Y軸（上）と端末Z軸（画面の手前）
  const yx = -sa * cb, yy = ca * cb;
  const zx = ca * sg + sa * sb * cg, zy = sa * sg - ca * sb * cg;
  // 背面方向(-Z) + 上方向(Y)
  const hx = yx - zx, hy = yy - zy;
  if (hx * hx + hy * hy < 1e-6) return null;
  return Math.atan2(hx, hy) / RAD;
}

type PermissionAPI = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * ジャイロを開始する。ユーザー操作（タップ）のハンドラ内で同期的に呼ぶこと（iOSの許可ダイアログのため）。
 * 一定時間内に有効な値が来れば true。
 */
export function startGyro(onHeading: (deg: number) => void): Promise<boolean> {
  if (typeof DeviceOrientationEvent === 'undefined') return Promise.resolve(false);
  const api = DeviceOrientationEvent as unknown as PermissionAPI;
  const permission: Promise<string> =
    typeof api.requestPermission === 'function' ? api.requestPermission().catch(() => 'denied') : Promise.resolve('granted');

  return permission.then(
    (result) =>
      new Promise<boolean>((resolve) => {
        if (result !== 'granted') return resolve(false);
        let got = false;
        const handler = (e: DeviceOrientationEvent) => {
          if (e.alpha === null || e.beta === null || e.gamma === null) return;
          const h = headingFromOrientation(e.alpha, e.beta, e.gamma);
          if (h === null) return;
          if (!got) {
            got = true;
            resolve(true);
          }
          onHeading(h);
        };
        window.addEventListener('deviceorientation', handler);
        setTimeout(() => {
          if (!got) {
            window.removeEventListener('deviceorientation', handler);
            resolve(false);
          }
        }, CONFIG.view.gyroDetectTimeout);
      }),
  );
}
