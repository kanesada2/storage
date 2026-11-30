// 「あそびかた」モーダル用のスクリーンショットを撮り直す（src/assets/help/*.jpg）。
// playwright-core はプロジェクトの依存に入れていないので、使うときだけ入れる:
//   npm i --no-save playwright-core@1.48.2
//   npx vite --port 5180 &   # 別の端末で開発サーバーを起動
//   node scripts/help-shots.mjs http://localhost:5180/ src/assets/help
// Chromium は ~/.cache/ms-playwright にある Playwright 版を使う（CHROME 環境変数で変更可）。
import { chromium } from 'playwright-core';

const URL = process.argv[2] ?? 'http://localhost:5180/';
const OUT = process.argv[3] ?? './out';
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1140/chrome-linux/chrome`,
});
const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
// 乱数固定（オーダーを毎回同じにする）
await page.addInitScript(() => {
  let x = 7;
  Math.random = () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
});
page.on('pageerror', (e) => console.error('pageerror', e));
await page.goto(URL);
await page.waitForTimeout(500);
await page.click('#start');
await page.waitForTimeout(1800); // ジャイロ無し → PC操作に切替

// 撮影用の見た目: PCの回転ボタンを隠し、クラッチ帯はスマホ表記にする
await page.addStyleTag({ content: '.pc-mode .rot{display:none!important}' });
await page.evaluate(() => (document.querySelector('#clutch').textContent = 'クラッチ（押している間 視点を固定）'));

const wait = (ms = 450) => page.waitForTimeout(ms);
const right = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press('ArrowRight'); await wait(); } };
const tapMain = async () => { await page.click('.cyl-panel.active .p-main'); await wait(250); };
const tapSlot = async (i) => { await page.click(`.cyl-panel.active [data-slot="${i}"]`); await wait(250); };
const jpg = { type: 'jpeg', quality: 82 };
const shotPanel = async (name) => {
  const el = await page.$('.cyl-panel.active');
  await el.screenshot({ path: `${OUT}/${name}.jpg`, ...jpg });
};

// ① 箱を受け取る
await shotPanel('box');
await tapMain();
// ② 素材2（収穫可）を箱に詰める
await right(3);
await shotPanel('material');
await tapMain();

// 全体図: 番号付きの枠を重ねる
await page.evaluate(() => {
  const marks = [
    // [要素, 番号, 番号の中心位置（要素内の割合 x, y）]
    ['.stats', '1', 0.3, 0.5],
    ['#hud-orders-bar', '2', 0.6, 0.5],
    ['.cyl-panel.active', '3', 0.02, 0.01],
    ['#held', '4', 0.85, 0.5],
    ['#clutch', '5', 0.08, 0.5],
  ];
  for (const [sel, n, fx, fy] of marks) {
    const r = document.querySelector(sel).getBoundingClientRect();
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed', zIndex: 99, left: `${r.left + 3}px`, top: `${r.top + 3}px`,
      width: `${r.width - 6}px`, height: `${r.height - 6}px`,
      border: '2.5px dashed #ff4d8d', borderRadius: '10px', pointerEvents: 'none',
    });
    const badge = document.createElement('b');
    badge.textContent = n;
    Object.assign(badge.style, {
      position: 'absolute', left: `${(r.width - 6) * fx - 13}px`, top: `${(r.height - 6) * fy - 13}px`, width: '26px', height: '26px',
      borderRadius: '13px', background: '#ff4d8d', color: '#fff', font: '800 16px/26px system-ui',
      textAlign: 'center',
    });
    box.append(badge);
    document.body.append(box);
  }
});
await page.screenshot({ path: `${OUT}/overview.jpg`, ...jpg });
await page.evaluate(() => document.querySelectorAll('body > div[style*="dashed"]').forEach((e) => e.remove()));

// ③ 発送所（オーダーと一致する箱を持っている）
await right(3);
await shotPanel('shipping');
await tapMain();

// ④ 素材4（加工必須）→ 加工所
await right();
await shotPanel('required');
await tapMain();
await right(3);
await tapMain();
await wait(1500);
await shotPanel('processor');

// ⑤ 倉庫: 素材2を収穫して置く
await right();
await wait(3000);
await tapMain();
await right();
await tapSlot(0);
await shotPanel('warehouse');
await browser.close();
