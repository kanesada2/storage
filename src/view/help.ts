import boxImg from '../assets/help/box.jpg';
import materialImg from '../assets/help/material.jpg';
import overviewImg from '../assets/help/overview.jpg';
import processorImg from '../assets/help/processor.jpg';
import requiredImg from '../assets/help/required.jpg';
import shippingImg from '../assets/help/shipping.jpg';
import warehouseImg from '../assets/help/warehouse.jpg';
import { CONFIG, PANEL_COUNT, PANEL_STEP } from '../config';
import { PANEL, panelMaterial } from '../game/types';
import { itemIcon } from './items';

// 画像はスクリーンショット。撮り直しは scripts/help-shots.mjs

const PANEL_NAMES: Record<number, string> = {
  [PANEL.BOX]: '箱',
  [PANEL.PROCESSOR]: '加工所',
  [PANEL.WAREHOUSE]: '倉庫',
  [PANEL.SHIPPING]: '発送所',
};
const panelName = (i: number) => {
  const mat = panelMaterial(i);
  return mat === null ? PANEL_NAMES[i] : CONFIG.materials[mat].name;
};

/** 8画面の配置図（上が開始時の正面、右回りに番号が増える） */
function ringDiagram(): string {
  const labels = [];
  for (let i = 0; i < PANEL_COUNT; i++) {
    const a = (i * PANEL_STEP * Math.PI) / 180;
    const x = 50 + 40 * Math.sin(a);
    const y = 50 - 40 * Math.cos(a);
    const kind = panelMaterial(i) === null ? 'station' : 'mat';
    labels.push(`<span class="ring-label ${kind}" style="left:${x}%;top:${y}%">${panelName(i)}</span>`);
  }
  return `<div class="ring" aria-hidden="true"><span class="ring-me">あなた</span>${labels.join('')}</div>`;
}

const fig = (src: string, caption: string) =>
  `<figure><img src="${src}" alt="" loading="lazy" /><figcaption>${caption}</figcaption></figure>`;

function helpHtml(): string {
  const minutes = CONFIG.gameDuration / 60;
  const reqMats = CONFIG.materials.filter((m) => m.requiresProcessing).map((m) => m.name);
  const reqNote = reqMats.length
    ? `<p>「<b class="req-mark">!</b>」の付いた素材（いまは${reqMats.join('・')}）は<b>加工必須</b>。そのままでは箱に入らないので、加工してから詰めます。</p>`
    : '';

  return `
    <p class="lead">${minutes}分間で、できるだけ多く売り上げよう。<br />オーダー（注文）どおりの品を箱に詰めて発送すると売上になります。</p>

    <h3>画面の見かた</h3>
    <img class="shot-wide" src="${overviewImg}" alt="ゲーム画面。番号付きの枠で各部分を示している" loading="lazy" />
    <ol class="marks">
      <li><b>残り時間・売上・所持金</b></li>
      <li><b>オーダー一覧</b>（古い順）。下に引っ張ると全件見られます</li>
      <li><b>操作できる画面</b>。オレンジの枠の画面だけタップできます</li>
      <li><b>手持ち</b>。持てるのは1つだけ（素材・加工品・箱のどれか）</li>
      <li><b>クラッチ</b>。押している間は視点が止まります</li>
    </ol>

    <h3>見回しかた</h3>
    <div class="look">
      ${ringDiagram()}
      <div>
        <p>スマホを持ってその場でぐるっと回ると、周りの8つの画面を見回せます。止まると近くの画面にぴたっと合います。</p>
        <p>腕が回らないときは、<b>クラッチ</b>を押したままスマホを戻して持ち直しましょう。</p>
        <p class="sub">PCでは ←→キー・ドラッグ・左右のボタンで回ります。</p>
      </div>
    </div>

    <h3>基本の流れ</h3>
    <div class="flow">
      ${fig(boxImg, '① 箱をタップして<br />空き箱を持つ')}
      <span class="flow-arrow">›</span>
      ${fig(materialImg, '② 箱を持ったまま<br />素材をタップで詰める')}
      <span class="flow-arrow">›</span>
      ${fig(shippingImg, '③ 発送所で<br />タップして発送')}
    </div>
    <p>箱の中身（品の種類と数）がオーダーのどれかと<b>ぴったり同じ</b>なら売上になります。違っていると箱ごと消えます（ペナルティはなし）。</p>
    <p>箱には${CONFIG.boxCapacity}個まで入ります。素材は素手でタップすれば、手に持つこともできます。</p>

    <h3>品物と加工所</h3>
    <div class="legend">
      <span>${itemIcon({ kind: 'raw', mat: 0 }, 'md')} 素材（丸）</span>
      <span>${itemIcon({ kind: 'proc', mat: 0 }, 'md')} 加工品（同じ色のひし形）</span>
    </div>
    <div class="pair">
      ${fig(requiredImg, '加工必須の素材')}
      ${fig(processorImg, '加工所で加工中')}
    </div>
    <p>素材を持って加工所をタップすると、時間がたって加工品になります。加工品の値段は素材の${CONFIG.processedMultiplier}倍。オーダーには素材と加工品の両方が出ます。</p>
    ${reqNote}

    <h3>倉庫</h3>
    <div class="side">
      ${fig(warehouseImg, '倉庫（Lv1は1マス）')}
      <div>
        <p>品や箱を一時的に置いておけます。持っているものとタップしたマスの中身は入れ替わります。</p>
        <p>箱を持って品の入ったマスをタップすると、その品を箱に詰められます。</p>
      </div>
    </div>

    <h3>レベルアップ</h3>
    <p>各画面の下のボタンで、所持金を払ってレベルを上げられます（最大Lv${CONFIG.maxLevel}）。払っても売上（スコア）は減りません。</p>
    <ul>
      <li>素材・加工所・箱: 待ち時間が短くなる</li>
      <li>倉庫: 置けるマスが増える</li>
      <li>発送所: オーダーが届く間隔が短くなる</li>
    </ul>

    <h3>コツ</h3>
    <ul>
      <li>見ていない画面でも時間は進みます。収穫できるようになったり加工が終わったりすると音で知らせます。</li>
      <li>イヤホンを使うと、音がどの方向の画面から鳴ったか分かります。</li>
    </ul>
  `;
}

/** 「あそびかた」モーダル */
export function bindHelp(dialog: HTMLElement, openButton: HTMLElement) {
  const body = dialog.querySelector<HTMLElement>('.help-body')!;
  const close = () => {
    dialog.classList.add('hidden');
    openButton.focus();
  };
  openButton.addEventListener('click', () => {
    if (!body.innerHTML) body.innerHTML = helpHtml();
    body.scrollTop = 0;
    dialog.classList.remove('hidden');
    dialog.querySelector<HTMLElement>('.help-close')!.focus();
  });
  dialog.querySelectorAll('[data-help-close]').forEach((el) => el.addEventListener('click', close));
  // 枠の外（背景）をタップしても閉じる
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dialog.classList.contains('hidden')) close();
  });
}
